/**
 * Feeds the network type and network-change events to the gravix-rtc core's
 * region measurement (`setGravixRegionOptions({ measurement })`), so Wi-Fi and
 * cellular keep separate cached answers and a switch re-measures. React Native
 * has neither `navigator.connection` nor `window` events.
 *
 * The app passes a NetInfo-like source (`@react-native-community/netinfo`'s
 * default export fits as it is); this package depends on none. A core without
 * `setGravixRegionOptions` (gravix-rtc <= 0.11) makes it a no-op.
 */
/** The part of a NetInfo state this package reads. */
export interface GravixNetInfoState {
    /** 'wifi' | 'cellular' | 'ethernet' | 'none' | 'unknown' | ... */
    type?: string | null;
}
/** `@react-native-community/netinfo`-shaped; `fetch` is optional. */
export interface GravixNetInfoSource {
    fetch?(): Promise<GravixNetInfoState>;
    addEventListener(listener: (state: GravixNetInfoState) => void): (() => void) | void;
}
/** Returns true when the options were handed to the core. */
export declare function installNetworkInfo(core: unknown, source: GravixNetInfoSource | null | undefined): boolean;
//# sourceMappingURL=networkInfo.d.ts.map