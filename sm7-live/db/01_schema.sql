-- SM7 Live — database schema
-- Multi-tenant from day one. Tenant isolation is enforced by Postgres
-- Row-Level Security (RLS), not just application code.
--
-- This script runs once, as the superuser, when the Postgres container
-- first starts (via /docker-entrypoint-initdb.d).

-- ---------------------------------------------------------------------------
-- Application role
-- ---------------------------------------------------------------------------
-- The backend connects as this NON-superuser role so that RLS actually
-- applies to it. (Superusers and table owners bypass RLS.)
--
-- SECURITY: change this password here AND in .env (DATABASE_URL) before
-- deploying to a real server.
CREATE ROLE sm7_app LOGIN PASSWORD 'sm7_app_pw';

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
CREATE TABLE tenants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text UNIQUE NOT NULL,
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE matches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          text NOT NULL,
  team_a        text NOT NULL,
  team_b        text NOT NULL,
  batting_first text NOT NULL,            -- which team bats first (team_a / team_b)
  status        text NOT NULL DEFAULT 'live',
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per delivery. This is the source of truth everything else reads:
-- live overlay, scorecard, wagon wheel, pitch map, player stats, reports.
CREATE TABLE ball_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  match_id      uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  innings_no    int  NOT NULL DEFAULT 1,
  ball_seq      int  NOT NULL,            -- absolute delivery order within innings
  over_no       int,
  ball_in_over  int,
  is_legal      boolean NOT NULL,
  extra_type    text NOT NULL DEFAULT 'none',   -- none / wide / noball / bye / legbye
  runs_bat      int NOT NULL DEFAULT 0,
  runs_extra    int NOT NULL DEFAULT 0,
  runs_total    int NOT NULL DEFAULT 0,
  wicket        boolean NOT NULL DEFAULT false,
  wicket_type   text,
  -- Wagon wheel: normalised so it renders on any field size (-1..1, batsman at 0,0)
  shot_x        real,
  shot_y        real,
  -- Pitch map: normalised line (0=leg .. 1=off) and length (0=keeper .. 1=bowler)
  pitch_x       real,
  pitch_y       real,
  commentary    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ball_events_match_idx ON ball_events (match_id, innings_no, ball_seq);

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
-- Every query from the app is automatically restricted to the tenant set in
-- the session variable app.tenant_id. If that variable is unset, NO rows are
-- visible and NO inserts are allowed — secure by default.
ALTER TABLE tenants     ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches     ENABLE ROW LEVEL SECURITY;
ALTER TABLE ball_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON tenants
  USING (id = current_setting('app.tenant_id', true)::uuid);

CREATE POLICY tenant_isolation ON matches
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE POLICY tenant_isolation ON ball_events
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------------
-- Grants for the application role
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO sm7_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sm7_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sm7_app;
