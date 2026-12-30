/**
 * Vercel REST API client. Docs: https://vercel.com/docs/rest-api
 * Token is a personal access token, stored in expo-secure-store.
 * Note: v9/v6 paths are legacy but stable; v13 detail uses id/readyState (normalized below).
 */

export interface VercelProject {
  id: string;
  name: string;
  framework: string | null;
  latestDeployments?: VercelDeployment[];
  /** Last activity — the only sane sort key for a project list. */
  updatedAt?: number;
  /** A paused project still lists normally unless this is surfaced. */
  paused?: boolean;
  live?: boolean;
  /**
   * The *current production* deployment, which is not the same as
   * latestDeployments[0] — that one may be a preview.
   */
  targets?: { production?: VercelDeployment | null };
  /** Connected git repo: type/repo/org/productionBranch. */
  link?: { type?: string; repo?: string; org?: string; owner?: string; productionBranch?: string };
  /** Only on the single-project response, not the list. */
  nodeVersion?: string;
  serverlessFunctionRegion?: string;
  /** False for a project that has never deployed — distinct from "no production". */
  hasDeployments?: boolean;
  /** The analytics ID alone does not establish that analytics is enabled. */
  webAnalytics?: { id?: string; enabledAt?: number };
}

export interface VercelDomain {
  name: string;
  apexName?: string;
  verified: boolean;
  /** The exact DNS records to add, when `verified` is false. */
  verification?: { type: string; domain: string; value: string; reason?: string }[];
  redirect?: string | null;
  gitBranch?: string | null;
}

export type VercelDeployState =
  | 'BUILDING'
  | 'ERROR'
  | 'INITIALIZING'
  | 'QUEUED'
  | 'READY'
  | 'CANCELED'
  | 'BLOCKED'
  | 'UPLOADING';

/** `READY` alone doesn't say whether production traffic is actually on it. */
export type VercelReadySubstate = 'STAGED' | 'ROLLING' | 'PROMOTED';

/** A deployment can be READY with failed checks — state does not imply healthy. */
export type VercelChecksState = 'registered' | 'running' | 'completed';
export type VercelChecksConclusion = 'succeeded' | 'failed' | 'skipped' | 'canceled';

export interface VercelDeployment {
  uid: string;
  name: string;
  url: string;
  state: VercelDeployState;
  target: 'production' | 'preview' | null;
  createdAt: number;
  ready?: number;
  buildingAt?: number;
  meta?: {
    githubCommitMessage?: string;
    githubCommitRef?: string;
    githubCommitAuthorName?: string;
    githubCommitSha?: string;
  };
  inspectorUrl: string | null;

  // ---- Fields the v13 payload already carries and we used to discard. ----

  /** Needed for promote and rollback — both are project-scoped endpoints. */
  projectId?: string;
  /** STAGED/ROLLING/PROMOTED. Distinguishes "built" from "serving production". */
  readySubstate?: VercelReadySubstate;
  checksState?: VercelChecksState;
  checksConclusion?: VercelChecksConclusion;
  /** Who deployed it — not necessarily the commit author. */
  creator?: { uid?: string; username?: string; avatar?: string };
  /** Best-effort origin: git | cli | redeploy | v0-web … metrics only, never gate on it. */
  source?: string;
  /** Failure detail, so the reason is visible without opening the logs. */
  errorCode?: string;
  errorMessage?: string | null;
  errorStep?: string;
  errorLink?: string;
  /** Present when the build died out of memory. */
  oomReport?: unknown;
  /** Silent failure mode: READY but the alias never got assigned. */
  aliasError?: { code: string; message: string } | null;
  aliasWarning?: { code: string; message: string; link?: string; action?: string } | null;
  /** The domains users actually hit, vs the dpl-*.vercel.app URL. */
  alias?: string[];
  aliasFinal?: string | null;
  /** "Queued behind other builds" vs actually building. */
  isInConcurrentBuildsQueue?: boolean;
  isInSystemBuildsQueue?: boolean;
  /** Queue-vs-build breakdown alongside buildingAt/ready. */
  bootedAt?: number;
  initReadyAt?: number;
  /** Only on the v7 list response — gates whether rollback is offered. */
  isRollbackCandidate?: boolean;

  // ---- Build environment. The dashboard's "Deployment Settings" panel. ----

  /** e.g. "24.x". */
  nodeVersion?: string;
  /** Where the functions run, vs `createdIn` — where the build machine ran. */
  regions?: string[];
  createdIn?: string;
  projectSettings?: { framework?: string | null; [k: string]: unknown };
  /** Cron jobs this deployment registered. Empty array when none. */
  crons?: { path?: string; schedule?: string }[];
  /**
   * Build outputs. `output[].functionName` is an opaque team-scoped hash, not a
   * route — useful as a count of serverless functions, useless as a label.
   */
  lambdas?: { id?: string; output?: { path?: string; functionName?: string }[] }[];
  /** Timeline marks. `deploymentPhases` documents the real ordering. */
  aliasAssignedAt?: number;
  buildContainerFinishedAt?: number;
}

