/**
 * Self-check for the webhook formatters. Run it with:
 *   pnpm check
 *
 * Routing is the part worth pinning: the handler used to drop everything that
 * did not start with `deployment.`, so a budget or anomaly webhook arrived,
 * verified, and vanished. These assertions fail if that gate comes back.
 */
import assert from 'node:assert/strict';
import { formatEvent, ntfyRequest, type VercelWebhookEvent } from './index.ts';

const event = (type: string, payload: VercelWebhookEvent['payload'] = {}): VercelWebhookEvent => ({
  id: 'wh_1',
  type,
  createdAt: 1785524701020,
  payload,
});

// ---- Deployments: unchanged behaviour. ----
const failed = formatEvent(
  event('deployment.error', {
    deployment: { id: 'dpl_1', name: 'shop', url: 'shop-abc.vercel.app' },
    project: { name: 'shop' },
    target: 'production',
    errorMessage: 'Command "build" exited with 1',
  }),
);
assert.ok(failed);
assert.match(failed.title, /shop: error \(production\)/);
assert.equal(failed.priority, 'high');

// ---- Budget: the payload Vercel documents for spend management. ----
const budget = formatEvent(
  event('budget.reached', { budgetAmount: 500, currentSpend: 500, thresholdPercent: 100 }),
);
assert.ok(budget);
assert.equal(budget.priority, 'high');
assert.match(budget.body, /\$500\.00 of \$500\.00/);

// A 75% warning is information, not an emergency — it must not buzz as high.
const warn = formatEvent(
  event('budget.reached', { budgetAmount: 500, currentSpend: 375, thresholdPercent: 75 }),
);
assert.equal(warn?.priority, 'default');
assert.match(warn!.title, /75%/);

// Budgets created before Sept 2025 send no thresholdPercent: assume 100, and
// say something useful even with no amounts at all.
const bare = formatEvent(event('budget.reached'));
assert.equal(bare?.priority, 'high');
assert.doesNotMatch(bare!.body, /undefined|NaN/);

// ---- Anomaly / firewall: undocumented payloads must degrade, not print junk. ----
const attack = formatEvent(event('firewall.attack', { project: { name: 'landing' } }));
assert.equal(attack?.priority, 'high');
assert.match(attack!.body, /landing/);

const anomaly = formatEvent(event('observability.usage-anomaly'));
assert.ok(anomaly);
assert.doesNotMatch(anomaly.body, /undefined/);
assert.equal(anomaly.priority, 'default');

// Project name is not repeated when it is already the only detail available.
const dedup = formatEvent(event('firewall.attack', { project: { name: 'landing' }, name: 'landing' }));
assert.equal(dedup?.body, 'landing');

// ---- The allow-list is an allow-list. ----
assert.equal(formatEvent(event('comment.reaction-added')), null);
assert.equal(formatEvent(event('message.created')), null);
assert.equal(formatEvent(event('flag.updated')), null);

// ---- ntfy publishing: JSON body, so emoji titles survive and a self-hosted
// server with auth-default-access: deny-all still accepts the publish. ----
assert.equal(ntfyRequest({ VERCEL_WEBHOOK_SECRET: 's' }, failed), null); // no topic → no push

const req = ntfyRequest(
  { VERCEL_WEBHOOK_SECRET: 's', NTFY_TOPIC: 'builds', NTFY_SERVER: 'https://ntfy.example.com/', NTFY_TOKEN: 'tk_1' },
  failed,
)!;
assert.equal(req.url, 'https://ntfy.example.com/'); // trailing slash not doubled
assert.equal(req.headers.Authorization, 'Bearer tk_1');
const published = JSON.parse(req.body);
assert.equal(published.topic, 'builds');
assert.equal(published.title, failed.title); // emoji verbatim, no RFC 2047
assert.equal(published.priority, 5);

// Default server, no token: the header must be absent, not empty.
const plain = ntfyRequest({ VERCEL_WEBHOOK_SECRET: 's', NTFY_TOPIC: 'builds' }, failed)!;
assert.equal(plain.url, 'https://ntfy.sh/');
assert.equal('Authorization' in plain.headers, false);

console.log('ok');
