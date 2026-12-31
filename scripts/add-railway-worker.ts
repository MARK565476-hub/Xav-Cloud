import "dotenv/config";
import { execFileSync } from "node:child_process";
import dns from "node:dns";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * One-step Railway worker onboarding.
 *
 * Give a Railway workspace token and a worker name. The script:
 *   1. registers the worker in XAV (mints a registration token, registers, gets worker ID + token),
 *   2. finds or creates the Railway project, service, variables and public domain,
 *   3. connects the service to the GitHub repository (auto deploy on push),
 *   4. if GitHub is not linked to that Railway account, deploys the local code with `railway up`,
 *   5. waits for /healthz and prints the XAV status.
 *
 * Example:
 *   RAILWAY_API_TOKEN=rlwy_wksp_... XAV_ADMIN_EMAIL=admin@xavcloud.local XAV_ADMIN_PASSWORD=... \
 *     npm run worker:railway -- --name "Worker-ABCD(6)"
 *
 * Options: --token, --name, --service, --project, --repo, --branch, --controller,
 *          --admin-email, --admin-password, --no-local-deploy, --check
 */

// Prefer IPv4: some networks time out on IPv6 to Vercel.
dns.setDefaultResultOrder("ipv4first");

const RAILWAY_API = "https://backboard.railway.com/graphql/v2";
const DEFAULT_CONTROLLER = "https://xav-cloud-services.vercel.app";
const DEFAULT_REPO = "MARK565476-hub/Xav-Cloud";
const DEFAULT_BRANCH = "main";
const JOB_TYPES = ["echo", "sleep", "sha256", "wordcount", "fibonacci", "cpu-benchmark"];

function arg(name: string, fallback?: string): string | undefined {
  const eq = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0) {
    const next = process.argv[index + 1];
    if (next && !next.startsWith("--")) return next;
    return fallback ?? "true";
  }
  return fallback;
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "worker";
}

function log(message: string): void {
  console.log(message);
}

interface GraphQLErrorShape {
  message: string;
}

async function railway<T>(token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(RAILWAY_API, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await response.json()) as { data?: T; errors?: GraphQLErrorShape[] };
  if (body.errors?.length) throw new Error(body.errors.map((error) => error.message).join("; "));
  if (!body.data) throw new Error(`Railway API returned no data (HTTP ${response.status})`);
  return body.data;
}