/**
 * The dashboard's phase accordion, reconstructed from the deployment's own
 * timestamps — the events feed carries no phase structure (every line reports
 * the same single `info.type: 'build'`), so this is the only source.
 *
 * Ordering verified against a real deployment: createdAt = bootedAt (queued) →
 * buildingAt → ready = initReadyAt → aliasAssignedAt. `buildContainerFinishedAt`
 * lands ~2 min AFTER ready — it is container teardown, not user-visible work,
 * so it is deliberately not shown.
 */
export function deploymentPhases(d: VercelDeployment): { label: string; ms: number }[] {
  const out: { label: string; ms: number }[] = [];
  const push = (label: string, from?: number, to?: number) => {
    if (from && to && to > from) out.push({ label, ms: to - from });
  };
  push('Queued', d.createdAt, d.buildingAt);
  push('Build', d.buildingAt, d.ready);
  push('Domains', d.ready, d.aliasAssignedAt);
  return out;
}

/**
 * Raw v13 detail shape. Field names differ from the list API (`id`/`readyState`
 * vs `uid`/`state`); everything is normalized in `normalizeDeployment`.
 */
interface VercelDeploymentV13 extends Omit<VercelDeployment, 'uid' | 'state'> {
  id: string;
  uid?: string;
  readyState: VercelDeployState;
  state?: VercelDeployState;
  /** Structured git metadata — only present when `withGitRepoInfo=true` is sent. */
  gitSource?: { ref?: string; sha?: string; repoId?: string | number; type?: string };
}

export interface VercelLogEvent {
  type: string; // 'stdout' | 'stderr' | 'command' | 'exit' | 'alias-assigned' | ...
  created: number;
  /**
   * Log line. Flat on the event — verified against both v3 transports, the
   * plain-JSON array and the follow=1 NDJSON stream. There is no `payload`
   * wrapper: reading `payload.text` yields undefined for every event and the
   * log pane renders empty. Non-log events (alias-assigned, …) omit `text`.
   */
  text?: string;
  /** 'error' | 'warning' | undefined — set independently of `type`: real build
   *  failures arrive as type 'stdout' with level 'error'. */
  level?: string;
}

export class VercelApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
    this.name = 'VercelApiError';
  }
}

const BASE = 'https://api.vercel.com';

