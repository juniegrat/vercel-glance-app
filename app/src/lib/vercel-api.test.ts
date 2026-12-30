// Synthetic timing data keeps domain assignment separate from container teardown.
import assert from 'node:assert/strict';
import { buildTrend, describeTrend } from './build-trend.ts';
import {
  createUsageAggregator,
  currentBillingRange,
  inclusiveEnd,
  deploymentPhases,
  getProject,
  getProjectTraffic,
  type VercelChargeRow,
  type VercelDeployment,
} from './vercel-api.ts';

const real = {
  uid: 'dpl_x',
  name: 'demo-project',
  url: 'x.vercel.app',
  state: 'READY',
  target: 'production',
  inspectorUrl: null,
  createdAt: 1700000000000,
  buildingAt: 1700000000903,
  ready: 1700000225330,
  aliasAssignedAt: 1700000226005,
  // Lands ~2min AFTER ready — teardown, and must not become a phase.
  buildContainerFinishedAt: 1700000346588,
} satisfies VercelDeployment;

assert.deepEqual(
  deploymentPhases(real).map((p) => p.label),
  ['Queued', 'Build', 'Domains'],
);
assert.equal(deploymentPhases(real)[1].ms, 224427); // 3m44s, matches the dashboard
assert.ok(deploymentPhases(real).every((p) => p.ms > 0));

// A still-building deployment has no `ready`: emit what is known, skip the rest.
assert.deepEqual(
  deploymentPhases({ ...real, ready: undefined, aliasAssignedAt: undefined }).map((p) => p.label),
  ['Queued'],
);

// Zero-length and inverted spans are dropped rather than rendered as "0s".
assert.deepEqual(deploymentPhases({ ...real, buildingAt: real.createdAt }).map((p) => p.label), [
  'Build',
  'Domains',
]);

/*
 * Project responses embed deployments in the LIST shape — `readyState`, no
 * `state` — and that applies to `targets.production` too. Normalizing only
 * `latestDeployments` left the production deployment with an undefined state,
 * which renders as a blank status dot rather than an error. Stubbed fetch, so
 * this stays offline.
 */
globalThis.fetch = (() =>
  Promise.resolve({
    ok: true,
    status: 200,
    json: () =>
      Promise.resolve({
        id: 'prj_x',
        name: 'demo-project',
        framework: 'nextjs',
        targets: { production: { id: 'dpl_a', readyState: 'READY', createdAt: 1 } },
        latestDeployments: [{ id: 'dpl_b', readyState: 'BUILDING', createdAt: 2 }],
      }),
  })) as unknown as typeof fetch;

const project = await getProject('tok', 'demo-project');
assert.equal(project.targets?.production?.state, 'READY');
assert.equal(project.targets?.production?.uid, 'dpl_a');
assert.equal(project.latestDeployments?.[0].state, 'BUILDING');

// Example billing lines use one service and project per day.
const charge = (over: Partial<VercelChargeRow>): VercelChargeRow => ({
  ChargePeriodStart: '2026-07-01T07:00:00.000Z',
  ChargePeriodEnd: '2026-07-02T07:00:00.000Z',
  ChargeCategory: 'Usage',
  ServiceName: 'Function Invocations',
  ServiceCategory: 'Compute',
  ConsumedQuantity: 1000,
  ConsumedUnit: 'Invocations',
  BilledCost: 0.1,
  EffectiveCost: 0.1,
  BillingCurrency: 'USD',
  ...over,
});

const agg = createUsageAggregator();
agg.add(charge({ Tags: { ProjectId: 'prj_a', ProjectName: 'shop' } }));
agg.add(charge({ ConsumedQuantity: 500, BilledCost: 0.05, EffectiveCost: 0.05, Tags: { ProjectId: 'prj_b', ProjectName: 'blog' } }));
// Subscription lines carry no unit and no quantity, but do carry the cost that
// needs to remain in the total.
agg.add(
  charge({
    ServiceName: 'Pro',
    ServiceCategory: 'Subscription',
    ConsumedQuantity: 1,
    ConsumedUnit: null,
    BilledCost: 19.85,
    EffectiveCost: 19.85,
  }),
);
// A service with nothing consumed and nothing billed can be omitted.
agg.add(charge({ ServiceName: 'Queue Message Sends', ConsumedQuantity: 0, BilledCost: 0, EffectiveCost: 0 }));

const usage = agg.result('2026-07-01', '2026-08-01');
assert.equal(usage.rows, 4);
assert.deepEqual(
  usage.lines.map((l) => l.service),
  ['Pro', 'Function Invocations'], // cost-ordered, all-zero line dropped
);
assert.equal(usage.lines[1].quantity, 1500); // both days folded
assert.equal(usage.lines[1].unit, 'Invocations');
assert.equal(usage.lines[0].unit, null);
assert.ok(Math.abs(usage.billedTotal - 20) < 1e-9);