interface XavSession {
  cookie: string;
  origin: string;
  controller: string;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function xavFetch<T>(session: XavSession, pathname: string, init: RequestInit = {}): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(`${session.controller}${pathname}`, {
        ...init,
        headers: {
          Origin: session.origin,
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...(session.cookie ? { Cookie: session.cookie } : {}),
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(60_000),
      });
      const text = await response.text();
      if (response.ok) return (text ? JSON.parse(text) : {}) as T;
      lastError = new Error(`XAV ${init.method ?? "GET"} ${pathname} failed (HTTP ${response.status}): ${text.slice(0, 300)}`);
      if (response.status < 500 && response.status !== 429) throw lastError;
    } catch (error) {
      if (error === lastError) throw error;
      lastError = error;
    }
    if (attempt < 4) {
      log(`XAV ${pathname} failed, retrying (${attempt}/3) ...`);
      await sleep(4000 * attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function xavLogin(controller: string, email: string, password: string): Promise<XavSession> {
  const origin = new URL(controller).origin;
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(`${controller}/api/auth/login`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, rememberMe: true }),
        signal: AbortSignal.timeout(60_000),
      });
      const text = await response.text();
      if (response.ok) {
        const cookieHeader = response.headers.get("set-cookie") ?? "";
        const cookie = cookieHeader.split(";")[0] ?? "";
        if (!cookie.startsWith("xav_session=")) throw new Error("XAV login did not return a session cookie");
        return { cookie, origin, controller };
      }
      lastError = new Error(`XAV login failed (HTTP ${response.status}): ${text.slice(0, 300)}`);
      if (response.status < 500 && response.status !== 429) throw lastError;
    } catch (error) {
      if (error === lastError) throw error;
      lastError = error;
    }
    if (attempt < 4) {
      log(`XAV login failed, retrying (${attempt}/3) ...`);
      await sleep(4000 * attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

interface RegisteredWorker {
  workerId: string;
  workerCode: string;
  token: string;
  name: string;
}

async function registerInXav(session: XavSession, name: string): Promise<RegisteredWorker> {
  const label = `railway-${slugify(name)}`.slice(0, 80);
  const minted = await xavFetch<{ token: string }>(session, "/api/workers/registration-tokens", {
    method: "POST",
    body: JSON.stringify({ label, provider: "railway", workerType: "normal", expiresInMinutes: 60 }),
  });
  const registered = await xavFetch<{
    credentials: { workerId: string; workerCode: string; token: string };
  }>(session, "/api/workers/register", {
    method: "POST",
    body: JSON.stringify({
      registrationToken: minted.token,
      name,
      provider: "railway",
      workerType: "normal",
      cpuCores: 1,
      memoryMb: 512,
      supportedJobTypes: JOB_TYPES,
      maxConcurrentJobs: 1,
      region: "us-west",
      version: "1.0.0",
      metadata: { host: "railway" },
    }),
  });
  return {
    workerId: registered.credentials.workerId,
    workerCode: registered.credentials.workerCode,
    token: registered.credentials.token,
    name,
  };
}

async function findOrCreateProject(token: string, projectId: string | undefined, projectName: string) {
  if (projectId) {
    const data = await railway<{
      project: { id: string; name: string; environments: { edges: Array<{ node: { id: string; name: string } }> }; services: { edges: Array<{ node: { id: string; name: string } }> } };
    }>(token, `query($id: String!) { project(id: $id) { id name environments { edges { node { id name } } } services { edges { node { id name } } } } }`, { id: projectId });
    return data.project;
  }
  const data = await railway<{
    projects: { edges: Array<{ node: { id: string; name: string } }> };
  }>(token, `query { projects { edges { node { id name } } } }`);
  const projects = data.projects.edges.map((edge) => edge.node);
  let chosen = projects.find((project) => project.name === projectName) ?? (projects.length === 1 ? projects[0] : undefined);
  if (!chosen) {
    const created = await railway<{ projectCreate: { id: string } }>(
      token,
      `mutation($name: String!) { projectCreate(input: { name: $name }) { id } }`,
      { name: projectName },
    );
    chosen = { id: created.projectCreate.id, name: projectName };
    log(`Railway project created: ${chosen.name} (${chosen.id})`);
  } else {
    log(`Railway project: ${chosen.name} (${chosen.id})`);
  }
  const full = await railway<{
    project: { id: string; name: string; environments: { edges: Array<{ node: { id: string; name: string } }> }; services: { edges: Array<{ node: { id: string; name: string } }> } };
  }>(token, `query($id: String!) { project(id: $id) { id name environments { edges { node { id name } } } services { edges { node { id name } } } } }`, { id: chosen.id });
  return full.project;
}

async function findOrCreateService(token: string, project: { id: string; services: { edges: Array<{ node: { id: string; name: string } }> } }, environmentId: string, serviceName: string): Promise<string> {
  const existing = project.services.edges.map((edge) => edge.node).find((service) => service.name === serviceName);
  if (existing) {
    log(`Railway service: ${serviceName} (${existing.id})`);
    return existing.id;
  }
  const created = await railway<{ serviceCreate: { id: string } }>(
    token,
    `mutation($input: ServiceCreateInput!) { serviceCreate(input: $input) { id } }`,
    { input: { projectId: project.id, environmentId, name: serviceName } },
  );
  log(`Railway service created: ${serviceName} (${created.serviceCreate.id})`);
  return created.serviceCreate.id;
}

function findRailwayCli(): string | null {
  const fromEnv = process.env.RAILWAY_BIN;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const candidates = [
    path.join(os.homedir(), ".railway", "bin", process.platform === "win32" ? "railway.exe" : "railway"),
    path.join(os.homedir(), ".local", "bin", "railway"),
  ];
  for (const candidate of candidates) if (existsSync(candidate)) return candidate;
  return "railway";
}

function localDeploy(token: string, projectId: string, serviceId: string): boolean {
  const cli = findRailwayCli();
  if (!cli) {
    log("Railway CLI not found. Install it, or link GitHub in that Railway account.");
    return false;
  }
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, RAILWAY_API_TOKEN: token };
    delete env.RAILWAY_TOKEN;
    delete env.RAILWAY_CONFIG_FILE;
    execFileSync(cli, ["up", "-p", projectId, "-s", serviceId, "-e", "production", "-d", "-y"], {
      cwd: process.cwd(),
      env,
      stdio: "pipe",
      timeout: 240_000,
    });
    return true;
  } catch (error) {
    const stderr = error instanceof Error && "stderr" in error ? String((error as { stderr?: Buffer }).stderr ?? "").slice(-400) : "";
    log(`Local railway up failed: ${error instanceof Error ? error.message : String(error)} ${stderr.trim()}`);
    return false;
  }
}

