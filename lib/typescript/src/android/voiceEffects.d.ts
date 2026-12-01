import type { GravixVoiceEffect, GravixVoiceEffectStats } from 'gravix-rtc/noise';
/**
 * Voice effects on the published microphone (Android, native gxfx): the same
 * 35 presets + `none` as the Flutter, Android and web SDKs, in the same order.
 * Runs after noise suppression on WebRTC's capture post-processing slot; room
 * music is mixed after the effect while one is on.
 */
export interface GravixVoiceEffectResult {
    ok: boolean;
    /** ok | unknown_effect | library_missing | failed */
    reason: string;
    effect?: GravixVoiceEffect;
    active?: GravixVoiceEffect;
    /** On WebRTC's capture post-processing slot. */
    installed?: boolean;
    latencyMs?: number;
}
/**
 * Same set and order as `GRAVIX_VOICE_EFFECTS` in `gravix-rtc/noise` and
 * `GxVoiceFx.PRESETS` (the index is the engine's preset number). Kept here so
 * the React Native bundle never loads the web WASM / worklet module; a test
 * pins it to both.
 */
export declare const GRAVIX_ANDROID_VOICE_EFFECTS: readonly GravixVoiceEffect[];
export declare function isGravixVoiceEffect(v: unknown): v is GravixVoiceEffect;
export declare function setAndroidVoiceEffect(effect: GravixVoiceEffect): Promise<GravixVoiceEffectResult>;
export declare function androidVoiceEffectStats(): Promise<GravixVoiceEffectStats | null>;
/** Runs [effect] on a private chain, off the audio path (device capability check). */
export declare function benchmarkAndroidVoiceEffect(effect?: GravixVoiceEffect, rate?: number, seconds?: number): Promise<Record<string, unknown> | null>;
//# sourceMappingURL=voiceEffects.d.ts.map