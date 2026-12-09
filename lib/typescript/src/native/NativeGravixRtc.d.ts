/**
 * Codegen spec of the `GravixRtc` TurboModule (Android: Kotlin, iOS: Obj-C++).
 *
 * Keep this file free of imports other than `react-native`: the codegen parser
 * reads it statically.
 */
import { type TurboModule } from 'react-native';
export interface Spec extends TurboModule {
    /**
     * `{ platform, nativeVersion, features: { [feature]: boolean } }`.
     * A feature flips to true once its native implementation lands; the JS stubs
     * read this map (see `src/unsupported.ts`).
     */
    getCapabilities(): Object;
    configureAudio(config: Object): Promise<void>;
    startAudioSession(): Promise<void>;
    stopAudioSession(): Promise<void>;
    getAudioOutputs(): Promise<string[]>;
    selectAudioOutput(deviceId: string): Promise<void>;
    showAudioRoutePicker(): Promise<void>;
    setAppleAudioConfiguration(config: Object): Promise<void>;
    /**
     * iOS: the AVAudioSession configuration WebRTC's audio unit applies when
     * audio starts (`RTCAudioSessionConfiguration.webRTCConfiguration`); null =
     * the setup default. No-op on Android.
     */
    setWebRTCAudioConfiguration(config: Object | null): void;
    /**
     * Small persistent string store for the core's region cache
     * (SharedPreferences / NSUserDefaults). `regionStoreGet` resolves null for
     * a key never written.
     */
    regionStoreGet(key: string): Promise<string | null>;
    regionStoreSet(key: string, value: string): Promise<void>;
    /**
     * The SDK log level for this package's native lines (0.6.3): `off` |
     * `error` | `warn` | `info` | `debug`. Native starts at `off`; JS sets it
     * from `gravixSetLogLevel` (release default `off`, debug `info`).
     */
    setNativeLogLevel(level: string): void;
    /**
     * Raw device facts for the per-device video tier (0.7.0):
     * `{ platform, totalRamMb, isLowRamDevice, cpuCores, socManufacturer,
     * socModel, hardware, sdkInt, hwAvcMax720p30, thermalStatus }`. The tier
     * rules are in JS (`src/features/videoQuality.ts`).
     */
    getDeviceInfo(): Promise<Object>;
    /**
     * 0.8.0: `{ type, vpn }` of the active network for the region measurement
     * (`src/features/autoRegion.ts`): type `wifi` | `cellular` | `ethernet` |
     * `none` | `unknown`; `vpn` true when a VPN carries the traffic.
     * Synchronous: read every few seconds while the app is active.
     */
    getNetworkState(): Object;
}
declare const _default: Spec | null | undefined;
export default _default;
//# sourceMappingURL=NativeGravixRtc.d.ts.map