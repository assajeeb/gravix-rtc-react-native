/**
 * Bridge to the Android-native audio features (`GravixNativeAudio.kt`): one
 * call with the Flutter SDK's method names and argument maps, plus native
 * events. The TurboModule binding installs itself with
 * {@link setGravixAndroidAudioBridge}; tests install a fake.
 */
export type GravixAndroidAudioEvent = 'onVoiceEffects' | 'onNoiseSuppression' | 'onMicrophoneFailure' | 'music.onCompleted' | 'music.onError' | 'music.onInterruption';
export type GravixAndroidAudioListener = (payload: Record<string, unknown> | null) => void;
export interface GravixAndroidAudioBridge {
    call(method: string, args?: Record<string, unknown>): Promise<unknown>;
    addListener(event: GravixAndroidAudioEvent, listener: GravixAndroidAudioListener): () => void;
}
/** Thrown when the native side is missing (iOS, web, no `GravixRtc.setup`). */
export declare class GravixNativeUnavailableError extends Error {
    readonly code = "NATIVE_UNAVAILABLE";
    constructor(feature: string, why: string);
}
export declare function setGravixAndroidAudioBridge(b: GravixAndroidAudioBridge | null): void;
export declare function gravixAndroidAudioBridge(): GravixAndroidAudioBridge | null;
export declare function requireBridge(feature: string): GravixAndroidAudioBridge;
/** The native capability map (`GravixNativeAudio.capabilities`). */
export interface GravixAndroidAudioCapabilities {
    /** `GravixRtc.setup` ran (our audio device module exists). */
    setup: boolean;
    /** Our module / processing are still the ones WebRTC uses (another library may replace them). */
    admInstalled: boolean;
    processingInstalled: boolean;
    /** WebRTC created its factory (and with it our capture post-processing). */
    processingCreated: boolean;
    audioScenario: 'standard' | 'chatRoom';
    voiceEffects: boolean;
    noiseSuppression: boolean;
    roomMusic: boolean;
    singerMode: boolean;
    muteReleasesMic: boolean;
    audioScenarioSupported?: boolean;
}
export declare function androidAudioCapabilities(): Promise<GravixAndroidAudioCapabilities | null>;
export declare function asMap(v: unknown): Record<string, unknown> | null;
//# sourceMappingURL=nativeAudio.d.ts.map