async function request<T>(token: string, path: string, teamId?: string): Promise<T> {
  const sep = path.includes('?') ? '&' : '?';
  const url = `${BASE}${path}${teamId ? `${sep}teamId=${encodeURIComponent(teamId)}` : ''}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const retryAfter = res.headers.get('Retry-After');
    throw new VercelApiError(
      res.status,
      `${res.status} ${res.statusText}: ${body.slice(0, 200)}`,
      retryAfter ? Number(retryAfter) : undefined,
    );
  }
  return res.json() as Promise<T>;
}

/**
 * Vercel returns deployments in three shapes depending on the endpoint:
 * v6 list uses uid/state, v13 detail uses id/readyState, and the deployments
 * nested inside /v9/projects use readyState too. Every deployment crossing this
 * module's boundary goes through here so the UI only ever sees uid/state.
 */
function normalizeDeployment(d: Partial<VercelDeploymentV13> & Partial<VercelDeployment>): VercelDeployment {
  return {
    ...d,
    uid: d.uid ?? d.id ?? '',
    state: d.state ?? d.readyState ?? 'QUEUED',
  } as VercelDeployment;
}

/** Write helper. `request` is GET-only; every mutating call goes through here. */
async function mutate<T>(
  token: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  teamId?: string,
  body?: unknown,
): Promise<T> {
  const sep = path.includes('?') ? '&' : '?';
  const url = `${BASE}${path}${teamId ? `${sep}teamId=${encodeURIComponent(teamId)}` : ''}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const retryAfter = res.headers.get('Retry-After');
    throw new VercelApiError(
      res.status,
      `${res.status} ${res.statusText}: ${text.slice(0, 200)}`,
      retryAfter ? Number(retryAfter) : undefined,
    );
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/**
 * Both project endpoints embed deployments in the *list* shape (`id`/
 * `readyState`, no `state`) — including `targets.production`, which was easy to
 * miss and renders as an undefined state downstream.
 */
function normalizeProject(p: VercelProject): VercelProject {
  return {
    ...p,
    latestDeployments: p.latestDeployments?.map(normalizeDeployment),
    targets: p.targets?.production
      ? { ...p.targets, production: normalizeDeployment(p.targets.production) }
      : p.targets,
  };
}

export async function listProjects(token: string, teamId?: string): Promise<VercelProject[]> {
  // v10 is current; v9 still answers but every project endpoint documents a 410.
  const data = await request<{ projects: VercelProject[] }>(token, '/v10/projects?limit=50', teamId);
  return (data.projects ?? []).map(normalizeProject);
}

/**
 * One project, by id or by name — the dashboard's project page in one request.
 * `targets.production` is the deployment actually serving production, which is
 * NOT `latestDeployments[0]`: the newest deployment is frequently a preview.
 */
export async function getProject(token: string, idOrName: string, teamId?: string): Promise<VercelProject> {
  return normalizeProject(
    await request<VercelProject>(token, `/v9/projects/${encodeURIComponent(idOrName)}`, teamId),
  );
}

/**
 * Domains attached to a project. `verification` is only present while a domain
 * is unverified — it carries the exact DNS record to add, which is the whole
 * reason to show this list on a phone.
 */
export async function listProjectDomains(
  token: string,
  idOrName: string,
  teamId?: string,
): Promise<VercelDomain[]> {
  const data = await request<{ domains: VercelDomain[] }>(
    token,
    `/v9/projects/${encodeURIComponent(idOrName)}/domains?limit=50`,
    teamId,
  );
  return data.domains ?? [];
}

export interface ListDeploymentsOptions {
  projectId?: string;
  /** Restrict to production or preview. */
  target?: 'production' | 'preview';
  /** Comma-joined states, e.g. 'ERROR,BUILDING'. */
  state?: string;
  branch?: string;
  limit?: number;
  /** Cursor from a previous page's `pagination.next` (epoch ms). */
  until?: number;
}

export interface DeploymentPage {
  deployments: VercelDeployment[];
  /** Cursor for the next (older) page, or null at the end of the list. */
  next: number | null;
}

/**
 * v7, not v6. The newer list endpoint adds target/state/branch filters and
 * proper cursor pagination, and returns `isRollbackCandidate` — which the v13
 * detail response does not carry, so rollback can only be offered from here.
 */
export async function listDeployments(
  token: string,
  opts: ListDeploymentsOptions = {},
  teamId?: string,
): Promise<DeploymentPage> {
  const q = new URLSearchParams({ limit: String(opts.limit ?? 20) });
  if (opts.projectId) q.set('projectId', opts.projectId);
  if (opts.target) q.set('target', opts.target);
  if (opts.state) q.set('state', opts.state);
  if (opts.branch) q.set('branch', opts.branch);
  if (opts.until) q.set('until', String(opts.until));

  const data = await request<{
    deployments: VercelDeployment[];
    pagination?: { next: number | null };
  }>(token, `/v7/deployments?${q.toString()}`, teamId);

  return {
    deployments: (data.deployments ?? []).map(normalizeDeployment),
    next: data.pagination?.next ?? null,
  };
}

export async function getDeployment(token: string, uid: string, teamId?: string): Promise<VercelDeployment> {
  // withGitRepoInfo=true is what populates `gitSource` with the real commit SHA,
  // branch and repo. Without it the only git data is the free-form `meta` map.
  const d = await request<VercelDeploymentV13>(
    token,
    `/v13/deployments/${encodeURIComponent(uid)}?withGitRepoInfo=true`,
    teamId,
  );
  return normalizeDeployment(d);
}

export async function getDeploymentEvents(token: string, uid: string, teamId?: string): Promise<VercelLogEvent[]> {
  // v3 returns a plain JSON array once the build is done. Do NOT pass follow=1
  // here — that switches to NDJSON streaming which needs a dedicated reader.
  return request<VercelLogEvent[]>(token, `/v3/deployments/${encodeURIComponent(uid)}/events`, teamId);
}

/**
 * Live build-log streaming: GET /v3/deployments/{uid}/events?follow=1 returns
 * newline-delimited JSON. Calls onEvent per parsed event; call cancel() to stop.
 *
 * Transport: prefers res.body streaming (works in workerd/modern RN), falls back
 * to XHR with onprogress incremental parsing — the RN/Hermes path where res.body
 * is null. XHR accumulates the full responseText; we parse only the new slice.
 */
export function streamDeploymentEvents(
  token: string,
  uid: string,
  teamId: string | undefined,
  onEvent: (e: VercelLogEvent) => void,
  onError: (err: Error) => void,
): { cancel: () => void } {
  const path = `/v3/deployments/${encodeURIComponent(uid)}/events?follow=1${
    teamId ? `&teamId=${encodeURIComponent(teamId)}` : ''
  }`;
  const url = `${BASE}${path}`;

  let parsedUpTo = 0;
  const parseNewLines = (text: string) => {
    const slice = text.slice(parsedUpTo);
    const lastNewline = slice.lastIndexOf('\n');
    if (lastNewline < 0) return;
    const complete = slice.slice(0, lastNewline);
    parsedUpTo += lastNewline + 1;
    for (const line of complete.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        onEvent(JSON.parse(trimmed) as VercelLogEvent);
      } catch {
        // partial/torn JSON line — skip (NDJSON tolerance)
      }
    }
  };

  const xhr = new XMLHttpRequest();
  let usedXhr = false;
  const controller = new AbortController();

  const startXhr = () => {
    usedXhr = true;
    xhr.open('GET', url);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.onprogress = () => parseNewLines(xhr.responseText);
    xhr.onload = () => parseNewLines(xhr.responseText + '\n');
    xhr.onerror = () => onError(new Error('log stream network error'));
    xhr.send();
  };

  // Try fetch streaming first; if res.body is unavailable (Hermes), fall back to XHR.
  void (async () => {
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (!res.ok) throw new VercelApiError(res.status, `stream failed: ${res.status}`);
      if (!res.body) {
        startXhr();
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            onEvent(JSON.parse(trimmed) as VercelLogEvent);
          } catch {
            // torn JSON — skip
          }
        }
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      if (!usedXhr && e instanceof TypeError) {
        // fetch itself unsupported in this runtime — XHR path
        startXhr();
        return;
      }
      onError(e as Error);
    }
  })();

  return {
    cancel: () => {
      controller.abort();
      if (usedXhr) xhr.abort();
    },
  };
}

