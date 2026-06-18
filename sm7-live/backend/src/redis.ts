import Redis from "ioredis";

const url = process.env.REDIS_URL || "redis://redis:6379";

// Two connections: a subscriber cannot issue normal commands, so we keep a
// separate one for publishing and for reading/writing live state.
export const redis = new Redis(url);
export const sub = new Redis(url);

// The single channel every backend instance publishes ball updates to.
// This is what lets the WebSocket layer be split into its own service later
// without changing anything else.
export const LIVE_CHANNEL = "live";

const stateKey = (matchId: string) => `match:${matchId}:state`;

export async function readState(matchId: string) {
  const raw = await redis.get(stateKey(matchId));
  return raw ? JSON.parse(raw) : null;
}

export async function writeState(matchId: string, state: unknown) {
  await redis.set(stateKey(matchId), JSON.stringify(state));
}
