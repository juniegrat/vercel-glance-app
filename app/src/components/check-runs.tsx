import { StyleSheet, Text, View } from 'react-native';
import { usePalette } from '../lib/theme';
import { radius, space, type as typeScale } from '../lib/tokens';
import type { VercelCheckRun } from '../lib/vercel-api';

/**
 * A deployment can be READY with failed checks, so state alone never answers
 * "is this safe to promote". `blocks` is the useful part: it names what a
 * failing check is actually holding up.
 */
export function CheckRuns({ runs }: { runs: VercelCheckRun[] }) {
  const palette = usePalette();
  if (runs.length === 0) return null;

  const colorFor = (r: VercelCheckRun) => {
    if (r.status !== 'completed') return palette.building;
    switch (r.conclusion) {
      case 'succeeded':
        return palette.ready;
      case 'failed':
      case 'timeout':
        return palette.error;
      default:
        return palette.queued;
    }
  };

  const labelFor = (r: VercelCheckRun) =>
    r.status === 'completed' ? (r.conclusion ?? 'done').toUpperCase() : r.status.toUpperCase();

  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
      <Text style={[typeScale.section, styles.heading, { color: palette.inkSecondary }]}>CHECKS</Text>
      {runs.map((r, i) => (
        <View
          key={r.id}
          style={[
            styles.row,
            i < runs.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.rule },
          ]}
        >
          <View style={styles.rowBody}>
            <Text style={[typeScale.title, { color: palette.ink }]} numberOfLines={1}>
              {r.name}
            </Text>
            {/* conclusionText is the human-readable result; `blocks` explains
                why something downstream is stuck. Either is worth more than the
                raw status word alone. */}
            {(r.conclusionText || r.blocks) && (
              <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]} numberOfLines={2}>
                {r.conclusionText ?? `Blocks ${r.blocks?.replace(/-/g, ' ')}`}
              </Text>
            )}
          </View>
          <Text style={[typeScale.label, { color: colorFor(r) }]}>{labelFor(r)}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, borderWidth: 1, overflow: 'hidden' },
  heading: { paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.smPlus,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 44,
  },
  rowBody: { flex: 1, gap: space.xxs },
});