/** Trigger a redeploy of an existing deployment. Returns the new deployment. */
export async function redeploy(token: string, uid: string, teamId?: string): Promise<{ uid: string; state: VercelDeployState }> {
  const sep = '?';
  const url = `${BASE}/v13/deployments${teamId ? `${sep}teamId=${encodeURIComponent(teamId)}` : ''}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ deploymentId: uid }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new VercelApiError(res.status, `redeploy failed: ${res.status} ${body.slice(0, 160)}`);
  }
  const d = (await res.json()) as Partial<VercelDeploymentV13>;
  const n = normalizeDeployment(d);
  return { uid: n.uid, state: n.state };
}

/**
 * User-facing error copy. Raw `String(error)` leaks status codes and response
 * bodies into the UI; this maps the cases a user can actually act on and keeps
 * everything else generic. Log the original separately when debugging.
 */
export function errorMessage(e: unknown): string {
  if (e instanceof VercelApiError) {
    if (e.status === 401 || e.status === 403) return 'Token rejected. Check it in Settings.';
    if (e.status === 404) return 'Not found on this account. Wrong team?';
    if (e.status === 408) return 'Timed out. Vercel’s billing export is large — try again on Wi-Fi.';
    // Without this a rejected date range read as a connection failure, and the
    // fix looked like a networking problem for an evening.
    if (e.status === 400) return 'Vercel rejected the request. See the detail below.';
    if (e.status === 429) {
      return e.retryAfter ? `Rate limited by Vercel. Try again in ${e.retryAfter}s.` : 'Rate limited by Vercel.';
    }
    if (e.status >= 500) return 'Vercel is having trouble. Try again shortly.';
  }
  return 'Network error. Check your connection.';
}

/**
 * Stop an in-progress build. Irreversible, and returns 400 once the deployment
 * has reached a terminal state — so only offer it while genuinely in flight.
 */
export async function cancelDeployment(token: string, uid: string, teamId?: string): Promise<void> {
  await mutate(token, 'PATCH', `/v12/deployments/${encodeURIComponent(uid)}/cancel`, teamId);
}

/**
 * Promote an already-built deployment to production. Does NOT rebuild — this is
 * the "ship the staged release" button.
 *
 * Note the distinct case the UI must not conflate: promoting a *preview* to
 * production from the dashboard triggers a full rebuild with production env
 * vars. This endpoint is the no-rebuild path.
 */
export async function promoteDeployment(
  token: string,
  projectId: string,
  uid: string,
  teamId?: string,
): Promise<void> {
  await mutate(
    token,
    'POST',
    `/v10/projects/${encodeURIComponent(projectId)}/promote/${encodeURIComponent(uid)}`,
    teamId,
  );
}

/**
 * Delete a deployment. Permanent — the build, its logs and its URLs all go, and
 * a deleted production deployment leaves the domain serving whatever is next in
 * line. Only ever call this behind an explicit confirmation.
 */
export async function deleteDeployment(token: string, uid: string, teamId?: string): Promise<void> {
  await mutate(token, 'DELETE', `/v13/deployments/${encodeURIComponent(uid)}`, teamId);
}

/**
 * Instant rollback. Vercel turns OFF auto-assignment of production domains as a
 * side effect, so a client that offers rollback without an undo strands the
 * project — `undoRollback` below is not optional.
 */
export async function rollbackDeployment(
  token: string,
  projectId: string,
  uid: string,
  teamId?: string,
): Promise<void> {
  await mutate(
    token,
    'POST',
    `/v1/projects/${encodeURIComponent(projectId)}/rollback/${encodeURIComponent(uid)}`,
    teamId,
  );
}

/** Roll forward to a chosen deployment, re-enabling production auto-assignment. */
export async function undoRollback(
  token: string,
  projectId: string,
  uid: string,
  teamId?: string,
): Promise<void> {
  await promoteDeployment(token, projectId, uid, teamId);
}

export interface VercelCheckRun {
  id: string;
  name: string;
  status: 'queued' | 'running' | 'completed';
  conclusion?: 'canceled' | 'failed' | 'neutral' | 'skipped' | 'succeeded' | 'timeout';
  /** Human-readable result — ideal as a row subtitle. */
  conclusionText?: string;
  /** What a failing check is holding up, e.g. 'deployment-promotion'. */
  blocks?: string;
  externalUrl?: string;
  startedAt?: number;
  completedAt?: number;
}

/**
 * Checks v2. The deployment object's `checksState`/`checksConclusion` is the
 * cheap rollup for a badge; this is the per-check detail. v1
 * (/v1/deployments/{id}/checks) is deprecated.
 */
export async function listCheckRuns(token: string, uid: string, teamId?: string): Promise<VercelCheckRun[]> {
  const data = await request<{ runs?: VercelCheckRun[] }>(
    token,
    `/v2/deployments/${encodeURIComponent(uid)}/check-runs`,
    teamId,
  );
  return data.runs ?? [];
}

export interface VercelRuntimeLog {
  rowId: string;
  level: string;
  message: string;
  source: string;
  timestampInMs: number;
  requestMethod?: string;
  requestPath?: string;
  responseStatusCode?: number;
}

/**
 * Runtime logs scoped to one deployment — something the web dashboard cannot do
 * (it only offers a project-wide Logs tab you must re-filter by hand).
 *
 * This endpoint is a LIVE TAIL, not a document: verified against the real API,
 * it sends no headers and no body at all until a log line exists, and holds the
 * connection open indefinitely otherwise. Awaiting `res.json()` on it never
 * resolves. So this reads whatever has arrived within `windowMs` and returns
 * that, treating "nothing arrived" as an empty result rather than an error.
 *
 * Two further constraints, surfaced in the UI rather than hidden: the endpoint
 * accepts NO filter params (level/since/limit are client-side), and retention is
 * 1h on Hobby, 1d Pro, 3d Enterprise — so empty is the expected state the
 * morning after an incident.
 */
export function getRuntimeLogs(
  token: string,
  projectId: string,
  uid: string,
  teamId?: string,
  windowMs = 6000,
): Promise<VercelRuntimeLog[]> {
  const path =
    `/v1/projects/${encodeURIComponent(projectId)}/deployments/${encodeURIComponent(uid)}/runtime-logs` +
    (teamId ? `?teamId=${encodeURIComponent(teamId)}` : '');

  return new Promise((resolve, reject) => {
    // XHR, not fetch: Hermes gives no readable `res.body`, so incremental reads
    // are only available through onprogress — the same constraint the build-log
    // streamer works around.
    const xhr = new XMLHttpRequest();
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const lines = (xhr.responseText ?? '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const out: VercelRuntimeLog[] = [];
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          // Tolerate both a bare array and NDJSON objects.
          if (Array.isArray(parsed)) out.push(...parsed);
          else out.push(parsed as VercelRuntimeLog);
        } catch {
          // torn trailing line — the tail was cut mid-write
        }
      }
      xhr.abort();
      resolve(out);
    };

    const timer = setTimeout(finish, windowMs);

    xhr.open('GET', `${BASE}${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.onload = finish;
    xhr.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new VercelApiError(0, 'runtime log stream failed'));
    };
    xhr.send();
  });
}

