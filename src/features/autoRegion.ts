// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * 0.8.0 auto region: what a React Native app gets without passing anything
 * (gravix-tmp/2026-12-09-autoregion/SPEC.md: "a join with only a token gets
 * the full behaviour").
 *
 * - The network type by default. Before 0.8.0 the region measurement saw
 *   "unknown" unless the app passed NetInfo (2026-12-09 region report): no
 *   cellular join budget, and Wi-Fi, cellular and VPN shared one cached answer.
 *   Now the `GravixRtc` native module reports it (Android ConnectivityManager,
 *   iOS NWPathMonitor). An app's own `networkInfo` still wins;
 *   `registerGlobals({ networkInfo: false })` is the rollback.
 * - The app foreground for gravix-rtc's remote-video receive watcher
 *   (`GravixReceiveWatch.appActive`). React Native has no `document`, so the
 *   watcher could not tell a backgrounded app, where frames stop by design.
 */
import { AppState } from 'react-native';
import { nativeModuleOrNull } from '../native/module';
import type { GravixNetInfoSource, GravixNetInfoState } from './networkInfo';

/** How often the native network type is read while the app is in the foreground. */
export const NETWORK_POLL_MS = 3000;
/** One extra read this soon after the start (iOS path monitor warm-up). */
const EARLY_READ_MS = 300;

/** The plain types the core knows; anything else reads as 'unknown'. */
const PLAIN_TYPES = new Set([
  'wifi',
  'cellular',
  'ethernet',
  'none',
  'unknown',
]);

function readNative(get: () => unknown): GravixNetInfoState {
  try {
    const s = get() as { type?: unknown; vpn?: unknown } | null | undefined;
    const raw = typeof s?.type === 'string' ? s.type : undefined;
    if (raw === undefined) return { type: undefined };
    const type = PLAIN_TYPES.has(raw) ? raw : 'unknown';
    // VPN only in the cache key: the core budgets by `networkType === 'cellular'`,
    // and a VPN exit measures differently from the same link without it
    return {
      type,
      key: s?.vpn === true && type !== 'none' ? `${type}+vpn` : type,
    };
  } catch {
    // e.g. a SecurityException without ACCESS_NETWORK_STATE: unknown, never a throw
    return { type: undefined };
  }
}

/**
 * A NetInfo-shaped source backed by the native module, or null when the native
 * build has no `getNetworkState` (an app on an older native build: no-op).
 *
 * No native event channel: the type is read every {@link NETWORK_POLL_MS} while
 * the app is active (one synchronous native call) and at once when the app
 * comes back to the foreground; nothing runs in the background.
 */
export function createNativeNetworkSource(
  pollMs: number = NETWORK_POLL_MS
): GravixNetInfoSource | null {
  const native = nativeModuleOrNull() as {
    getNetworkState?: () => unknown;
  } | null;
  const get = native?.getNetworkState;
  if (typeof get !== 'function') return null;
  const read = () => readNative(() => get.call(native));
  return {
    fetch: async () => read(),
    addEventListener(listener) {
      let timer: ReturnType<typeof setInterval> | undefined;
      const emit = () => {
        try {
          listener(read());
        } catch {
          // a listener must not break the feed
        }
      };
      const start = () => {
        if (timer === undefined) timer = setInterval(emit, pollMs);
      };
      const stop = () => {
        if (timer !== undefined) clearInterval(timer);
        timer = undefined;
      };
      // the first event is the current state (NetInfo does the same)
      emit();
      // iOS answers "unknown" until NWPathMonitor's first update (milliseconds):
      // read again soon, so a join in the first poll period is keyed by the real
      // network and the startup does not re-measure a second time 3 s later
      const early = setTimeout(() => {
        if (AppState.currentState !== 'background') emit();
      }, EARLY_READ_MS);
      if (AppState.currentState !== 'background') start();
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'background') {
          stop();
        } else {
          emit();
          start();
        }
      });
      return () => {
        clearTimeout(early);
        stop();
        sub?.remove?.();
      };
    },
  };
}

/**
 * Tells gravix-rtc's receive watcher whether the app is in the foreground:
 * only `background` counts as not (iOS `inactive`, e.g. Control Center, keeps
 * the video on screen), the same rule as `gravixAppStateLifecycle`. An app's
 * own `appActive` is kept. Returns true when it was installed; false on a core
 * without the watcher (gravix-rtc <= 0.12).
 */
export function installReceiveWatchAppState(watch: unknown): boolean {
  const w = watch as { appActive?: unknown } | null | undefined;
  if (!w || typeof w !== 'object' || !('appActive' in w)) return false;
  if (typeof w.appActive === 'function') return false;
  w.appActive = () => AppState.currentState !== 'background';
  return true;
}
