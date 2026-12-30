/**
 * vercel-glance webhook receiver
 *
 * Vercel webhook (deployment.succeeded / deployment.error / deployment.canceled)
 *   → verifies x-vercel-signature (HMAC-SHA1, per Vercel docs)
 *   → fans out to an ntfy topic and/or Expo Push API
 *
 * Env (wrangler secret / vars):
 *   VERCEL_WEBHOOK_SECRET  (secret) — from Vercel project/team webhook settings
 *   NTFY_TOPIC             (secret) — e.g. "<private-topic>" (optional)
 *   NTFY_SERVER            (var)    — default https://ntfy.sh; a self-hosted
 *                                     server keeps project names off ntfy.sh
 *   NTFY_TOKEN             (secret) — Bearer token, for a server with auth
 *   EXPO_PUSH_TOKENS       (secret) — comma-separated ExponentPushToken[...] (optional)
 */

export interface Env {
  VERCEL_WEBHOOK_SECRET: string;
  NTFY_TOPIC?: string;
  NTFY_SERVER?: string;
  NTFY_TOKEN?: string;
  EXPO_PUSH_TOKENS?: string;
}

export interface VercelWebhookEvent {
  id: string; // webhook delivery id
  type: string; // e.g. "deployment.succeeded"
  createdAt: number;
  payload: {
    deployment?: {
      id: string;
      name: string;
      url: string;
      meta?: { githubCommitMessage?: string; githubCommitRef?: string };
      inspectorUrl?: string;
    };
    project?: { name: string };
    target?: string; // "production" | "preview" | null
    errorMessage?: string;

    // ---- Spend management (budget.reached). Shape per Vercel's docs; the
    // 50%/75% thresholds only fire for budgets created after Sept 2025. ----
    budgetAmount?: number;
    currentSpend?: number;
    thresholdPercent?: number;

    // ---- Anomaly / firewall / domain families. These payloads are not
    // documented field-by-field, so every read below is optional and the
    // formatter degrades to the event type rather than printing "undefined". ----
    name?: string;
    domain?: { name?: string } | string;
    alert?: { name?: string; description?: string };
    anomaly?: { metric?: string; value?: number; description?: string };
    description?: string;
    message?: string;
  };
}

export interface Alert {
  title: string;
  body: string;
  priority: 'high' | 'default';
  tags: string[];
}

const EMOJI: Record<string, string> = {
  'deployment.succeeded': '✅',
  'deployment.error': '🔴',
  'deployment.canceled': '⏹️',
  'deployment.created': '🏗️',
};

/** Constant-time string compare — prevents signature timing oracles */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSha1Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function formatDeployment(event: VercelWebhookEvent): Alert {
  const emoji = EMOJI[event.type] ?? 'ℹ️';
  const project = event.payload.project?.name ?? event.payload.deployment?.name ?? 'unknown';
  const target = event.payload.target ?? 'preview';
  const state = event.type.replace('deployment.', '');
  const commit = event.payload.deployment?.meta?.githubCommitMessage?.split('\n')[0];
  const err = event.payload.errorMessage;

  const title = `${emoji} ${project}: ${state} (${target})`;
  const lines = [
    event.payload.deployment?.url ? `https://${event.payload.deployment.url}` : null,
    commit ? `commit: ${commit}` : null,
    err ? `error: ${err}` : null,
    event.payload.deployment?.inspectorUrl ?? null,
  ].filter(Boolean) as string[];

  const failed = event.type === 'deployment.error';
  return {
    title,
    body: lines.join('\n') || state,
    priority: failed ? 'high' : 'default',
    tags: failed ? ['rotating_light', 'vercel'] : ['white_check_mark', 'vercel'],
  };
}

const money = (n: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);

/**
 * Spend management. This is the closest thing to a usage alert that exists:
 * Vercel publishes no endpoint for usage-against-plan-limit, but it will tell
 * you when spend crosses 50%, 75% and 100% of a configured budget.
 *
 * The 100% threshold is the one that can actually take a project down (spend
 * pause), so only that one goes out at high priority.
 */
