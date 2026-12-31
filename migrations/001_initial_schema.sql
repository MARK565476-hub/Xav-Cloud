-- XAV Cloud Services initial schema
-- PostgreSQL 14+

CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (name IN ('admin', 'operator', 'viewer')),
  description text,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO roles (name, description, permissions) VALUES
  ('admin', 'Full platform control', '["*"]'::jsonb),
  ('operator', 'Run jobs and manage workers', '["workers:read","workers:write","jobs:read","jobs:write","dispatcher:read","dispatcher:write","monitoring:read","providers:read","providers:write"]'::jsonb),
  ('viewer', 'Read-only access', '["workers:read","jobs:read","dispatcher:read","monitoring:read","providers:read"]'::jsonb)
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  display_name text NOT NULL,
  role_id uuid NOT NULL REFERENCES roles(id),
  is_active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  ip text,
  user_agent text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_keys_prefix_idx ON api_keys (key_prefix);

CREATE TABLE IF NOT EXISTS registration_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  token_prefix text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  provider text NOT NULL,
  worker_type text NOT NULL CHECK (worker_type IN ('normal', 'docker')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS registration_tokens_prefix_idx ON registration_tokens (token_prefix);

CREATE TABLE IF NOT EXISTS provider_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  provider text NOT NULL CHECK (provider IN ('render', 'docker', 'other')),
  account_ref text,
  region text,
  max_workers integer NOT NULL DEFAULT 10 CHECK (max_workers > 0),
  max_concurrent_jobs integer NOT NULL DEFAULT 5 CHECK (max_concurrent_jobs > 0),
  enabled boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  provider text NOT NULL,
  worker_type text NOT NULL CHECK (worker_type IN ('normal', 'docker')),
  registration_token_id uuid REFERENCES registration_tokens(id) ON DELETE SET NULL,
  token_hash text NOT NULL,
  token_prefix text NOT NULL,
  previous_token_hash text,
  previous_token_expires_at timestamptz,
  token_rotated_at timestamptz,
  cpu_cores double precision NOT NULL DEFAULT 1 CHECK (cpu_cores > 0),
  memory_mb integer NOT NULL DEFAULT 512 CHECK (memory_mb > 0),
  supported_job_types text[] NOT NULL DEFAULT '{}',
  max_concurrent_jobs integer NOT NULL DEFAULT 1 CHECK (max_concurrent_jobs > 0),
  current_job_count integer NOT NULL DEFAULT 0 CHECK (current_job_count >= 0),
  cpu_usage double precision NOT NULL DEFAULT 0 CHECK (cpu_usage >= 0),
  memory_usage double precision NOT NULL DEFAULT 0 CHECK (memory_usage >= 0),
  enabled boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'busy', 'offline', 'disabled')),
  region text,
  version text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  jobs_completed integer NOT NULL DEFAULT 0,
  jobs_failed integer NOT NULL DEFAULT 0,
  last_heartbeat_at timestamptz,
  connected_at timestamptz,
  deregistered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workers_status_idx ON workers (status, enabled);
CREATE INDEX IF NOT EXISTS workers_provider_idx ON workers (provider);
CREATE INDEX IF NOT EXISTS workers_heartbeat_idx ON workers (last_heartbeat_at);
CREATE INDEX IF NOT EXISTS workers_token_prefix_idx ON workers (token_prefix);

