import { GravixJoin, type GravixJoinOptions, type GravixPageLifecycle } from 'gravix-rtc';
/**
 * The app lifecycle in the shape gravix-rtc's join guard expects
 * (`GravixPageLifecycle`): "hidden" = the app went to the background
 * (`AppState` 'background'; iOS 'inactive', e.g. Control Center, is not
 * hidden), "visible frame" = the next frame drawn while the app is active.
 *
 * In a browser GravixJoin uses `document.visibilityState`; in React Native
 * there is no document, so without this the join has no lifecycle guard.
 */
export declare function gravixAppStateLifecycle(): GravixPageLifecycle;
/** `new GravixJoin(options)` with the React Native app lifecycle as the join guard. */
export declare function createGravixJoin(options: GravixJoinOptions): GravixJoin;
//# sourceMappingURL=appStateLifecycle.d.ts.map