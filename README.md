# XAV Cloud Services

**One Cloud. Distributed Power.**

A distributed compute control plane. A Next.js controller accepts jobs, PostgreSQL holds the queue and state, an intelligent dispatcher assigns work, and standalone worker agents (normal services or Docker containers) claim and execute predefined tasks.

```
                    ┌─────────────────────────────────────────────┐
  Operators ───────▶│  Controller (Vercel / Node)                 │
  API clients ─────▶│  Next.js App Router + API routes + services │
                    │  Auth · RBAC · Zod · rate limits · audit    │
                    └───────┬──────────────────────┬──────────────┘
                            │                      │
                    ┌───────▼────────┐    ┌────────▼─────────┐
                    │ PostgreSQL     │    │ Redis (optional) │
                    │ source of truth│    │ BullMQ wake-up   │
                    │ atomic claiming│    └──────────────────┘
                    └───────┬────────┘
                            │ poll / claim / heartbeat
              ┌─────────────▼──────────────────────────────┐
              │ Worker agents (Render services · Docker)   │
              │ register · heartbeat · claim · execute     │
              │ report progress · upload result            │
              └────────────────────────────────────────────┘
```

Deployment targets (10 Render worker services, 10 Docker worker deployments, 1 Vercel controller) are goals, not guaranteed free capacity. Respect provider quotas.

## What is implemented

| Area | Status |
| --- | --- |
| Dashboard pages (overview, workers, dispatcher, jobs, infrastructure, logs, settings) | Done, all read live database data |
| Worker registration tokens, token rotation, enable/disable, deregistration, stale detection | Done |
| Heartbeats and per-worker utilization time series | Done |
| Intelligent dispatcher (least loaded, capability based, round robin, priority aware) | Done |
| Atomic claiming (`FOR UPDATE SKIP LOCKED`), leases, retries, timeouts, cancellation | Done |
| Worker agent with fixed handlers, progress, graceful shutdown, health endpoint | Done |
| PostgreSQL schema, migrations, indexes, triggers | Done |
| Session auth, bcrypt passwords, hashed API keys, RBAC, rate limits, audit logs | Done |
| Redis/BullMQ wake-up channel (optional) | Implemented, not exercised in local tests |
| S3-compatible result storage (optional) | Implemented, not exercised (no credentials) |
| Dockerfile (`web` and `worker` targets), docker-compose, Vercel cron config | Written, Docker daemon was not available to build them here |
| Unit and integration tests | 41 tests passing, including real PostgreSQL via PGlite |

## Quick start

Requirements: Node.js 20+ and a PostgreSQL 14+ database. Redis and S3 are optional.

```bash
npm install
cp .env.example .env          # set DATABASE_URL, AUTH_SECRET, CRON_SECRET, seed password
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:3000 and sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`.

### No PostgreSQL installed?

The repository includes a local PostgreSQL-compatible server based on PGlite (real PostgreSQL compiled to WebAssembly):

```bash
npm run dev:db                # 127.0.0.1:5432, data in .tmp/pglite
# .env: DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres
#       DATABASE_POOL_MAX=1   (PGlite exposes one session)
npm run db:migrate && npm run db:seed
npm run dev
```

Use a managed PostgreSQL instance in production. On a real PostgreSQL server `DATABASE_POOL_MAX` can be 5-10.

### Run simulated workers (no cloud accounts needed)

```bash
npm run simulate -- --count=3 --jobs=8
```

The script checks controller health, mints one-time registration tokens, registers workers through `POST /api/workers/register`, and optionally submits real jobs through `POST /api/jobs` with a temporary local API key. Optional flags: `--controller=http://localhost:3000`, `--provider=local`, `--count=1..10`, `--jobs=0..50`.

### Run the dispatcher daemon

```bash
npm run dispatcher            # ticks every 2s (DISPATCHER_INTERVAL_MS)
```

Job submission also triggers a tick, and `/api/cron/dispatch` is a safe fallback for Vercel Cron.

## Environment variables