CREATE TABLE IF NOT EXISTS worker_heartbeats (
  id bigserial PRIMARY KEY,
  worker_id uuid NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  cpu_usage double precision NOT NULL,
  memory_usage double precision NOT NULL,
  current_job_count integer NOT NULL DEFAULT 0,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS worker_heartbeats_worker_time_idx ON worker_heartbeats (worker_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS worker_heartbeats_time_idx ON worker_heartbeats (recorded_at DESC);

CREATE TABLE IF NOT EXISTS jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type text NOT NULL,
  priority integer NOT NULL DEFAULT 5 CHECK (priority BETWEEN 1 AND 10),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'dispatched', 'running', 'completed', 'failed', 'cancelled', 'timed_out')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_worker_id uuid REFERENCES workers(id) ON DELETE SET NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 20),
  timeout_seconds integer NOT NULL DEFAULT 300 CHECK (timeout_seconds BETWEEN 5 AND 3600),
  cancel_requested boolean NOT NULL DEFAULT false,
  next_attempt_at timestamptz,
  lease_expires_at timestamptz,
  assigned_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  duration_ms integer,
  result_location text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_idempotency_idx ON jobs (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS jobs_queue_idx ON jobs (status, priority DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS jobs_worker_idx ON jobs (assigned_worker_id, status);
CREATE INDEX IF NOT EXISTS jobs_created_idx ON jobs (created_at DESC);
CREATE INDEX IF NOT EXISTS jobs_lease_idx ON jobs (lease_expires_at) WHERE status = 'running';
CREATE INDEX IF NOT EXISTS jobs_next_attempt_idx ON jobs (next_attempt_at) WHERE status = 'queued';

CREATE TABLE IF NOT EXISTS job_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  worker_id uuid REFERENCES workers(id) ON DELETE SET NULL,
  attempt_number integer NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed', 'timed_out', 'cancelled')),
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  progress_message text,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  duration_ms integer,
  UNIQUE (job_id, attempt_number)
);
CREATE INDEX IF NOT EXISTS job_attempts_job_idx ON job_attempts (job_id, started_at DESC);

CREATE TABLE IF NOT EXISTS job_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL UNIQUE REFERENCES jobs(id) ON DELETE CASCADE,
  attempt_id uuid REFERENCES job_attempts(id) ON DELETE SET NULL,
  storage_key text NOT NULL,
  storage_backend text NOT NULL CHECK (storage_backend IN ('database', 's3')),
  size_bytes integer NOT NULL DEFAULT 0,
  checksum text,
  content_type text NOT NULL DEFAULT 'application/json',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS job_result_blobs (
  storage_key text PRIMARY KEY,
  data bytea NOT NULL,
  content_type text NOT NULL DEFAULT 'application/json',
  size_bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dispatcher_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  strategy text NOT NULL DEFAULT 'least_loaded' CHECK (strategy IN ('least_loaded', 'capability_based', 'round_robin', 'priority_aware')),
  weights jsonb NOT NULL DEFAULT '{"cpu":0.3,"memory":0.25,"load":0.3,"health":0.15}'::jsonb,
  retry_max_attempts integer NOT NULL DEFAULT 3 CHECK (retry_max_attempts BETWEEN 1 AND 20),
  retry_backoff_seconds integer NOT NULL DEFAULT 10 CHECK (retry_backoff_seconds BETWEEN 0 AND 3600),
  job_timeout_seconds integer NOT NULL DEFAULT 300 CHECK (job_timeout_seconds BETWEEN 5 AND 3600),
  stale_worker_seconds integer NOT NULL DEFAULT 90 CHECK (stale_worker_seconds BETWEEN 15 AND 3600),
  max_dispatch_per_tick integer NOT NULL DEFAULT 25 CHECK (max_dispatch_per_tick BETWEEN 1 AND 500),
  queue_paused boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO dispatcher_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS dispatch_decisions (
  id bigserial PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  worker_id uuid REFERENCES workers(id) ON DELETE SET NULL,
  strategy text NOT NULL,
  score double precision NOT NULL,
  reason text NOT NULL,
  dispatch_latency_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dispatch_decisions_time_idx ON dispatch_decisions (created_at DESC);
CREATE INDEX IF NOT EXISTS dispatch_decisions_worker_idx ON dispatch_decisions (worker_id, created_at DESC);

CREATE TABLE IF NOT EXISTS system_events (
  id bigserial PRIMARY KEY,
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('debug', 'info', 'warn', 'error')),
  source text NOT NULL CHECK (source IN ('controller', 'dispatcher', 'worker', 'database', 'queue', 'auth', 'api')),
  category text NOT NULL,
  message text NOT NULL,
  worker_id uuid REFERENCES workers(id) ON DELETE SET NULL,
  job_id uuid REFERENCES jobs(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS system_events_time_idx ON system_events (created_at DESC);
CREATE INDEX IF NOT EXISTS system_events_source_idx ON system_events (source, created_at DESC);
CREATE INDEX IF NOT EXISTS system_events_worker_idx ON system_events (worker_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id bigserial PRIMARY KEY,
  actor_type text NOT NULL CHECK (actor_type IN ('user', 'api_key', 'worker', 'system')),
  actor_id text,
  action text NOT NULL,
  target_type text,
  target_id text,
  ip text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_time_idx ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON audit_logs (actor_type, actor_id);

CREATE TABLE IF NOT EXISTS system_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  registration_enabled boolean NOT NULL DEFAULT true,
  maintenance_mode boolean NOT NULL DEFAULT false,
  session_ttl_hours integer NOT NULL DEFAULT 168 CHECK (session_ttl_hours BETWEEN 1 AND 8760),
  api_rate_limit_per_minute integer NOT NULL DEFAULT 120 CHECK (api_rate_limit_per_minute BETWEEN 10 AND 10000),
  worker_rate_limit_per_minute integer NOT NULL DEFAULT 600 CHECK (worker_rate_limit_per_minute BETWEEN 60 AND 100000),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS rate_limit_windows (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0
);

CREATE OR REPLACE FUNCTION xav_set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_set_updated_at ON users;
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION xav_set_updated_at();
DROP TRIGGER IF EXISTS workers_set_updated_at ON workers;
CREATE TRIGGER workers_set_updated_at BEFORE UPDATE ON workers FOR EACH ROW EXECUTE FUNCTION xav_set_updated_at();
DROP TRIGGER IF EXISTS jobs_set_updated_at ON jobs;
CREATE TRIGGER jobs_set_updated_at BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION xav_set_updated_at();
DROP TRIGGER IF EXISTS provider_accounts_set_updated_at ON provider_accounts;
CREATE TRIGGER provider_accounts_set_updated_at BEFORE UPDATE ON provider_accounts FOR EACH ROW EXECUTE FUNCTION xav_set_updated_at();
