/**
 * Codegen spec of the `GravixRtc` TurboModule (Android: Kotlin, iOS: Obj-C++).
 *
 * Keep this file free of imports other than `react-native`: the codegen parser
 * reads it statically.
 */
import { type CodegenTypes, type TurboModule } from 'react-native';
export interface Spec extends TurboModule {
    /**
     * `{ platform, nativeVersion, features: { [feature]: boolean } }`.
     * A feature flips to true once its native implementation lands; the JS stubs
     * read this map (see `src/unsupported.ts`).
     */
    getCapabilities(): CodegenTypes.UnsafeObject;
    configureAudio(config: CodegenTypes.UnsafeObject): Promise<void>;
    startAudioSession(): Promise<void>;
    stopAudioSession(): Promise<void>;
    getAudioOutputs(): Promise<string[]>;
    selectAudioOutput(deviceId: string): Promise<void>;
    showAudioRoutePicker(): Promise<void>;
    setAppleAudioConfiguration(config: CodegenTypes.UnsafeObject): Promise<void>;
    /**
     * iOS: the AVAudioSession configuration WebRTC's audio unit applies when
     * audio starts (`RTCAudioSessionConfiguration.webRTCConfiguration`); null =
     * the setup default. No-op on Android.
     */
    setWebRTCAudioConfiguration(config: CodegenTypes.UnsafeObject | null): void;
}
declare const _default: Spec | null | undefined;
export default _default;
//# sourceMappingURL=NativeGravixRtc.d.ts.map