See `.env.example` for the complete list.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL`, `DATABASE_SSL`, `DATABASE_POOL_MAX` | PostgreSQL connection |
| `AUTH_SECRET` | Required in production; seed/session material |
| `CRON_SECRET` | Bearer secret for `/api/cron/dispatch` |
| `APP_URL` | Public controller URL |
| `REDIS_URL` | Optional Redis for BullMQ wake-ups and rate limits |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | Optional S3-compatible result storage |
| `WORKER_STALE_SECONDS` | Default heartbeat cutoff for new installations |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Admin created by `npm run db:seed` |

Worker host variables are documented below. Never commit secrets.

## Worker agents

1. Create a registration token in **Workers → Register worker** (or `POST /api/workers/registration-tokens`). Tokens are single-use, expire, and are scoped to one provider and worker type.
2. Start the agent with `WORKER_REGISTRATION_TOKEN`. It registers once and writes `WORKER_ID` and `WORKER_TOKEN` to `.worker-credentials.json` (mode 0600). The file is in `.gitignore`.
3. Restart with `WORKER_ID` + `WORKER_TOKEN`, or point `WORKER_CREDENTIALS_FILE` at the saved file (the registration token cannot be reused).

```bash
WORKER_CONTROLLER_URL=https://your-controller.vercel.app \
WORKER_REGISTRATION_TOKEN=wrt_... \
WORKER_PROVIDER=render WORKER_TYPE=normal WORKER_NAME=render-worker-01 \
npm run worker
```

Worker configuration:

| Variable | Default | Notes |
| --- | --- | --- |
| `WORKER_CONTROLLER_URL` | `http://localhost:3000` | Controller base URL |
| `WORKER_ID`, `WORKER_TOKEN` | — | Stable credentials after first registration |
| `WORKER_REGISTRATION_TOKEN` | — | One-time registration |
| `WORKER_PROVIDER` | `local` | Provider identifier, matches token scope |
| `WORKER_TYPE` | `normal` | `normal` or `docker`, matches token scope |
| `WORKER_NAME` | host name | Display name |
| `WORKER_CPU_CORES` | host cores | Reported CPU capacity |
| `WORKER_MEMORY_MB` | host RAM | Used for memory percentage |
| `WORKER_SUPPORTED_JOB_TYPES` | all | Comma list from the allowed handlers |
| `WORKER_MAX_CONCURRENT_JOBS` | `1` | Concurrency limit |
| `WORKER_POLL_INTERVAL_MS` | `2000` | Claim poll interval |
| `WORKER_HEARTBEAT_INTERVAL_MS` | `10000` | Heartbeat interval |
| `WORKER_HEALTH_PORT` | `8081` | `GET /healthz`; `0` disables |
| `WORKER_SHUTDOWN_GRACE_MS` | `20000` | Time to finish jobs on SIGTERM |
| `WORKER_CREDENTIALS_FILE` | `.worker-credentials.json` | Where first-registration credentials are saved (mode 0600) |
| `WORKER_PRINT_CREDENTIALS` | `false` | `true` also prints the tokens to stdout; keep it off on shared hosts |

Allowed handlers: `echo`, `sleep`, `sha256`, `wordcount`, `fibonacci`, `cpu-benchmark`. Payloads are validated with Zod on the controller and again on the worker. Workers never run shell commands and never evaluate job content. Cancellation is delivered on progress reports; the agent aborts the running handler. Shutdown stops claiming, waits for active jobs, aborts leftovers, and reports failures.

### Docker

```bash
docker build --target worker -t xav-worker .
docker run --rm --name xav-worker-01 --cpus=1 --memory=512m \
  -e WORKER_CONTROLLER_URL=https://your-controller.example \
  -e WORKER_REGISTRATION_TOKEN=wrt_... \
  -e WORKER_PROVIDER=docker -e WORKER_TYPE=docker -e WORKER_NAME=docker-worker-01 \
  -p 8081:8081 xav-worker
```

`docker compose up -d postgres redis migrate seed web dispatcher` starts the data layer and controller. Worker services read `WORKER_01_ID` / `WORKER_01_TOKEN` (or `WORKER_02_*`) from the environment after you provision them through a registration token. Compose includes restart policies, CPU/memory limits and health checks for every service.

## Architecture

```
src/
  app/            Next.js pages and API route handlers (thin HTTP layer)
  components/     Dashboard UI, charts, forms
  lib/            env, db pool, auth, RBAC, rate limiting, queue, storage, validation, audit
  modules/
    auth/         login, API keys
    workers/      registration, heartbeat, lifecycle
    dispatcher/   scoring (pure), dispatch tick, claim, progress, complete, fail
    jobs/         create, list, detail, retry, cancel, result
    monitoring/   overview, time series, events, audit, execution history
    providers/    provider account limits
    settings/     dispatcher and system settings
  types/          domain types
worker/           standalone agent (config, HTTP client, handlers, agent loop)
scripts/          migrate, seed, dispatcher daemon, simulated workers, local PGlite
migrations/       SQL migrations
tests/            unit and integration tests
```

### Database

