import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { resolveSiteIcon } from '../lib/site-icon';
import { usePalette } from '../lib/theme';
import { motion, radius } from '../lib/tokens';

/** A site's icon changes about never; the cache is also persisted to disk. */
const STALE_MS = 24 * 60 * 60 * 1000;

/**
 * Bump when the resolution rules change. The cache is persisted and held for a
 * day, so a fix to *how* an icon is found does not otherwise reach anyone who
 * already has a wrong answer stored — which is how a batch of Vercel SSO icons
 * survived the change that was supposed to reject them.
 */
const RESOLVER_VERSION = 2;

/** Resolve the icon from the page markup, including signed query strings. */
export function ProjectIcon({
  name,
  host,
  size = 20,
}: {
  name: string;
  host?: string | null;
  size?: number;
}) {
  const palette = usePalette();
  const [failed, setFailed] = useState(false);

  const icon = useQuery({
    queryKey: ['site-icon', RESOLVER_VERSION, host],
    queryFn: ({ signal }) => resolveSiteIcon(host!, signal),
    enabled: !!host,
    staleTime: STALE_MS,
    gcTime: 7 * STALE_MS,
    // An unreachable or protected site is an answer, not a transient failure.
    retry: false,
  });

  const box = { width: size, height: size, borderRadius: radius.sm, backgroundColor: palette.inset };

  if (icon.data && !failed) {
    return (
      <Image
        source={icon.data}
        style={box}
        // Favicons carry their own padding and are rarely square to the pixel;
        // cropping one to fill would clip the mark it exists to show.
        contentFit="contain"
        transition={motion.fastMs}
        cachePolicy="memory-disk"
        onError={() => setFailed(true)}
        accessible={false}
        importantForAccessibility="no"
      />
    );
  }

  return (
    <View style={[box, styles.fallback]} accessible={false} importantForAccessibility="no">
      <Text style={{ fontSize: Math.round(size * 0.5), fontWeight: '700', color: palette.inkSecondary }}>
        {name.slice(0, 1).toUpperCase()}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center' },
});
