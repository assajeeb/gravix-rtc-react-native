import { type GravixNoiseSuppressionMode, type GravixNoiseSuppressionOptions } from 'gravix-rtc';
/**
 * On-device noise suppression of the published mic (RNNoise "standard",
 * DFN3 "studio"; Flutter `GravixNoiseController`). The mode and option types
 * are gravix-rtc's own, so policy/report logic stays shared. Native-only:
 * until the platform implements it, every call throws `GravixUnsupportedError`.
 * WebRTC's built-in noise suppression keeps working regardless.
 */
export interface GravixNoiseSuppressionState {
    mode: GravixNoiseSuppressionMode;
    /** The engine that runs now. */
    engine: 'off' | 'rnnoise' | 'dfn3' | 'webrtc';
    /** Why the engine differs from the mode (fallback, budget, thermal, ...). */
    reason?: string;
}
export declare class GravixNoiseSuppression {
    static readonly instance: GravixNoiseSuppression;
    private last;
    private mode;
    private options;
    private facts;
    /** Studio benchmark of this process (the native side keeps no cache). */
    private bench;
    private benchRunning;
    private resolvedReason;
    private constructor();
    /**
     * Android: resolved like Flutter / web (`resolveNs`, background studio
     * benchmark for `auto`), then run natively on WebRTC's capture
     * post-processing slot. Capture the mic with WebRTC's own
     * `noiseSuppression` / `autoGainControl` off while the engine is ours.
     *
     * iOS: resolves the engine with gravix-rtc's `resolveNs` (device facts from
     * native, the studio benchmark run natively when `auto` needs it) and
     * configures the native chain. WebRTC's own software NS / AGC are NOT
     * switched off here: publish the mic with `noiseSuppression: false,
     * autoGainControl: false` while ours runs (see {@link webrtcProcessingFor}).
     */
    setMode(mode: GravixNoiseSuppressionMode, options?: Partial<GravixNoiseSuppressionOptions>): Promise<GravixNoiseSuppressionState>;
    getState(): Promise<GravixNoiseSuppressionState>;
    /**
     * The WebRTC capture processing to publish the mic with while Gravix NS
     * runs (Flutter `gravixNsProcessing`): software NS off when
     * `disableWebRtcNs`, AGC off unless `agcOrder: webrtcBeforeNs`.
     */
    webrtcProcessingFor(engine: GravixNoiseSuppressionState['engine']): {
        noiseSuppression?: boolean;
        autoGainControl?: boolean;
    };
    private stateFrom;
    private benchKey;
    private apply;
    /** auto: the studio benchmark off the audio path, then re-resolve. */
    private runBenchmark;
    /**
     * iOS native events (`engineChanged`, `benchmark`, `routeReset`,
     * `musicBypass`, `musicDetected`, `singerMode`, `download`), the Flutter
     * `onNsEvent` maps. Returns the unsubscribe function.
     */
    onNativeEvent(fn: (event: Record<string, unknown>) => void): () => void;
    private setModeAndroid;
    private getStateAndroid;
}
//# sourceMappingURL=noiseSuppression.d.ts.map