function formatBudget(event: VercelWebhookEvent): Alert {
  const { budgetAmount, currentSpend, thresholdPercent } = event.payload;
  const pct = thresholdPercent ?? 100;
  const spend = typeof currentSpend === 'number' ? money(currentSpend) : null;
  const budget = typeof budgetAmount === 'number' ? money(budgetAmount) : null;
  return {
    title: `💸 Vercel budget at ${pct}%`,
    body:
      spend && budget
        ? `${spend} of ${budget} spent this period.`
        : 'Spend crossed a budget threshold. Open vercel.com/account/billing.',
    priority: pct >= 100 ? 'high' : 'default',
    tags: ['money_with_wings', 'vercel'],
  };
}

/** Free-text bits an anomaly/firewall/domain payload might carry, best first. */
function detail(event: VercelWebhookEvent): string | null {
  const p = event.payload;
  const domain = typeof p.domain === 'string' ? p.domain : p.domain?.name;
  return (
    p.alert?.description ??
    p.anomaly?.description ??
    p.description ??
    p.message ??
    p.alert?.name ??
    domain ??
    p.project?.name ??
    p.name ??
    null
  );
}

/**
 * Everything that is neither a deployment nor a budget: usage/error anomalies,
 * firewall attacks, expiring certificates, functions about to be removed.
 *
 * These payloads are not documented field-by-field, so the body is assembled
 * from whatever free text is present and falls back to the event type. A push
 * that says only "firewall.attack" is still worth sending; a push that says
 * "undefined" is not.
 */
function formatAlert(event: VercelWebhookEvent, emoji: string, priority: Alert['priority']): Alert {
  const label = event.type.replace(/[.-]/g, ' ');
  const bits = [detail(event), event.payload.project?.name].filter(
    (b, i, all): b is string => !!b && all.indexOf(b) === i,
  );
  return {
    title: `${emoji} ${label}`,
    body: bits.join(' · ') || label,
    priority,
    tags: [priority === 'high' ? 'rotating_light' : 'warning', 'vercel'],
  };
}

/**
 * Which non-deployment events are worth a phone buzz, and how loudly.
 *
 * Deliberately an allow-list rather than "anything that isn't a deployment":
 * the webhook enum also carries comment/thread/flag/marketplace traffic, and a
 * push per comment reaction is how a notification channel gets muted forever.
 * High priority is reserved for "something is down or about to be": budget
 * exhausted, an attack in progress, a certificate that failed to renew, an AI
 * Gateway balance at zero.
 */
const ALERTS: Record<string, { emoji: string; priority: Alert['priority'] }> = {
  'observability.usage-anomaly': { emoji: '📈', priority: 'default' },
  'observability.error-anomaly': { emoji: '📉', priority: 'high' },
  'observability.anomaly': { emoji: '📈', priority: 'default' },
  'observability.anomaly-error': { emoji: '📉', priority: 'high' },
  'botid.anomaly': { emoji: '🤖', priority: 'default' },
  'firewall.attack': { emoji: '🛡️', priority: 'high' },
  'firewall.system-rule-anomaly': { emoji: '🛡️', priority: 'default' },
  'firewall.custom-rule-anomaly': { emoji: '🛡️', priority: 'default' },
  // A certificate that fails to renew takes the site down at expiry; a domain
  // that fails to renew loses the name outright.
  'domain.certificate.renew.failed': { emoji: '🔒', priority: 'high' },
  'domain.certificate.add.failed': { emoji: '🔒', priority: 'high' },
  'domain.renewal.failed': { emoji: '🌐', priority: 'high' },
  'domain.transfer-in.failed': { emoji: '🌐', priority: 'default' },
  'project.domain.unverified': { emoji: '🌐', priority: 'high' },
  'function.removal-required': { emoji: '⚠️', priority: 'high' },
  'function.archival-required': { emoji: '⚠️', priority: 'default' },
  'ai-gateway.balance-depleted': { emoji: '🪫', priority: 'high' },
  'ai-gateway.auto-reload.limit-reached': { emoji: '🪫', priority: 'default' },
  'alerts.triggered': { emoji: '🚨', priority: 'high' },
  // Vercel's "send test event" button, so the setup can be verified end to end.
  'test-webhook': { emoji: '🧪', priority: 'default' },
};

