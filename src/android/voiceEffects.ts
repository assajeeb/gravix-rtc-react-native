// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import type {
  GravixVoiceEffect,
  GravixVoiceEffectStats,
} from 'gravix-rtc/noise';
import { asMap, requireBridge } from './nativeAudio';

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
export const GRAVIX_ANDROID_VOICE_EFFECTS: readonly GravixVoiceEffect[] = [
  'none',
  'studio',
  'hall',
  'robot',
  'girl',
  'transformer',
  'boy',
  'child',
  'woman',
  'man',
  'foreigner',
  'ethereal',
  'magnetic',
  'fresh',
  'energetic',
  'rich',
  'muffled',
  'round',
  'falsetto',
  'full',
  'clear',
  'resonant',
  'loudClear',
  'softRoom',
  'largeRoom',
  'valley',
  'basement',
  'ktv',
  'enhancedKtv',
  'popular',
  'rock',
  'vocalConcert',
  'gramophone',
  'autotuneMajorC',
  'autotuneMinorA',
  'autotuneHarmonicMinor',
];

export function isGravixVoiceEffect(v: unknown): v is GravixVoiceEffect {
  return (
    typeof v === 'string' &&
    (GRAVIX_ANDROID_VOICE_EFFECTS as readonly string[]).includes(v)
  );
}

export async function setAndroidVoiceEffect(
  effect: GravixVoiceEffect
): Promise<GravixVoiceEffectResult> {
  if (!isGravixVoiceEffect(effect))
    return { ok: false, reason: 'unknown_effect' };
  const r =
    asMap(
      await requireBridge('voiceEffects').call('fxConfigure', { effect })
    ) ?? {};
  return {
    ok: r.ok === true,
    reason: typeof r.reason === 'string' ? r.reason : 'failed',
    effect: isGravixVoiceEffect(r.effect) ? r.effect : undefined,
    active: isGravixVoiceEffect(r.active) ? r.active : undefined,
    installed: typeof r.installed === 'boolean' ? r.installed : undefined,
    latencyMs: typeof r.latencyMs === 'number' ? r.latencyMs : undefined,
  };
}

export async function androidVoiceEffectStats(): Promise<GravixVoiceEffectStats | null> {
  const r = asMap(await requireBridge('voiceEffects').call('fxStats'));
  if (!r || !isGravixVoiceEffect(r.effect)) return null;
  return {
    effect: r.effect,
    active: isGravixVoiceEffect(r.active) ? r.active : r.effect,
    rate: Number(r.rate ?? 0),
    musicBypass: r.musicBypass === true,
    watchdog: r.watchdog === true,
    latencyMs: Number(r.latencyMs ?? 0),
    frames: Number(r.frames ?? 0),
    overBudget: Number(r.over ?? 0),
    maxBlockUs: Number(r.maxUs ?? 0),
  };
}

/** Runs [effect] on a private chain, off the audio path (device capability check). */
export async function benchmarkAndroidVoiceEffect(
  effect: GravixVoiceEffect = 'girl',
  rate = 48000,
  seconds = 5
): Promise<Record<string, unknown> | null> {
  return asMap(
    await requireBridge('voiceEffects').call('fxBenchmark', {
      effect,
      rate,
      seconds,
    })
  );
}
