import { useEffect, useRef } from 'react';
import type { VercelDeployment } from './vercel-api';
import { WidgetSync } from '../../modules/widget-sync';

const IN_FLIGHT = ['BUILDING', 'QUEUED', 'INITIALIZING', 'UPLOADING'];

/**
 * Mirrors a running build into a Live Activity — Lock Screen banner and
 * Dynamic Island — for as long as the deployment screen is watching it.
 *
 * Deliberately driven by the screen's existing 5s poll rather than by a timer
 * of its own: the poll is already the source of truth for state, and a second
 * clock would drift from it. The elapsed time on the banner ticks in the system
 * process (`Text(timerInterval:)`), so no update is spent moving a number —
 * only real state transitions cost one, and ActivityKit budgets those.
 *
 * Without the `aps-environment` entitlement there is no push channel, so an
 * activity started here stops updating once the app is suspended: it will show
 * the last known state and its own running timer until the build is seen to
 * finish. That is a degraded but honest mode, and the reason the activity is
 * ended with the real outcome as soon as the app observes it.
 */
export function useBuildActivity(deployment: VercelDeployment | undefined, enabled: boolean) {
  // Whether an activity is believed to exist for this deployment. ActivityKit
  // owns the real lifetime; this only prevents redundant start calls.
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (!deployment || !WidgetSync?.liveActivitiesEnabled?.()) return;

    const inFlight = IN_FLIGHT.includes(deployment.state);
    const startedAt = deployment.buildingAt ?? deployment.createdAt;
    const detail = deployment.meta?.githubCommitRef ?? deployment.meta?.githubCommitMessage ?? null;

    if (enabled && inFlight && started.current !== deployment.uid) {
      started.current = deployment.uid;
      void WidgetSync.startBuildActivity(
        deployment.uid,
        deployment.name,
        deployment.target === 'production' ? 'production' : 'preview',
        deployment.state,
        startedAt,
        detail ? detail.split('\n')[0].slice(0, 60) : null,
      ).catch(() => {
        // A refused activity is not worth an alert: the screen itself is
        // already showing the same state the banner would have.
        started.current = null;
      });
      return;
    }

    // Settled while we were tracking it: freeze the timer at the real duration
    // and let the banner linger, so the outcome is readable.
    if (!inFlight && started.current === deployment.uid) {
      started.current = null;
      void WidgetSync.endBuildActivity(
        deployment.uid,
        deployment.state,
        startedAt,
        detail ? detail.split('\n')[0].slice(0, 60) : null,
      ).catch(() => {});
    }
  }, [deployment, enabled]);
}