/** null means "received, understood, deliberately not pushed". */
export function formatEvent(event: VercelWebhookEvent): Alert | null {
  if (event.type?.startsWith('deployment.')) return formatDeployment(event);
  if (event.type === 'budget.reached') return formatBudget(event);
  const spec = ALERTS[event.type];
  return spec ? formatAlert(event, spec.emoji, spec.priority) : null;
}

/**
 * What to POST for one alert, or null when no topic is configured.
 *
 * Publishes ntfy's JSON form rather than its header form: HTTP headers are
 * latin-1, and every title here carries an emoji — they used to be RFC 2047
 * base64 blobs to survive the trip. The topic moves into the body with them,
 * which is also what a self-hosted server with `auth-default-access: deny-all`
 * expects alongside the Bearer token.
 */
export function ntfyRequest(env: Env, msg: Alert): { url: string; headers: Record<string, string>; body: string } | null {
  if (!env.NTFY_TOPIC) return null;
  const base = (env.NTFY_SERVER ?? 'https://ntfy.sh').replace(/\/+$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (env.NTFY_TOKEN) headers.Authorization = `Bearer ${env.NTFY_TOKEN}`;
  return {
    url: `${base}/`,
    headers,
    body: JSON.stringify({
      topic: env.NTFY_TOPIC,
      title: msg.title,
      message: msg.body,
      priority: msg.priority === 'high' ? 5 : 3,
      tags: msg.tags,
    }),
  };
}

async function sendNtfy(env: Env, msg: Alert): Promise<Response | null> {
  const req = ntfyRequest(env, msg);
  if (!req) return null;
  return fetch(req.url, { method: 'POST', headers: req.headers, body: req.body });
}

async function sendExpoPush(env: Env, msg: { title: string; body: string }): Promise<Response | null> {
  const tokens = (env.EXPO_PUSH_TOKENS ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.startsWith('ExponentPushToken['));
  if (tokens.length === 0) return null;
  return fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      tokens.map((to) => ({ to, title: msg.title, body: msg.body, sound: 'default' })),
    ),
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      // The server is named, not just "ntfy: true": a self-hosted deploy whose
      // NTFY_SERVER never made it out of .dev.vars looks identical from here
      // otherwise, and publishes your project names to ntfy.sh instead.
      return Response.json({
        ok: true,
        targets: {
          ntfy: env.NTFY_TOPIC ? { server: env.NTFY_SERVER ?? 'https://ntfy.sh', auth: !!env.NTFY_TOKEN } : false,
          expo: !!env.EXPO_PUSH_TOKENS,
        },
      });
    }

    if (request.method !== 'POST' || url.pathname !== '/webhook') {
      return new Response('vercel-glance webhook receiver — POST /webhook', { status: 200 });
    }

    const rawBody = await request.text();
    const signature = request.headers.get('x-vercel-signature') ?? '';
    if (!env.VERCEL_WEBHOOK_SECRET) {
      return Response.json({ error: 'server misconfigured: no secret' }, { status: 500 });
    }
    const expected = await hmacSha1Hex(env.VERCEL_WEBHOOK_SECRET, rawBody);
    if (!timingSafeEqual(signature, expected)) {
      return Response.json({ error: 'invalid signature' }, { status: 401 });
    }

    let event: VercelWebhookEvent;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return Response.json({ error: 'invalid json' }, { status: 400 });
    }

    const msg = formatEvent(event);
    if (!msg) {
      return Response.json({ ok: true, ignored: event.type });
    }

    const results = await Promise.allSettled([sendNtfy(env, msg), sendExpoPush(env, msg)]);
    const delivered = results.map((r) => (r.status === 'fulfilled' && r.value ? r.value.status : 'skipped'));

    return Response.json({ ok: true, event: event.type, delivered });
  },
};