Tables: `roles`, `users`, `sessions`, `api_keys`, `registration_tokens`, `provider_accounts`, `workers`, `worker_heartbeats`, `jobs`, `job_attempts`, `job_results`, `job_result_blobs`, `dispatcher_settings`, `dispatch_decisions`, `system_events`, `audit_logs`, `system_settings`, `rate_limit_windows`, plus `schema_migrations`.

Constraints enforce valid statuses, priorities (1-10), attempts, timeouts and idempotency keys. Indexes cover the queue order, running leases, worker heartbeats, events and audit lookups. `updated_at` triggers exist on mutable core tables.

### Add a Railway worker in one step

Give a Railway workspace token (from https://railway.com/account/tokens) and a worker name. The script registers the worker in XAV, creates the Railway project, service, variables and public domain, connects the GitHub repo for auto deploy on push, and waits for `/healthz`.

```bash
RAILWAY_API_TOKEN=rlwy_wksp_... \
XAV_ADMIN_EMAIL=admin@xavcloud.local XAV_ADMIN_PASSWORD=... \
npm run worker:railway -- --name "Worker-ABCD(6)"
```

Options: `--token`, `--name`, `--service`, `--project`, `--repo`, `--branch`, `--controller`, `--admin-email`, `--admin-password`, `--check` (validate the token only). The controller defaults to `https://xav-cloud-services.vercel.app`; set `XAV_CONTROLLER_URL` for another controller.

If the Railway account is not linked to GitHub, `serviceConnect` fails with "User does not have access to the repo". The script then deploys the local code with `railway up`. To get auto deploy on push for that worker, link GitHub in that Railway account (https://railway.com/account) and give the Railway app access to `MARK565476-hub/Xav-Cloud`.

### Keep Render free workers awake

Render Free web services sleep after 15 minutes without traffic, and each workspace gets 750 Free instance hours per month (shared by all services). Supabase pg_cron + pg_net (`migrations/003_keepalive.sql`) pings all worker health endpoints every 5 minutes so they stay online. `cron.job` shows the schedule and `net._http_response` shows the ping results. The workflow `.github/workflows/keep-workers-awake.yml` does the same, but GitHub Actions did not run it for this repo. Note: keeping three workers awake 24/7 needs about 2232 hours per month, so the workspace will run out of free hours in about 10 days. Options: keep only one worker online (744 hours), or upgrade workers to paid instances (no sleep, no hour limit).

### Dispatcher

- Eligibility filters: enabled, online, fresh heartbeat, supported job type, worker capacity, provider enabled and under its job/worker limits.
- Scoring combines CPU, memory, load and heartbeat health with strategy adjustments (`smart` (default), `least_loaded`, `capability_based`, `round_robin`, `priority_aware`).
- `smart` blends live headroom with reliability (success rate), speed (average run time for the job type), skill (fewer job types = more specialized), experience, provider room and a short cooldown after recent failures of the same job type. All weights and limits are editable in Settings.
- Assignment (`dispatchTick`) moves queued jobs to `dispatched` with a recorded decision, score, reason and dispatch latency. Stale workers become `offline`, orphaned assignments return to the queue, expired leases become retries or terminal timeouts.
- Claiming is atomic: a PostgreSQL transaction locks the worker and the chosen job with `FOR UPDATE SKIP LOCKED`, increments attempts, sets the lease, and creates a `job_attempts` row. Two workers cannot claim one job.
- Execution is at-least-once. Completion is idempotent per attempt; a repeated completion returns success without duplicating the result. Results are limited to 512 KiB and stored in PostgreSQL or S3.

### API

All routes are JSON. Dashboard routes use the session cookie; API keys use `Authorization: Bearer xk_...`. Mutating cookie-authenticated requests require a same-origin `Origin` header. API keys, workers and logins have separate rate limits.

| Method | Path | Permission |
| --- | --- | --- |
| POST | `/api/auth/login`, `/api/auth/logout` | public / session |
| GET | `/api/auth/me` | session |
| GET | `/api/health` | public |
| POST | `/api/workers/register` | registration token |
| POST | `/api/workers/heartbeat` | worker token |
| GET | `/api/workers` | `workers:read` |
| GET | `/api/workers/:id` | `workers:read` |
| POST | `/api/workers/:id/enable` · `disable` · `deregister` · `rotate-token` | `workers:write` |
| GET/POST | `/api/workers/registration-tokens` | `workers:read` / `workers:write` |
| POST | `/api/workers/jobs/claim` | worker token |
| GET | `/api/workers/jobs/pending` | worker token |
| POST | `/api/workers/jobs/:id/progress` · `complete` · `fail` | worker token |
| POST | `/api/workers/logs` | worker token |
| POST | `/api/jobs` | `jobs:write` |
| GET | `/api/jobs`, `/api/jobs/:id`, `/api/jobs/:id/result` | `jobs:read` |
| POST | `/api/jobs/:id/retry` · `cancel` | `jobs:write` |
| GET | `/api/dispatcher/status` · `statistics` | `dispatcher:read` |
| PATCH | `/api/dispatcher/settings` | `dispatcher:write` |
| POST | `/api/dispatcher/tick` | `dispatcher:write` |
| GET | `/api/monitoring/overview` · `events` · `timeseries` · `audit` | `monitoring:read` (`audit:read` for audit) |
| GET/POST | `/api/providers` | `providers:read` / `providers:write` |
| PATCH | `/api/providers/:id` | `providers:write` |
| GET/PATCH | `/api/settings` | `settings:read` / `settings:write` |
| GET/POST | `/api/api-keys` | `apikeys:manage` |
| DELETE | `/api/api-keys/:id` | `apikeys:manage` |
| GET/POST | `/api/cron/dispatch` | `CRON_SECRET` bearer |

Roles: `admin` (all), `operator` (jobs, workers, dispatcher, providers, read monitoring), `viewer` (read-only). API keys carry explicit scopes, or `*`.

## Deploying to Vercel

1. Create a managed PostgreSQL database (Neon, Supabase, Render, ...) and optionally Redis. Set `DATABASE_URL`, `DATABASE_SSL=true`, `AUTH_SECRET`, `CRON_SECRET`, `APP_URL` in Vercel. Run `npm run db:migrate` and `npm run db:seed` against that database from your machine or CI.
2. Deploy the repository. `vercel.json` schedules `GET /api/cron/dispatch` once a day, because the Vercel Hobby plan allows only daily cron jobs. Job submission also triggers dispatch and workers claim jobs directly, so the cron is only a fallback. On Pro you can change the schedule to `* * * * *`. Vercel sends `Authorization: Bearer $CRON_SECRET`.
3. Deploy the dispatcher daemon as a long-running Render Background Worker or container: `npm run dispatcher` (set `DATABASE_URL` and optionally `REDIS_URL`).
4. Deploy workers outside Vercel: Render worker services run `npm run worker`, Docker workers use the `worker` image target. Each needs its own registration token. `render.yaml` defines one Render worker web service (`xav-worker-01`) from the Docker worker image. Render needs a Git repository to deploy it.
5. Serverless functions never hold long-lived dispatcher state. All queues live in PostgreSQL/Redis and all secrets come from environment variables.

## Security

- Passwords: bcrypt. Sessions: random tokens stored as SHA-256 hashes, HttpOnly + SameSite=Lax cookie, Secure in production, server-side expiry and revocation.
- Worker and API tokens are shown once and stored only as SHA-256 hashes. Worker token rotation keeps the old token valid for 10 minutes. Registration tokens are single-use and scoped.
- RBAC is enforced on every API route through permission checks.
- Rate limits (login per IP, API per principal, workers per worker, registration per IP) persist in PostgreSQL or Redis.
- Cross-origin cookie-authenticated mutations are rejected.
- All inputs are validated with Zod; job payloads are capped per type and result size is capped.
- Worker handlers are predefined. No shell execution.
- Sensitive actions write to `audit_logs`; operational events and worker logs write to `system_events`.

## Testing

```bash
npm test               # unit + integration (41 tests)
npm run typecheck
npm run build
```

Integration tests start PGlite (real PostgreSQL in WASM) and expose it over the PostgreSQL wire protocol on `127.0.0.1:55432`, run all migrations, and exercise registration, token scope and reuse, public registration route, heartbeats, full job lifecycle and result download, idempotency, concurrent claims, retry/failure, lease expiry, disabled and stale workers, manual retry/cancel, API key auth and scopes, cross-origin rejection, rate limits and overview metrics. Unit tests cover scoring and eligibility, job payload validation, worker handlers and token helpers.

## Known limits

- Redis/BullMQ notifications and S3 result storage are implemented but were not exercised here (no Redis or S3 credentials on the build machine).
- The Docker images and compose stack were written but not built or run on this machine (no Docker daemon). The web image was validated with `npm run build` only.
- Vercel deployment and Vercel Cron were not tested against the live platform.
- PGlite is a local convenience. Its socket multiplexer is experimental; keep `DATABASE_POOL_MAX=1` with it and use real PostgreSQL for production.
- Provider limits are configuration values; the platform does not create Render services or Docker deployments from provider APIs and never automates account creation.