/** Compare usage before credits with the amount charged. */
const both = createUsageAggregator();
both.add(charge({ ServiceName: 'Build CPU Minutes', EffectiveCost: 60.25, BilledCost: 45.75 }));
const split = both.result('2026-07-18', '2026-08-02');
assert.equal(split.lines[0].effectiveCost, 60.25);
assert.equal(split.lines[0].billedCost, 45.75);
assert.equal(split.effectiveTotal, 60.25);
assert.equal(split.billedTotal, 45.75);
// A row that is free after credit still counts as usage and must not vanish.
const freeAgg = createUsageAggregator();
freeAgg.add(charge({ ServiceName: 'ISR Reads', ConsumedQuantity: 18000, EffectiveCost: 0.01, BilledCost: 0 }));
assert.equal(freeAgg.result('2026-07-01', '2026-08-01').lines.length, 1);
assert.deepEqual(
  usage.projects.map((p) => p.name),
  ['shop', 'blog'],
);
// No plan limit exists anywhere in this payload; nothing may present a ratio.
assert.equal('limit' in (usage.lines[0] as object), false);

/** Use one billing window with an exclusive end date. Splitting the request can change prorated fees. */
assert.deepEqual(currentBillingRange(new Date(2026, 7, 1)), {
  from: '2026-08-01',
  to: '2026-08-02',
});
assert.equal(inclusiveEnd('2026-08-02'), '2026-08-01');
// Month end: `to` rolls into the next month, the displayed day does not.
assert.deepEqual(currentBillingRange(new Date(2026, 6, 31)), {
  from: '2026-07-01',
  to: '2026-08-01',
});
assert.equal(inclusiveEnd('2026-08-01'), '2026-07-31');



/** The analytics ID alone does not establish that analytics is enabled. */
globalThis.fetch = (() =>
  Promise.resolve({
    ok: false,
    status: 400,
    json: () => Promise.resolve({ error: { code: 'web_analytics_not_enabled', message: 'x' } }),
  })) as unknown as typeof fetch;
assert.equal(await getProjectTraffic('tok', 'prj_a', 1, 2), null);

globalThis.fetch = (() =>
  Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ version: 1, data: { visitors: 12, pageviews: 40 } }),
  })) as unknown as typeof fetch;
assert.deepEqual(await getProjectTraffic('tok', 'prj_a', 1, 2), { visitors: 12, pageviews: 40 });

// A real failure still throws rather than reading as "no analytics".
globalThis.fetch = (() =>
  Promise.resolve({
    ok: false,
    status: 403,
    json: () => Promise.resolve({ error: { code: 'forbidden', message: 'nope' } }),
  })) as unknown as typeof fetch;
await assert.rejects(() => getProjectTraffic('tok', 'prj_a', 1, 2), /403/);

/*
 * Build trend. The failure mode this guards against is a confident wrong claim:
 * failed builds measure how fast something broke, and including them turns a
 * project that starts erroring in 20s into a "60% faster" headline.
 */
const build = (i: number, ms: number, state: VercelDeployment['state'] = 'READY'): VercelDeployment => ({
  uid: `dpl_${i}`,
  name: 'shop',
  url: 'x.vercel.app',
  state,
  target: 'production',
  inspectorUrl: null,
  createdAt: 1_785_000_000_000 - i * 3_600_000,
  buildingAt: 1_785_000_000_000 - i * 3_600_000,
  ready: 1_785_000_000_000 - i * 3_600_000 + ms,
});

// Recent ten at 120s, prior ten at 60s → twice as slow.
const slower = buildTrend([
  ...Array.from({ length: 10 }, (_, i) => build(i, 120_000)),
  ...Array.from({ length: 10 }, (_, i) => build(i + 10, 60_000)),
]);
assert.ok(slower);
assert.equal(slower.recentMs, 120_000);
assert.equal(slower.priorMs, 60_000);
assert.ok(Math.abs(slower.changeRatio - 1) < 1e-9);
assert.match(describeTrend(slower)!, /100% slower/);

// A single outlier must not manufacture a regression — median, not mean.
const withOutlier = buildTrend([
  ...Array.from({ length: 9 }, (_, i) => build(i, 60_000)),
  build(9, 3_600_000),
  ...Array.from({ length: 10 }, (_, i) => build(i + 10, 60_000)),
]);
assert.equal(describeTrend(withOutlier), null);

// Fast failures are excluded, so they cannot read as an improvement.
const withFailures = buildTrend([
  ...Array.from({ length: 10 }, (_, i) => build(i, 20_000, 'ERROR')),
  ...Array.from({ length: 10 }, (_, i) => build(i + 10, 60_000)),
]);
assert.equal(withFailures, null, 'too few successful recent builds to claim a trend');

// Not enough history is silence, never a guess.
assert.equal(buildTrend([build(0, 60_000), build(1, 60_000)]), null);

console.log('ok');
