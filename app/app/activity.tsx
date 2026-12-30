import { useInfiniteQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SkeletonRows } from '../src/components/skeleton-rows';
import { useCredentials } from '../src/lib/credentials';
import { usePalette } from '../src/lib/theme';
import { radius, space, type as typeScale } from '../src/lib/tokens';
import { errorMessage, listEvents, relativeTime, type VercelEvent } from '../src/lib/vercel-api';

const PAGE = 25;

/**
 * Account activity — the audit trail behind everything the other screens show:
 * who promoted, who changed an env var, which domain stopped verifying, when a
 * token was created.
 *
 * The API hands back a rendered sentence per event (`text`) plus entity offsets
 * for the bold/link runs. The plain sentence is rendered here; re-implementing
 * the offset markup buys styling and no information, so it is skipped.
 */
function EventRow({ event, last }: { event: VercelEvent; last: boolean }) {
  const palette = usePalette();
  return (
    <View
      style={[
        styles.row,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.rule },
      ]}
      accessible
      accessibilityLabel={`${event.text}, ${relativeTime(event.createdAt)}`}
    >
      <Text style={[typeScale.body, { color: palette.ink }]}>{event.text}</Text>
      <View style={styles.metaRow}>
        <Text style={[typeScale.monoMeta, { color: palette.inkSecondary }]} numberOfLines={1}>
          {event.type}
        </Text>
        <View style={styles.spacer} />
        <Text style={[typeScale.metaQuiet, { color: palette.inkSecondary }]}>
          {relativeTime(event.createdAt)}
        </Text>
      </View>
    </View>
  );
}

export default function ActivityScreen() {
  const palette = usePalette();
  const { token, teamId } = useCredentials();

  const events = useInfiniteQuery({
    queryKey: ['events', teamId],
    queryFn: ({ pageParam }) =>
      listEvents(token!, { limit: PAGE, until: pageParam }, teamId ?? undefined),
    enabled: !!token,
    initialPageParam: undefined as number | undefined,
    // `until` is a timestamp cursor, so the next page starts at the oldest row
    // already held. A short page means the feed is exhausted.
    getNextPageParam: (lastPage) =>
      lastPage.length < PAGE ? undefined : lastPage[lastPage.length - 1]?.createdAt,
  });

  const rows = events.data?.pages.flat() ?? [];

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Activity',
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: palette.bg },
          headerTitleStyle: { color: palette.ink },
          headerTintColor: palette.accent,
          headerShadowVisible: false,
        }}
      />
      <FlatList
        data={rows}
        keyExtractor={(e) => e.id}
        contentContainerStyle={styles.content}
        renderItem={({ item, index }) => (
          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
            <EventRow event={item} last={index === rows.length - 1} />
          </View>
        )}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (events.hasNextPage && !events.isFetchingNextPage) void events.fetchNextPage();
        }}
        refreshControl={
          <RefreshControl
            refreshing={events.isRefetching}
            onRefresh={() => void events.refetch()}
            tintColor={palette.inkSecondary}
          />
        }
        ListEmptyComponent={
          events.isLoading ? (
            <SkeletonRows count={6} />
          ) : (
            <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.rule }]}>
              <Text style={[typeScale.body, { color: palette.inkSecondary }]}>
                {events.error ? errorMessage(events.error) : 'No activity recorded yet.'}
              </Text>
            </View>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.md, gap: space.sm },
  card: { borderRadius: radius.xl, borderWidth: 1, paddingHorizontal: space.md },
  row: { paddingVertical: space.md, gap: space.xs },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  spacer: { flex: 1 },
});