/**
 * One row of `GET /v1/billing/charges`, in FOCUS billing format: a single
 * service, on a single day, optionally tagged with the project that incurred
 * it. Field names are FOCUS's PascalCase, kept verbatim so they can be matched
 * against the spec.
 */
export interface VercelChargeRow {
  ChargePeriodStart: string;
  ChargePeriodEnd: string;
  ChargeCategory: string;
  ServiceName: string;
  ServiceCategory: string;
  /** What was consumed, in `ConsumedUnit` — the actual usage number. */
  ConsumedQuantity: number | null;
  ConsumedUnit: string | null;
  /** What it cost after included allowances. `EffectiveCost` is pre-discount. */
  BilledCost: number | null;
  EffectiveCost: number | null;
  BillingCurrency: string;
  Tags?: { ProjectId?: string; ProjectName?: string };
}

export interface VercelUsageLine {
  service: string;
  category: string;
  quantity: number;
  unit: string | null;
  /** Compare usage before credits with the amount charged. */
  effectiveCost: number;
  /** What is actually charged once included credit is consumed. */
  billedCost: number;
}

export interface VercelUsage {
  /** First day covered. */
  from: string;
  /** Exclusive end, as sent to the API — NOT a day the totals include. */
  to: string;
  /** Last day actually covered (`to` minus one), which is what to display. */
  through: string;
  currency: string;
  /** Gross usage cost — the figure the dashboard's Usage panel totals. */
  effectiveTotal: number;
  /** Charged after included credit. The dashboard calls this On-Demand. */
  billedTotal: number;
  /** Services with non-zero usage or cost, most expensive first. */
  lines: VercelUsageLine[];
  /** Per-project cost, from `Tags` — only rows Vercel attributes to a project. */
  projects: { id: string; name: string; effectiveCost: number; billedCost: number }[];
  /** Rows folded in. Surfaced because a truncated stream is otherwise silent. */
  rows: number;
}

/**
 * Fold FOCUS charge rows into per-service and per-project totals.
 *
 * Separate from the fetch so it can be fed rows one at a time as they arrive
 * off the wire, and tested without a network. No plan limits appear anywhere
 * in this response — Vercel publishes no endpoint that reports a quota
 * ceiling, so this can show what was used and what it cost, and must not
 * imply a percentage of anything.
 */
