// Keep both query markers when parsing fingerprinted icons.
import assert from 'node:assert/strict';
import { pickIconHref, sameHost } from './site-icon.ts';
import { projectIconHost, siteHost, type VercelProject } from './vercel-api.ts';

const ORIGIN = 'https://shop.example.com';

// Relative href, resolved against the origin.
assert.equal(
  pickIconHref('<link rel="icon" href="/brand.svg" type="image/svg+xml" />', ORIGIN),
  `${ORIGIN}/brand.svg`,
);

// Query strings survive intact.
assert.equal(
  pickIconHref(
    '<link rel="icon" href="/icon.svg?icon.123_demo.svg?dpl=dpl_demo" sizes="any" type="image/svg+xml"/>',
    ORIGIN,
  ),
  `${ORIGIN}/icon.svg?icon.123_demo.svg?dpl=dpl_demo`,
);

// An Apple touch icon wins over a plain one regardless of document order.
assert.equal(
  pickIconHref(
    '<link rel="icon" href="/a.png"><link rel="apple-touch-icon" href="/b.png">',
    ORIGIN,
  ),
  `${ORIGIN}/b.png`,
);

// `.ico` loses to anything else — iOS cannot decode a real ICO — but is still
// better than drawing nothing.
assert.equal(
  pickIconHref('<link rel="apple-touch-icon" href="/a.ico"><link rel="icon" href="/b.svg">', ORIGIN),
  `${ORIGIN}/b.svg`,
);
assert.equal(pickIconHref('<link rel="shortcut icon" href="/f.ico">', ORIGIN), `${ORIGIN}/f.ico`);

// `rel` is a token list, and single quotes / absolute / protocol-relative hrefs
// all appear in the wild.
assert.equal(
  pickIconHref("<link rel='icon mask-icon' href='//cdn.example.com/i.png'>", ORIGIN),
  'https://cdn.example.com/i.png',
);
assert.equal(
  pickIconHref('<link rel="icon" href="https://cdn.example.com/i.png">', ORIGIN),
  'https://cdn.example.com/i.png',
);
assert.equal(pickIconHref('<link rel="icon" href="favicon.png">', ORIGIN), `${ORIGIN}/favicon.png`);

/*
 * An inline icon is already complete — prefixing the origin would 404 it — but
 * the raw spaces an inline SVG is full of are legal in an HTML attribute and
 * illegal in a URI, and iOS drops the whole URL rather than tolerating them.
 */
assert.equal(
  pickIconHref(`<link rel="icon" href="data:image/svg+xml,%3Csvg viewBox='0 0 32 32'%3E%3C/svg%3E">`, ORIGIN),
  `data:image/svg+xml,%3Csvg%20viewBox='0%200%2032%2032'%3E%3C/svg%3E`,
);

// Non-icon links and icon-less pages resolve to nothing, not to a wrong guess.
assert.equal(pickIconHref('<link rel="stylesheet" href="/a.css">', ORIGIN), null);
assert.equal(pickIconHref('<html><head></head></html>', ORIGIN), null);

/*
 * A protected deployment redirects to Vercel's SSO page. Following that and
 * parsing its markup is how thirteen of fourteen projects ended up wearing the
 * Vercel triangle, so an off-host landing must count as "no icon".
 */
assert.equal(sameHost('https://shop.example.com/', 'shop.example.com'), true);
assert.equal(sameHost('https://www.example.com/', 'example.com'), true);
assert.equal(sameHost('https://example.com/auth/sign-in', 'example.com'), true);
assert.equal(sameHost('https://vercel.com/sso-api?url=…', 'preview-abc.vercel.app'), false);

/* Custom domain beats the generated host, shortest custom domain wins. */
const dep = (alias: string[], aliasFinal: string | null) =>
  ({ alias, aliasFinal, url: 'preview-abc123.vercel.app' }) as Parameters<typeof siteHost>[0];
assert.equal(
  siteHost(dep(['www.example.com', 'example.com', 'shop-abc.vercel.app'], 'shop-abc.vercel.app')),
  'example.com',
);
assert.equal(siteHost(dep([], 'preview-abc123.vercel.app')), 'preview-abc123.vercel.app');
assert.equal(siteHost(dep([], null)), 'preview-abc123.vercel.app');
assert.equal(siteHost(null), null);

/*
 * A canceled deployment never got an alias, so a project whose newest
 * production build died must fall through to one that did — otherwise it is
 * identified by a generated host, which on a protected project is Vercel's own
 * login page.
 */
const canceled = dep([], null);
const live = dep(['example.com'], 'example.com');
assert.equal(
  projectIconHost({ targets: { production: canceled }, latestDeployments: [live] } as VercelProject),
  'example.com',
);
assert.equal(
  projectIconHost({ targets: { production: live } } as VercelProject),
  'example.com',
);
/* Nothing anywhere: the generated host is the last resort, not the first. */
assert.equal(
  projectIconHost({ latestDeployments: [canceled] } as VercelProject),
  'preview-abc123.vercel.app',
);
assert.equal(projectIconHost({} as VercelProject), null);

console.log('ok');
