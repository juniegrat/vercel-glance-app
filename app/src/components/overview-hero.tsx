import type { OverviewHeroProps } from './overview-hero.ios';

/**
 * Non-iOS fallback. The card is SwiftUI (Swift Charts in a Liquid Glass
 * container) and has no cross-platform equivalent; the Overview screen's own
 * rows carry the same states underneath, so drawing nothing loses no
 * information. Android is out of scope for this app.
 */
export function OverviewHero(_props: OverviewHeroProps) {
  return null;
}