export function createUsageAggregator() {
  const services = new Map<string, VercelUsageLine>();
  const projects = new Map<string, { id: string; name: string; effectiveCost: number; billedCost: number }>();
  let currency = 'USD';
  let rows = 0;

  return {
    add(r: VercelChargeRow) {
      rows++;
      const qty = r.ConsumedQuantity ?? 0;
      const billed = r.BilledCost ?? 0;
      const effective = r.EffectiveCost ?? 0;
      if (r.BillingCurrency) currency = r.BillingCurrency;

      const line = services.get(r.ServiceName) ?? {
        service: r.ServiceName,
        category: r.ServiceCategory,
        quantity: 0,
        unit: null,
        effectiveCost: 0,
        billedCost: 0,
      };
      line.quantity += qty;
      line.effectiveCost += effective;
      line.billedCost += billed;
      // Unit is absent on rows with nothing consumed (subscription lines), so
      // take the first non-null rather than the last row's value.
      line.unit = line.unit ?? r.ConsumedUnit;
      services.set(r.ServiceName, line);

      const pid = r.Tags?.ProjectId;
      if (pid && (effective || billed)) {
        const p = projects.get(pid) ?? {
          id: pid,
          name: r.Tags?.ProjectName ?? pid,
          effectiveCost: 0,
          billedCost: 0,
        };
        p.effectiveCost += effective;
        p.billedCost += billed;
        projects.set(pid, p);
      }
    },

    result(from: string, to: string): VercelUsage {
      const lines = [...services.values()]
        .filter((l) => l.quantity !== 0 || l.effectiveCost !== 0 || l.billedCost !== 0)
        .sort((a, b) => b.effectiveCost - a.effectiveCost || b.quantity - a.quantity);
      return {
        from,
        to,
        through: inclusiveEnd(to),
        currency,
        effectiveTotal: lines.reduce((sum, l) => sum + l.effectiveCost, 0),
        billedTotal: lines.reduce((sum, l) => sum + l.billedCost, 0),
        lines,
        projects: [...projects.values()].sort((a, b) => b.effectiveCost - a.effectiveCost),
        rows,
      };
    },
  };
}

/** Use one billing window with an exclusive end date. Splitting the request can change prorated fees. */
const CHARGES_TIMEOUT_MS = 120_000;

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Local calendar date. `new Date('2026-07-01')` is UTC midnight — a day off. */
function parseDay(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** The last day actually covered by a half-open range, for display. */
export function inclusiveEnd(to: string): string {
  const d = parseDay(to);
  d.setDate(d.getDate() - 1);
  return isoDay(d);
}

/** The whole range, folded straight into the caller's aggregator. */
async function fetchCharges(
  token: string,
  span: { from: string; to: string },
  teamId: string | undefined,
  feed: (line: string) => void,
): Promise<void> {
  const q = new URLSearchParams({ from: span.from, to: span.to });
  if (teamId) q.set('teamId', teamId);

  // AbortController rather than trusting the platform default: without it a
  // stalled span hangs the screen with no error and no way to tell why.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHARGES_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/v1/billing/charges?${q.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new VercelApiError(res.status, `${res.status} ${res.statusText}: ${body.slice(0, 200)}`);
    }

    if (res.body) {
      // Node and workerd: read incrementally and never hold the payload.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n');
        buffer = parts.pop() ?? '';
        for (const p of parts) feed(p);
      }
      feed(buffer);
      return;
    }

    // React Native: no readable body, so the payload arrives as one string.
    // ponytail: ~22 MB held whole on device. Acceptable because the alternative
    // (chunking) returns wrong numbers; revisit only if this actually OOMs, and
    // then by asking Vercel for an aggregation parameter, not by splitting.
    for (const line of (await res.text()).split('\n')) feed(line);
  } catch (e) {
    if (controller.signal.aborted) {
      // 408, not 0: `errorMessage` maps it to timeout copy, and status 0 is
      // already taken by the runtime-log reader's transport failure.
      throw new VercelApiError(
        408,
        `billing charges for ${span.from}..${span.to} timed out after ${CHARGES_TIMEOUT_MS / 1000}s`,
      );
    }
    throw e as Error;
  } finally {
    clearTimeout(timer);
  }
}

export async function getUsage(
  token: string,
  from: string,
  to: string,
  teamId?: string,
): Promise<VercelUsage> {
  const agg = createUsageAggregator();
  const feed = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      agg.add(JSON.parse(trimmed) as VercelChargeRow);
    } catch {
      // torn line — the next chunk carries the rest
    }
  };

  await fetchCharges(token, { from, to }, teamId, feed);
  return agg.result(from, to);
}

