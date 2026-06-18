import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { withTenant } from "./db.js";
import { redis, sub, LIVE_CHANNEL, readState, writeState } from "./redis.js";
import {
  applyBall,
  initState,
  overText,
  type BallInput,
  type MatchState,
} from "./scoring.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = Fastify({ logger: true });

await app.register(fastifyStatic, {
  root: "/app/public",
  prefix: "/",
});
await app.register(fastifyWebsocket);

// ---------------------------------------------------------------------------
// WebSocket fan-out
// ---------------------------------------------------------------------------
// One Set of live sockets per match. When a ball is published to Redis, every
// socket watching that match receives the new state.
const watchers = new Map<string, Set<any>>();

function broadcast(matchId: string, state: MatchState) {
  const set = watchers.get(matchId);
  if (!set) return;
  const payload = JSON.stringify({ type: "state", state, over: overText(state.legalBalls) });
  for (const socket of set) {
    if (socket.readyState === 1) socket.send(payload);
  }
}

sub.subscribe(LIVE_CHANNEL);
sub.on("message", (_channel, message) => {
  try {
    const { matchId, state } = JSON.parse(message);
    broadcast(matchId, state);
  } catch (err) {
    app.log.error({ err }, "bad pubsub message");
  }
});

app.get("/ws", { websocket: true }, (connection, req) => {
  const url = new URL(req.url, "http://localhost");
  const matchId = url.searchParams.get("match") || "";
  if (!watchers.has(matchId)) watchers.set(matchId, new Set());
  watchers.get(matchId)!.add(connection.socket);

  // Send the current state immediately on connect.
  readState(matchId).then((state) => {
    if (state) {
      connection.socket.send(
        JSON.stringify({ type: "state", state, over: overText(state.legalBalls) }),
      );
    }
  });

  connection.socket.on("close", () => {
    watchers.get(matchId)?.delete(connection.socket);
  });
});

// ---------------------------------------------------------------------------
// Get-or-initialise the live state for a match
// ---------------------------------------------------------------------------
async function ensureState(matchId: string, tenantId: string): Promise<MatchState> {
  const existing = await readState(matchId);
  if (existing) return existing;

  const match = await withTenant(tenantId, async (client) => {
    const { rows } = await client.query(
      "SELECT team_a, team_b, batting_first FROM matches WHERE id = $1",
      [matchId],
    );
    return rows[0];
  });
  if (!match) throw new Error("match not found");

  const batting = match.batting_first === "team_b" || match.batting_first === match.team_b
    ? match.team_b
    : match.team_a;
  const bowling = batting === match.team_a ? match.team_b : match.team_a;

  const state = initState(matchId, batting, bowling);
  await writeState(matchId, state);
  return state;
}

// ---------------------------------------------------------------------------
// Record a ball
// ---------------------------------------------------------------------------
app.post<{ Params: { id: string }; Body: BallInput }>(
  "/api/matches/:id/balls",
  async (req, reply) => {
    const matchId = req.params.id;
    const tenantId = String(req.headers["x-tenant-id"] || "");
    if (!tenantId) return reply.code(400).send({ error: "missing x-tenant-id" });

    const ball = req.body;
    const prev = await ensureState(matchId, tenantId);
    const applied = applyBall(prev, ball);
    const s = applied.state;

    // Persist the authoritative delivery (tenant-scoped, RLS enforced).
    await withTenant(tenantId, async (client) => {
      await client.query(
        `INSERT INTO ball_events
           (tenant_id, match_id, innings_no, ball_seq, over_no, ball_in_over,
            is_legal, extra_type, runs_bat, runs_extra, runs_total,
            wicket, wicket_type, shot_x, shot_y, pitch_x, pitch_y)
         VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          tenantId, matchId, s.ballSeq, applied.overNo, applied.ballInOver,
          applied.isLegal, ball.extra,
          ball.extra === "none" || ball.extra === "noball" ? ball.runs : 0,
          applied.runsTotal - (ball.extra === "none" ? ball.runs : 0),
          applied.runsTotal,
          ball.wicket, ball.wicketType ?? null,
          ball.shotX ?? null, ball.shotY ?? null,
          ball.pitchX ?? null, ball.pitchY ?? null,
        ],
      );
    });

    // Update fast live state and fan out to all watchers.
    await writeState(matchId, s);
    await redis.publish(LIVE_CHANNEL, JSON.stringify({ matchId, state: s }));

    return { ok: true, state: s, over: overText(s.legalBalls) };
  },
);

const port = Number(process.env.PORT || 3000);
app.listen({ port, host: "0.0.0.0" }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
