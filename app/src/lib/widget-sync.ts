import { Platform } from 'react-native';
import { WidgetSync } from '../../modules/widget-sync';
import type { VercelDeployment } from './vercel-api';

/**
 * Push the latest deployments into the App Group container for the WidgetKit
 * extension, then ask WidgetKit to reload timelines. No-op off iOS / without
 * the native module (Expo Go).
 */
export async function syncWidgetSnapshots(deployments: VercelDeployment[]): Promise<void> {
  if (Platform.OS !== 'ios' || !WidgetSync) return;
  const snapshots = deployments.slice(0, 3).map((d) => ({
    // Drives the widget's deep link back into /deployment/[uid].
    uid: d.uid,
    projectName: d.name,
    state: d.state,
    target: d.target,
    url: d.url,
    commitMessage: d.meta?.githubCommitMessage?.split('\n')[0] ?? null,
    createdAt: d.createdAt,
    fetchedAt: Date.now(),
  }));
  try {
    await WidgetSync.saveSnapshots(JSON.stringify(snapshots));
  } catch {
    // widget sync is best-effort — never block the app on it
  }
}