/** Use one billing window with an exclusive end date. Splitting the request can change prorated fees. */
export function currentBillingRange(now = new Date()): { from: string; to: string } {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { from: isoDay(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDay(tomorrow) };
}

export interface VercelBillingPeriod {
  /** First day of the cycle. */
  from: string;
  /** Exclusive end for a charges query: tomorrow, or the cycle end if sooner. */
  to: string;
  /** When the cycle itself ends, for "N days remaining". */
  cycleEnd: string;
  plan?: string;
  /**
   * The plan's included credit in account currency — $20 on Pro. The one real
   * allowance the API exposes: there is still no per-resource quota anywhere,
   * so this is the only honest denominator in the whole billing surface.
   */
  includedCreditUsd?: number;
}

/** Team billing periods can cross calendar months. */
export async function getBillingPeriod(
  token: string,
  teamId?: string,
): Promise<VercelBillingPeriod | null> {
  if (!teamId) return null;
  const team = await request<{
    billing?: {
      plan?: string;
      period?: { start?: number; end?: number } | null;
      invoiceItems?: { includedAllocationUsd?: { quantity?: number } };
    };
  }>(token, `/v2/teams/${encodeURIComponent(teamId)}`);

  const period = team.billing?.period;
  if (!period?.start || !period?.end) return null;

  const start = new Date(period.start);
  const cycleEnd = new Date(period.end);
  const now = new Date();
  // Charges want an exclusive end. Tomorrow includes today's usage; past the
  // cycle end, stop there so a finished cycle does not bleed into the next.
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const to = tomorrow < cycleEnd ? tomorrow : cycleEnd;

  return {
    from: isoDay(start),
    to: isoDay(to),
    cycleEnd: isoDay(cycleEnd),
    plan: team.billing?.plan,
    includedCreditUsd: team.billing?.invoiceItems?.includedAllocationUsd?.quantity,
  };
}

/** Missing activity fields and empty arrays are valid responses. */
export interface VercelFirewallAction {
  action?: string;
  count?: number;
  ruleId?: string;
  ruleName?: string;
  host?: string;
  timestamp?: number;
  [k: string]: unknown;
}

export async function listFirewallEvents(
  token: string,
  projectId: string,
  since: number,
  until: number,
  teamId?: string,
): Promise<VercelFirewallAction[]> {
  const q = new URLSearchParams({
    projectId,
    startTimestamp: String(since),
    endTimestamp: String(until),
  });
  if (teamId) q.set('teamId', teamId);
  const data = await request<{ actions?: VercelFirewallAction[] }>(
    token,
    `/v1/security/firewall/events?${q.toString()}`,
  );
  return data.actions ?? [];
}

export interface VercelTraffic {
  visitors: number;
  pageviews: number;
}

/**
 * Web Analytics for one project. `since`/`until` are epoch **milliseconds** —
 * an ISO string is rejected as `invalid date property`.
 *
 * Returns null, not an error, when the project has no Web Analytics: that is
 * the normal state for most projects and the caller should render nothing
 * rather than a failure. Every other 4xx still throws.
 */
export async function getProjectTraffic(
  token: string,
  projectId: string,
  since: number,
  until: number,
  teamId?: string,
): Promise<VercelTraffic | null> {
  const q = new URLSearchParams({ projectId, since: String(since), until: String(until) });
  if (teamId) q.set('teamId', teamId);
  const res = await fetch(`${BASE}/v1/query/web-analytics/visits/count?${q.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await res.json().catch(() => null)) as
    | { data?: VercelTraffic; error?: { code?: string; message?: string } }
    | null;
  if (!res.ok) {
    if (body?.error?.code === 'web_analytics_not_enabled') return null;
    throw new VercelApiError(res.status, `${res.status}: ${body?.error?.message ?? res.statusText}`);
  }
  return { visitors: body?.data?.visitors ?? 0, pageviews: body?.data?.pageviews ?? 0 };
}

export interface VercelEvent {
  id: string;
  type: string;
  createdAt: number;
  /**
   * Pre-rendered sentence, e.g. "demo-user assigned 3 aliases to x.vercel.app".
   * `entities` carries offsets for the bold/link runs; rendering the plain text
   * loses styling and nothing else.
   */
  text: string;
  /** e.g. ['domain', 'project'] — first entry is the primary category. */
  categories?: string[];
  user?: { username?: string; email?: string; avatar?: string };
}

/**
 * Account or team activity: domain changes, env-var edits, promotions,
 * rollbacks, logins. The dashboard's audit view, which mobile Safari buries.
 *
 * `until` is a cursor (epoch ms of the oldest row already held), matching how
 * the deployments list pages.
 */
export async function listEvents(
  token: string,
  opts: { limit?: number; until?: number; types?: string } = {},
  teamId?: string,
): Promise<VercelEvent[]> {
  const q = new URLSearchParams({ limit: String(opts.limit ?? 25) });
  if (opts.until) q.set('until', String(opts.until));
  if (opts.types) q.set('types', opts.types);
  const data = await request<{ events?: VercelEvent[] }>(token, `/v3/events?${q.toString()}`, teamId);
  return data.events ?? [];
}

/**
 * A TLS certificate Vercel manages for a domain. `expiresAt` is the actionable
 * field: a cert that fails to renew takes the site down at expiry, and the
 * worker already pushes `domain.certificate.renew.failed` — this is the same
 * fact, visible before the failure rather than after.
 */
export interface VercelCert {
  id: string;
  /** The domains this cert covers, e.g. ["*.example.com", "example.com"]. */
  cns: string[];
  createdAt?: number;
  expiresAt?: number;
  autoRenew?: boolean;
}

export async function listCerts(token: string, teamId?: string): Promise<VercelCert[]> {
  const data = await request<{ certs?: VercelCert[] }>(token, '/v8/certs?limit=20', teamId);
  return (data.certs ?? []).sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0));
}

/**
 * An environment variable's metadata. Values are never fetched: `value` on this
 * response is the encrypted blob, and the decrypted-value endpoint is a
 * separate per-variable call that this app deliberately never makes. Names,
 * targets and type are the useful part on a phone.
 */
export interface VercelEnvVar {
  id: string;
  key: string;
  /** production | preview | development, any combination. */
  target?: string[];
  /** `sensitive` values cannot be read back at all, even in the dashboard. */
  type?: 'system' | 'secret' | 'encrypted' | 'plain' | 'sensitive';
  gitBranch?: string | null;
  updatedAt?: number;
}

export async function listProjectEnv(
  token: string,
  idOrName: string,
  teamId?: string,
): Promise<{ envs: VercelEnvVar[]; hiddenProductionEnvCount: number }> {
  const data = await request<{ envs?: VercelEnvVar[]; hiddenProductionEnvCount?: number }>(
    token,
    `/v10/projects/${encodeURIComponent(idOrName)}/env`,
    teamId,
  );
  return { envs: data.envs ?? [], hiddenProductionEnvCount: data.hiddenProductionEnvCount ?? 0 };
}

/** A connected store — Postgres, KV, Blob, or a marketplace integration. */
export interface VercelStore {
  id?: string;
  type?: string;
  name?: string;
  status?: string;
  createdAt?: number;
}

export async function listStores(token: string, teamId?: string): Promise<VercelStore[]> {
  const data = await request<{ stores?: VercelStore[] }>(token, '/v1/storage/stores', teamId);
  return data.stores ?? [];
}

/**
 * Webhooks configured on the account. Used as a self-diagnostic: this app's
 * push alerts only work if a webhook points at the Worker, and an account with
 * none is silently getting no notifications at all — which is exactly the
 * failure the app cannot detect from the inside otherwise.
 */
export interface VercelWebhook {
  id: string;
  url: string;
  events: string[];
  projectIds?: string[] | null;
  createdAt?: number;
}

/**
 * The events this app's Worker knows how to format. Creating a webhook with
 * anything else would deliver traffic the Worker verifies and then ignores.
 */
export const ALERT_EVENTS = [
  'deployment.succeeded',
  'deployment.error',
  'deployment.canceled',
  'budget.reached',
  'observability.usage-anomaly',
  'observability.error-anomaly',
  'firewall.attack',
  'domain.certificate.renew.failed',
  'domain.renewal.failed',
  'project.domain.unverified',
  'ai-gateway.balance-depleted',
] as const;

/**
 * Creates the webhook that makes push alerts work at all.
 *
 * The response carries `secret` exactly once and never again — it is the HMAC
 * key the Worker needs in `VERCEL_WEBHOOK_SECRET`, so the caller must show it
 * to the user immediately. This function deliberately does not store it: the
 * app has no business holding a credential for a service it does not run, and
 * the Keychain here belongs to the Vercel token alone.
 */
export async function createWebhook(
  token: string,
  url: string,
  teamId?: string,
  events: readonly string[] = ALERT_EVENTS,
): Promise<VercelWebhook & { secret: string }> {
  return mutate<VercelWebhook & { secret: string }>(token, 'POST', '/v1/webhooks', teamId, {
    url,
    events,
  });
}

export async function listWebhooks(token: string, teamId?: string): Promise<VercelWebhook[]> {
  const data = await request<VercelWebhook[] | { webhooks?: VercelWebhook[] }>(
    token,
    '/v1/webhooks',
    teamId,
  );
  // Documented as an array; tolerate a wrapped shape rather than crash the card.
  return Array.isArray(data) ? data : (data.webhooks ?? []);
}

export interface VercelTeam {
  id: string;
  slug: string;
  name: string;
  avatar?: string | null;
}

/**
 * Replaces the hand-pasted Team ID in Settings. `/v2/user` also returns
 * `defaultTeamId` for the initial selection.
 */
export async function listTeams(token: string): Promise<VercelTeam[]> {
  const data = await request<{ teams?: VercelTeam[] }>(token, '/v2/teams?limit=50');
  return data.teams ?? [];
}

export async function validateToken(token: string): Promise<{ username: string }> {
  const data = await request<{ user: { username: string } }>(token, '/v2/user');
  return { username: data.user.username };
}

/**
 * The host to treat as *the site* — the one a human would type.
 *
 * `aliasFinal` is frequently the generated `*.vercel.app` host, and on a
 * project with Deployment Protection every one of those answers a Vercel SSO
 * page rather than the site. Anything read from there (an icon, a title)
 * describes Vercel, not the project. A custom domain is both the honest
 * identity and the one that is actually reachable, so it wins when present.
 *
 * Shortest wins among custom domains: `example.com` over
 * `www.example.com`, and the apex over a branch alias.
 */
export function customAlias(dep?: VercelDeployment | null): string | null {
  return (
    (dep?.alias ?? [])
      // `typeof` guard, not decoration: this field is read straight off the
      // wire and a non-string entry would throw inside the sort rather than
      // degrade.
      .filter((a) => typeof a === 'string' && a && !a.endsWith('.vercel.app'))
      .sort((a, b) => a.length - b.length)[0] ?? null
  );
}

export function siteHost(dep?: VercelDeployment | null): string | null {
  if (!dep) return null;
  return customAlias(dep) ?? dep.aliasFinal ?? dep.url ?? null;
}

/**
 * The host that identifies a *project*, which is not always the host of its
 * newest deployment.
 *
 * A canceled or failed deployment never got an alias, so asking it produces the
 * generated `*.vercel.app` name — protected on most projects, which means an
 * SSO page and Vercel's own branding. Every deployment the list hands us is
 * checked for a custom domain before falling back, so one dead build at the top
 * doesn't cost the project its identity.
 */
export function projectIconHost(p: VercelProject): string | null {
  for (const dep of [p.targets?.production, ...(p.latestDeployments ?? [])]) {
    const custom = customAlias(dep);
    if (custom) return custom;
  }
  return siteHost(p.targets?.production ?? p.latestDeployments?.[0]);
}

export function relativeTime(ts: number): string {
  if (!Number.isFinite(ts)) return '—';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 30 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
