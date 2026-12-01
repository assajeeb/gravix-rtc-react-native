/**
 * Voice effects applied to the published microphone (Flutter
 * `GravixVoiceEffect`, 35 effects + `none`). Native-only: until the platform
 * implements it, {@link GravixVoiceEffects.set} throws `GravixUnsupportedError`.
 */
export declare const GRAVIX_VOICE_EFFECTS: readonly ["none", "studio", "hall", "robot", "girl", "transformer", "boy", "child", "woman", "man", "foreigner", "ethereal", "magnetic", "fresh", "energetic", "rich", "muffled", "round", "falsetto", "full", "clear", "resonant", "loudClear", "softRoom", "largeRoom", "valley", "basement", "ktv", "enhancedKtv", "popular", "rock", "vocalConcert", "gramophone", "autotuneMajorC", "autotuneMinorA", "autotuneHarmonicMinor"];
export type GravixVoiceEffect = (typeof GRAVIX_VOICE_EFFECTS)[number];
/** Why the active effect differs from the requested one (Flutter `GravixVoiceEffectReason`). */
export type GravixVoiceEffectReason = 'ok' | 'platformUnsupported' | 'libraryMissing' | 'watchdog' | 'failed';
export interface GravixVoiceEffectState {
    /** The requested effect. */
    effect: GravixVoiceEffect;
    /** The effect actually running in the capture chain. */
    active: GravixVoiceEffect;
    reason: GravixVoiceEffectReason;
    /** True while room music bypasses the effect. */
    musicBypass: boolean;
    /** Added capture latency, ms. */
    latencyMs: number;
}
export interface GravixVoiceEffectBenchmark {
    effect: GravixVoiceEffect;
    p50Us: number;
    p95Us: number;
    maxUs: number;
    latencyMs: number;
}
export declare function isGravixVoiceEffect(v: unknown): v is GravixVoiceEffect;
/** Singleton like Flutter's `GravixVoiceEffects.instance`. */
export declare class GravixVoiceEffects {
    static readonly instance: GravixVoiceEffects;
    private current;
    private listening;
    private constructor();
    /** The last known state. */
    get state(): GravixVoiceEffectState;
    private apply;
    private listen;
    /** Selects an effect for the published mic; resolves true when the native chain took it. */
    set(effect: GravixVoiceEffect): Promise<boolean>;
    /** Re-reads the native state. */
    refresh(): Promise<GravixVoiceEffectState>;
    /** Measures one effect's processing cost on this device (Flutter default: 5 s). */
    benchmark(effect: GravixVoiceEffect, seconds?: number): Promise<GravixVoiceEffectBenchmark>;
}
//# sourceMappingURL=voiceEffects.d.ts.map