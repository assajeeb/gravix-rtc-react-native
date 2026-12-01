import { type GravixNoiseSuppressionMode, type GravixNoiseSuppressionOptions, type GravixNsDeviceFacts, type GravixNsEngine } from 'gravix-rtc';
/**
 * On-device noise suppression on Android (native gx_ns: RNNoise `standard`,
 * DeepFilterNet3 `studio` on arm64), the levels of the Flutter SDK:
 * `off` | `standard` | `studio` | `auto`. The engine is resolved in JS with
 * the shared resolver of the `gravix-rtc` core (same policy fixture as
 * Flutter / web), then configured natively (Flutter `nsConfigure`).
 *
 * WebRTC's own NS / AGC should be off on the microphone while ours runs: the
 * caller captures the mic with `noiseSuppression: false, autoGainControl:
 * false` (echo cancellation on) when {@link GravixAndroidNsState.engine} is
 * ours, exactly as the web SDK does (`disableWebRtcNs`).
 */
export interface GravixAndroidNsState {
    mode: GravixNoiseSuppressionMode;
    /** The engine actually running (`off` = none of ours). */
    engine: GravixNsEngine;
    reason: string;
    /** On WebRTC's capture post-processing slot. */
    installed: boolean;
    route?: string;
    rate?: number;
}
/** Static device facts from the native side (model, soc, abi, RAM, ...). */
export declare function androidNsDeviceFacts(): Promise<GravixNsDeviceFacts & {
    studioAvailable?: boolean;
}>;
/** The `nsConfigure` arguments for [o] resolved to [engine] (Flutter GravixNoiseController). */
export declare function androidNsConfigureArgs(o: GravixNoiseSuppressionOptions, engine: GravixNsEngine, reason: string): Record<string, unknown>;
/**
 * Resolves and applies the noise suppression level. `auto` without a cached
 * benchmark runs RNNoise first and benchmarks studio in the background; once
 * the benchmark is in, call this again (or pass `rerunAfterBenchmark`).
 */
export declare function configureAndroidNoiseSuppression(options?: Partial<GravixNoiseSuppressionOptions> & {
    autoMusic?: boolean;
}, opts?: {
    rerunAfterBenchmark?: boolean;
}): Promise<GravixAndroidNsState>;
/** SDK version in the benchmark key: a new native build re-benchmarks. */
export declare const GRAVIX_RN_NS_SDK_VERSION = "rn-android-0.1.0";
/** Same key shape as Flutter / web (`nsBenchmarkKey`); null without a studio model. */
export declare function androidNsBenchmarkKey(facts: Record<string, unknown>): string | null;
/** The native state map (`nsStats`): engine, rate, route, stats. */
export declare function androidNoiseSuppressionStats(): Promise<Record<string, unknown> | null>;
/** Test seam. */
export declare function __resetAndroidNsForTests(): void;
//# sourceMappingURL=noiseSuppression.d.ts.map