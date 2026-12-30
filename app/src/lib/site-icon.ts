/** Resolve the icon from the page markup, including signed query strings. */

/** Ordered best-first: an explicit Apple icon is square and designed to be a tile. */
const REL_PRIORITY = ['apple-touch-icon-precomposed', 'apple-touch-icon', 'icon', 'shortcut icon'];

const LINK_TAG = /<link\b[^>]*>/gi;
const ATTR = (name: string) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');

function attr(tag: string, name: string): string | null {
  const m = tag.match(ATTR(name));
  if (!m) return null;
  return (m[2] ?? m[3] ?? m[4] ?? '').trim() || null;
}

/**
 * Resolve against the origin by hand. RN's `URL` does not reliably implement
 * the two-argument (relative, base) form, and this only needs the four shapes
 * an href can take.
 */
function absolute(href: string, origin: string): string {
  // Inline icons are already complete — a project can include
  // its whole mark as a `data:image/svg+xml,…` href, and prefixing an origin
  // onto that turns a working icon into a 404.
  // A raw space is legal in an HTML attribute and illegal in a URI, and an
  // inline SVG is full of them (`viewBox='0 0 32 32'`). iOS drops the whole
  // URL rather than tolerating it.
  if (/^data:/i.test(href)) return href.replace(/ /g, '%20');
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith('//')) return `https:${href}`;
  if (href.startsWith('/')) return `${origin}${href}`;
  return `${origin}/${href}`;
}

/**
 * Did we end up on the host we asked for? `www.` is stripped because an
 * apex→www redirect is still the same site, and a port is stripped because it
 * never appears in a Vercel alias.
 */
export function sameHost(url: string, host: string): boolean {
  const m = url.match(/^https?:\/\/([^/?#]+)/i);
  if (!m) return false;
  const normalize = (h: string) => h.toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '');
  return normalize(m[1]) === normalize(host);
}

/**
 * Pick the icon a browser would use. Exported for the test — the parsing, not
 * the fetching, is the part that can be wrong.
 */
export function pickIconHref(html: string, origin: string): string | null {
  let best: { href: string; rank: number } | null = null;

  for (const tag of html.match(LINK_TAG) ?? []) {
    const rel = attr(tag, 'rel')?.toLowerCase();
    const href = attr(tag, 'href');
    if (!rel || !href) continue;
    // `rel` is a token list: `rel="shortcut icon"`, `rel="icon mask-icon"`.
    const rank = REL_PRIORITY.findIndex((r) =>
      r.includes(' ') ? rel === r : rel.split(/\s+/).includes(r),
    );
    if (rank === -1) continue;
    // `.ico` is almost always a real ICO, which iOS cannot decode — take it
    // only if nothing else is on offer.
    const penalty = /\.ico(\?|$)/i.test(href) ? REL_PRIORITY.length : 0;
    const score = rank + penalty;
    if (!best || score < best.rank) best = { href: absolute(href, origin), rank: score };
  }

  return best?.href ?? null;
}

/**
 * Fetch the page and resolve its icon. Returns null rather than throwing for
 * every ordinary failure — a protected deployment, a domain that no longer
 * resolves, a page with no icon at all — because the caller's answer to all of
 * them is the same: draw the initial instead.
 */
export async function resolveSiteIcon(host: string, signal?: AbortSignal): Promise<string | null> {
  const origin = `https://${host}`;
  try {
    const res = await fetch(origin, { signal, headers: { accept: 'text/html' } });
    if (!res.ok) return null;
    /*
     * A redirect off this host means we are no longer looking at the site: a
     * protected deployment lands on Vercel's SSO page, whose icon is Vercel's
     * logo. Parsing it produced a list where thirteen of fourteen projects wore
     * the same triangle. No icon is a better answer than the wrong one.
     */
    if (res.url && !sameHost(res.url, host)) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('html')) return null;
    const html = await res.text();
    return pickIconHref(html, origin);
  } catch {
    return null;
  }
}
