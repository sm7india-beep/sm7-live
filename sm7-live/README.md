# SM7 Live — starter scaffold

A real-time cricket scoring platform, multi-tenant from day one. This is the
foundation slice: **score one ball and it appears live on an overlay over a
WebSocket**, which proves the hardest part of the system before any features
are added on top.

You don't need to know Docker. The commands below do everything for you.

## What's inside

```
sm7-live/
├── docker-compose.yml      one command starts the whole stack
├── .env.example            copy to .env and set your passwords
├── db/                     Postgres schema (multi-tenant + Row-Level Security)
│   ├── 01_schema.sql       tables + the ball_events coordinate model
│   └── 02_seed.sql         one demo tenant + one live match
├── backend/                TypeScript service (Fastify)
│   └── src/
│       ├── index.ts        REST + WebSocket + static pages
│       ├── scoring.ts      the scoring engine (extend this)
│       ├── db.ts           tenant-scoped database access
│       └── redis.ts        live state + pub/sub fan-out
└── public/                 the light, mobile-first pages
    ├── scorer.html         phone-first scoring pad (with wagon-wheel capture)
    ├── overlay.html        live scorebug for vMix/OBS and LED screens
    └── theme.css           the light sports palette, defined once
```

### How a ball flows
1. The scorer sends the ball to the backend (`POST /api/matches/:id/balls`).
2. The backend validates it, runs the scoring engine, and **saves it to
   Postgres** (the permanent record).
3. It updates the **live state in Redis** (fast) and **publishes** the update.
4. Every overlay/LED screen watching that match gets it pushed over WebSocket —
   in well under a tenth of a second.

This is also why it scales later: the WebSocket part can become its own service
without changing anything, because everything talks through Redis.

---

## Run it on your computer (to try it first)

You need **Docker Desktop** installed (free): https://www.docker.com/products/docker-desktop/

```bash
# 1. Set up your passwords
cp .env.example .env
#    (open .env and change the two passwords — see the security note below)

# 2. Start everything
docker compose up --build
```

Then open:
- http://localhost:3000/scorer.html — the scorer
- http://localhost:3000/overlay.html — the live overlay (open in a second window)

Score a few balls in the scorer and watch the overlay update instantly.

To stop: press `Ctrl+C`, or run `docker compose down`.

---

## Deploy on Hetzner (your live server)

### 1. Create the server
In the Hetzner Cloud console: **Add Server**
- Image: **Ubuntu 24.04**
- Type: **CPX31** (4 vCPU, 8 GB RAM) — good starting size
- Location: **Singapore** (lowest latency to India)
- Add your SSH key (recommended) and create it.

### 2. Connect and install Docker
```bash
ssh root@YOUR_SERVER_IP

# install Docker (official one-line script)
curl -fsSL https://get.docker.com | sh
```

### 3. Get the code onto the server
Push this folder to a Git repository (GitHub/GitLab), then on the server:
```bash
git clone YOUR_REPO_URL sm7-live
cd sm7-live
cp .env.example .env
nano .env        # set strong passwords, then Ctrl+O, Enter, Ctrl+X
```

### 4. Start it
```bash
docker compose up --build -d     # -d runs it in the background
```
It's now live at `http://YOUR_SERVER_IP:3000`.

### 5. Add a domain + HTTPS (recommended, do this early)
Point a domain (e.g. `live.sportsmedia7.com`) at the server IP, then put
**Caddy** in front for automatic free HTTPS. Ask me for the Caddy config when
you reach this step — it's a few lines.

### Updating later
```bash
git pull
docker compose up --build -d
```

---

## Security note (do this before going live)
1. In `.env`, set strong values for `POSTGRES_PASSWORD`.
2. The app database password appears in **two** places and must match:
   - `db/01_schema.sql` → `CREATE ROLE sm7_app LOGIN PASSWORD '...'`
   - `.env` → the password inside `DATABASE_URL`
   Change both to the same new strong password.
3. The demo pages have the tenant and match IDs hardcoded. In the real build
   these come from login + the club's subdomain, never from the page.

Tenant isolation is already enforced by the database itself (Row-Level
Security) — one club can never read another club's data, even if app code has
a bug.

---

## What to build next (in order)
1. Auth + real tenants/subdomains (replace the hardcoded IDs).
2. Full innings model: target/chase, 2nd innings, end-of-innings, result.
3. The overlay **theme engine** (themes as config, one renderer).
4. Tournament + fixtures + points table.
5. Analytics from `ball_events` (wagon wheel, pitch map, player stats).

Notes:
- Editing files in `public/` shows up on browser refresh (no rebuild).
- After changing backend code, run `docker compose restart backend`.
