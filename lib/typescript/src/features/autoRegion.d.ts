import type { GravixNetInfoSource } from './networkInfo.js';
/** How often the native network type is read while the app is in the foreground. */
export declare const NETWORK_POLL_MS = 3000;
/**
 * A NetInfo-shaped source backed by the native module, or null when the native
 * build has no `getNetworkState` (an app on an older native build: no-op).
 *
 * No native event channel: the type is read every {@link NETWORK_POLL_MS} while
 * the app is active (one synchronous native call) and at once when the app
 * comes back to the foreground; nothing runs in the background.
 */
export declare function createNativeNetworkSource(pollMs?: number): GravixNetInfoSource | null;
/**
 * Tells gravix-rtc's receive watcher whether the app is in the foreground:
 * only `background` counts as not (iOS `inactive`, e.g. Control Center, keeps
 * the video on screen), the same rule as `gravixAppStateLifecycle`. An app's
 * own `appActive` is kept. Returns true when it was installed; false on a core
 * without the watcher (gravix-rtc <= 0.12).
 */
export declare function installReceiveWatchAppState(watch: unknown): boolean;
//# sourceMappingURL=autoRegion.d.ts.map