// SM7 Live — scoring engine (seed version)
//
// This is the heart of the whole platform: a pure function that takes the
// current match state and one delivery, and returns the new state. Everything
// else (overlay, scorecard, analytics) reads from the data this produces.
//
// It covers the common cases — runs, wickets, wides, no-balls, byes/leg-byes,
// strike rotation, over completion. Extend it from here (free hits, DLS,
// retired, penalty runs, etc.). Keep it a pure function so it stays testable.

export type ExtraType = "none" | "wide" | "noball" | "bye" | "legbye";

export interface BallInput {
  runs: number;          // runs scored off the bat (or run on byes/leg-byes)
  extra: ExtraType;
  wicket: boolean;
  wicketType?: string;
  shotX?: number;        // -1..1 wagon wheel
  shotY?: number;
  pitchX?: number;       // 0..1 pitch map
  pitchY?: number;
}

export interface MatchState {
  matchId: string;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;    // legal deliveries bowled this innings
  ballSeq: number;       // every delivery, legal or not
  striker: string;
  nonStriker: string;
  recent: string[];      // short tokens for the last few balls, e.g. "4", "W", "wd"
  shots: { x: number; y: number }[];
  lastUpdated: number;
}

export interface AppliedBall {
  state: MatchState;
  runsTotal: number;
  isLegal: boolean;
  overNo: number;
  ballInOver: number;
}

export function initState(
  matchId: string,
  battingTeam: string,
  bowlingTeam: string,
): MatchState {
  return {
    matchId,
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    ballSeq: 0,
    striker: "Batter 1",
    nonStriker: "Batter 2",
    recent: [],
    shots: [],
    lastUpdated: Date.now(),
  };
}

export function overText(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function applyBall(prev: MatchState, ball: BallInput): AppliedBall {
  const s: MatchState = {
    ...prev,
    recent: [...prev.recent],
    shots: [...prev.shots],
  };

  const isLegal = ball.extra !== "wide" && ball.extra !== "noball";
  let runsTotal = 0;
  let token = "";

  switch (ball.extra) {
    case "wide":
      runsTotal = 1 + ball.runs;          // 1 penalty + any extra wides run
      token = ball.runs > 0 ? `${runsTotal}wd` : "wd";
      break;
    case "noball":
      runsTotal = 1 + ball.runs;          // 1 penalty + runs off the bat
      token = ball.runs > 0 ? `${ball.runs}nb` : "nb";
      break;
    case "bye":
      runsTotal = ball.runs;
      token = `${ball.runs}b`;
      break;
    case "legbye":
      runsTotal = ball.runs;
      token = `${ball.runs}lb`;
      break;
    default:
      runsTotal = ball.runs;
      token = ball.wicket ? "W" : String(ball.runs);
  }

  s.runs += runsTotal;
  s.ballSeq += 1;
  if (isLegal) s.legalBalls += 1;
  if (ball.wicket) {
    s.wickets += 1;
    token = "W";
  }

  if (typeof ball.shotX === "number" && typeof ball.shotY === "number") {
    s.shots.push({ x: ball.shotX, y: ball.shotY });
  }

  // Strike rotation: batters cross on odd runs (not on wides — those aren't run).
  const ranOdd = ball.extra !== "wide" && ball.runs % 2 === 1;
  if (ranOdd) swapStrike(s);

  // End of a completed over: change strike.
  if (isLegal && s.legalBalls % 6 === 0) swapStrike(s);

  s.recent.push(token);
  if (s.recent.length > 8) s.recent = s.recent.slice(-8);
  s.lastUpdated = Date.now();

  return {
    state: s,
    runsTotal,
    isLegal,
    overNo: Math.floor((s.legalBalls === 0 ? 0 : s.legalBalls - (isLegal ? 1 : 0)) / 6),
    ballInOver: isLegal ? ((s.legalBalls - 1) % 6) + 1 : 0,
  };
}

function swapStrike(s: MatchState) {
  const t = s.striker;
  s.striker = s.nonStriker;
  s.nonStriker = t;
}