async function waitForHealth(domain: string, timeoutMs: number): Promise<boolean> {
  const url = `https://${domain}/healthz`;
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (response.ok) {
        const body = (await response.json()) as { status?: string; workerName?: string };
        if (body.status === "ok") {
          log(`Health OK: ${url} (workerName=${body.workerName ?? "?"})`);
          return true;
        }
        last = `status=${body.status ?? "?"}`;
      } else {
        last = `HTTP ${response.status}`;
      }
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    log(`Waiting for ${url} ... (${last})`);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  return false;
}

async function main() {
  const token = (arg("token") ?? process.env.RAILWAY_API_TOKEN ?? "").trim();
  const name = (arg("name") ?? "").trim();
  const checkOnly = flag("check");

  if (!token) throw new Error("Give a Railway workspace token with --token or RAILWAY_API_TOKEN");
  if (!name && !checkOnly) throw new Error("Give a worker name with --name");

  if (checkOnly) {
    const data = await railway<{ projects: { edges: Array<{ node: { id: string; name: string } }> } }>(
      token,
      `query { projects { edges { node { id name } } } }`,
    );
    log(`Railway token OK. Projects: ${data.projects.edges.map((edge) => edge.node.name).join(", ") || "(none)"}`);
    return;
  }

  const slug = slugify(name);
  const serviceName = arg("service") ?? `xav-worker-${slug.replace(/^worker-/, "").slice(0, 24)}`;
  const projectName = arg("project-name") ?? serviceName;
  const repo = arg("repo") ?? DEFAULT_REPO;
  const branch = arg("branch") ?? DEFAULT_BRANCH;
  const controller = (arg("controller") ?? process.env.XAV_CONTROLLER_URL ?? DEFAULT_CONTROLLER).replace(/\/$/, "");
  const email = arg("admin-email") ?? process.env.XAV_ADMIN_EMAIL ?? process.env.SEED_ADMIN_EMAIL;
  const password = arg("admin-password") ?? process.env.XAV_ADMIN_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD;
  const localFallback = !flag("no-local-deploy");

  if (!email || !password) throw new Error("Set XAV_ADMIN_EMAIL and XAV_ADMIN_PASSWORD (or --admin-email / --admin-password)");

  // 1. XAV: login and register the worker.
  log(`XAV controller: ${controller}`);
  const session = await xavLogin(controller, email, password);
  const worker = await registerInXav(session, name);
  log(`XAV worker registered: ${name} (${worker.workerCode}) id=${worker.workerId}`);

  // 2. Railway: project, service, variables, domain.
  const project = await findOrCreateProject(token, arg("project"), projectName);
  const environments = project.environments.edges.map((edge) => edge.node);
  const environment = environments.find((env) => env.name === "production") ?? environments[0];
  if (!environment) throw new Error("Railway project has no environment");
  const serviceId = await findOrCreateService(token, project, environment.id, serviceName);

  // 3. GitHub source (auto deploy on push). Falls back to a local upload when the account has no repo access.
  let githubConnected = true;
  try {
    await railway(token, `mutation($id: String!, $input: ServiceConnectInput!) { serviceConnect(id: $id, input: $input) { id } }`, {
      id: serviceId,
      input: { repo, branch },
    });
    log(`GitHub source connected: ${repo}@${branch} (auto deploy on push)`);
  } catch (error) {
    githubConnected = false;
    log(`GitHub source not connected: ${error instanceof Error ? error.message : String(error)}`);
    log("  To enable auto deploy on push, link GitHub in that Railway account at https://railway.com/account and give the Railway app access to the repo.");
  }

  // 4. Worker variables.
  await railway(token, `mutation($input: VariableCollectionUpsertInput!) { variableCollectionUpsert(input: $input) }`, {
    input: {
      projectId: project.id,
      environmentId: environment.id,
      serviceId,
      variables: {
        WORKER_ID: worker.workerId,
        WORKER_TOKEN: worker.token,
        WORKER_CONTROLLER_URL: controller,
        WORKER_PROVIDER: "railway",
        WORKER_NAME: name,
        WORKER_TYPE: "normal",
        WORKER_HEALTH_PORT: "8081",
        PORT: "8081",
        WORKER_MAX_CONCURRENT_JOBS: "1",
        WORKER_MEMORY_MB: "512",
        WORKER_REGION: "us-west",
        WORKER_SUPPORTED_JOB_TYPES: JOB_TYPES.join(","),
        WORKER_CREDENTIALS_FILE: "",
      },
    },
  });
  log("Worker variables set");

  // 5. Public domain on port 8081.
  let domain: string;
  try {
    const created = await railway<{ serviceDomainCreate: { domain: string } }>(
      token,
      `mutation($input: ServiceDomainCreateInput!) { serviceDomainCreate(input: $input) { domain } }`,
      { input: { environmentId: environment.id, serviceId, targetPort: 8081 } },
    );
    domain = created.serviceDomainCreate.domain;
  } catch (error) {
    const existing = await railway<{ domains: { serviceDomains: Array<{ domain: string }> } }>(
      token,
      `query($serviceId: String!, $environmentId: String!) { domains(serviceId: $serviceId, environmentId: $environmentId) { serviceDomains { domain } } }`,
      { serviceId, environmentId: environment.id },
    ).catch(() => null);
    const found = existing?.domains.serviceDomains[0]?.domain;
    if (!found) throw error;
    domain = found;
  }
  log(`Public domain: https://${domain}`);

  // 6. Deploy when GitHub is not available in this Railway account.
  if (!githubConnected) {
    if (localFallback) {
      log("Deploying local code with railway up ...");
      const uploaded = localDeploy(token, project.id, serviceId);
      if (!uploaded) log("Local upload failed. The service is created; deploy it after fixing GitHub access.");
    } else {
      log("Skipped local upload (--no-local-deploy).");
    }
  }

  // 7. Wait for health, then show the XAV state.
  const healthy = await waitForHealth(domain, 240_000);
  const workers = await xavFetch<{ items: Array<{ id: string; name: string; provider: string; status: string; stale: boolean; lastHeartbeatAt: string | null }> }>(
    session,
    "/api/workers?limit=100",
  );
  const entry = workers.items.find((item) => item.id === worker.workerId);
  log(
    entry
      ? `XAV: ${entry.name} | ${entry.provider} | ${entry.status} | ${entry.stale ? "stale" : "fresh"} | heartbeat ${entry.lastHeartbeatAt ?? "never"}`
      : "XAV: worker not found in list",
  );
  if (!healthy) {
    throw new Error(`Worker ${name} did not become healthy at https://${domain}/healthz`);
  }
  log(`Done. ${name} is online. Service: ${serviceName}, project: ${project.id}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
