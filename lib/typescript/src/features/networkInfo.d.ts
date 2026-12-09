/**
 * Feeds the network type and network-change events to the gravix-rtc core's
 * region measurement (`setGravixRegionOptions({ measurement })`), so Wi-Fi and
 * cellular keep separate cached answers and a switch re-measures. React Native
 * has neither `navigator.connection` nor `window` events.
 *
 * The source is NetInfo-like (`@react-native-community/netinfo`'s default
 * export fits as it is); this package depends on none. 0.8.0: without one from
 * the app, `registerGlobals` uses the `GravixRtc` native module's
 * (`createNativeNetworkSource`, src/features/autoRegion.ts). A core without
 * `setGravixRegionOptions` (gravix-rtc <= 0.11) makes it a no-op.
 */
/** The part of a NetInfo state this package reads. */
export interface GravixNetInfoState {
    /** 'wifi' | 'cellular' | 'ethernet' | 'none' | 'unknown' | ... */
    type?: string | null;
    /**
     * 0.8.0: the cache key when it differs from `type` (the native source gives
     * e.g. 'wifi+vpn': a VPN exit measures differently from the same link).
     */
    key?: string;
}
/** `@react-native-community/netinfo`-shaped; `fetch` is optional. */
export interface GravixNetInfoSource {
    fetch?(): Promise<GravixNetInfoState>;
    addEventListener(listener: (state: GravixNetInfoState) => void): (() => void) | void;
}
/** Returns true when the options were handed to the core. */
export declare function installNetworkInfo(core: unknown, source: GravixNetInfoSource | null | undefined): boolean;
//# sourceMappingURL=networkInfo.d.ts.map