import { requireOptionalNativeModule } from 'expo';

interface WidgetSyncModule {
  /**
   * Team-prefixed Keychain access group shared with the widget extension, or
   * null when `$(AppIdentifierPrefix)` was not substituted (any build that is
   * not a real signed one).
   */
  readonly accessGroup: string | null;
  saveSnapshots(payload: string): Promise<boolean>;

  /**
   * Whether Live Activities are permitted right now. The user can switch them
   * off per app in Settings, which is a normal state rather than an error, so
   * callers check this instead of catching a rejection.
   */
  liveActivitiesEnabled(): boolean;
  /** Starts, or updates if one already exists for this deployment. */
  startBuildActivity(
    deploymentId: string,
    projectName: string,
    target: string,
    state: string,
    startedAtMs: number,
    detail: string | null,
  ): Promise<boolean>;
  /** Freezes the timer at the final duration and dismisses after two minutes. */
  endBuildActivity(
    deploymentId: string,
    state: string,
    startedAtMs: number,
    detail: string | null,
  ): Promise<boolean>;
}

/**
 * Optional, not required: the module is absent on Android, on web, and in Expo
 * Go, and every caller already treats widget sync as best-effort.
 */
export const WidgetSync = requireOptionalNativeModule<WidgetSyncModule>('WidgetSync');
