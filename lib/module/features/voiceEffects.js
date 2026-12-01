"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { androidAudioFor } from "../android/bindings.js";
import { androidVoiceEffectStats, benchmarkAndroidVoiceEffect, setAndroidVoiceEffect } from "../android/voiceEffects.js";
import { unsupportedAsync } from "../unsupported.js";
import { iosAttach, iosCall, onIosAudioEvent, iosFeature } from "../ios/iosAudio.js";

/**
 * Voice effects applied to the published microphone (Flutter
 * `GravixVoiceEffect`, 35 effects + `none`). Native-only: until the platform
 * implements it, {@link GravixVoiceEffects.set} throws `GravixUnsupportedError`.
 */
export const GRAVIX_VOICE_EFFECTS = ['none', 'studio', 'hall', 'robot', 'girl', 'transformer', 'boy', 'child', 'woman', 'man', 'foreigner', 'ethereal', 'magnetic', 'fresh', 'energetic', 'rich', 'muffled', 'round', 'falsetto', 'full', 'clear', 'resonant', 'loudClear', 'softRoom', 'largeRoom', 'valley', 'basement', 'ktv', 'enhancedKtv', 'popular', 'rock', 'vocalConcert', 'gramophone', 'autotuneMajorC', 'autotuneMinorA', 'autotuneHarmonicMinor'];

/** Why the active effect differs from the requested one (Flutter `GravixVoiceEffectReason`). */

export function isGravixVoiceEffect(v) {
  return typeof v === 'string' && GRAVIX_VOICE_EFFECTS.includes(v);
}
const INITIAL = {
  effect: 'none',
  active: 'none',
  reason: 'ok',
  musicBypass: false,
  latencyMs: 0
};
function fxReason(m) {
  if (m.watchdog) return 'watchdog';
  if (m.ok === false) return 'failed';
  return 'ok';
}

/** Singleton like Flutter's `GravixVoiceEffects.instance`. */
export class GravixVoiceEffects {
  static instance = new GravixVoiceEffects();
  current = INITIAL;
  listening = false;
  constructor() {}

  /** The last known state. */
  get state() {
    return this.current;
  }
  apply(m) {
    const effect = isGravixVoiceEffect(m.effect) ? m.effect : this.current.effect;
    const active = isGravixVoiceEffect(m.active) ? m.active : 'none';
    this.current = {
      effect,
      active,
      reason: fxReason(m),
      musicBypass: m.musicBypass === true,
      latencyMs: typeof m.latencyMs === 'number' ? m.latencyMs : 0
    };
    return this.current;
  }
  listen() {
    if (this.listening) return;
    this.listening = true;
    // iOS: watchdog / music bypass changes pushed by the capture chain
    onIosAudioEvent('onVoiceEffects', m => this.apply(m));
  }

  /** Selects an effect for the published mic; resolves true when the native chain took it. */
  async set(effect) {
    if (androidAudioFor('voiceEffects')) {
      // Android: gxfx on WebRTC's capture post-processing slot
      const r = await setAndroidVoiceEffect(effect);
      this.current = {
        ...this.current,
        effect,
        active: r.active ?? (r.ok ? effect : 'none'),
        reason: effectReason(r.reason),
        latencyMs: r.latencyMs ?? this.current.latencyMs
      };
      return r.ok;
    }
    if (!iosFeature('voiceEffects')) return unsupportedAsync('voiceEffects', 'set');
    if (!isGravixVoiceEffect(effect)) throw new Error(`unknown voice effect: ${String(effect)}`);
    await iosAttach();
    this.listen();
    const m = await iosCall('fxConfigure', {
      effect
    });
    this.apply({
      ...m,
      effect
    });
    return m.ok === true;
  }

  /** Re-reads the native state. */
  async refresh() {
    if (androidAudioFor('voiceEffects')) {
      const s = await androidVoiceEffectStats();
      if (s) {
        this.current = {
          effect: s.effect,
          active: s.active,
          reason: s.watchdog ? 'watchdog' : s.active === s.effect ? 'ok' : this.current.reason,
          musicBypass: s.musicBypass,
          latencyMs: s.latencyMs
        };
      }
      return this.current;
    }
    if (!iosFeature('voiceEffects')) return unsupportedAsync('voiceEffects', 'refresh');
    return this.apply(await iosCall('fxStats'));
  }

  /** Measures one effect's processing cost on this device (Flutter default: 5 s). */
  async benchmark(effect, seconds = 5) {
    let m;
    if (androidAudioFor('voiceEffects')) {
      m = (await benchmarkAndroidVoiceEffect(effect, 48000, seconds)) ?? {};
    } else if (iosFeature('voiceEffects')) {
      m = await iosCall('fxBenchmark', {
        effect,
        seconds: Math.max(1, Math.round(seconds)),
        rate: 48000
      });
    } else {
      return unsupportedAsync('voiceEffects', 'benchmark');
    }
    if (m.ok !== true) throw new Error(`voice effect benchmark failed: ${String(m.reason ?? 'failed')}`);
    return {
      effect,
      p50Us: Number(m.p50Us ?? 0),
      p95Us: Number(m.p95Us ?? 0),
      maxUs: Number(m.maxUs ?? 0),
      latencyMs: Number(m.latencyMs ?? 0)
    };
  }
}

/** Android native reason (ok | unknown_effect | library_missing | failed) -> the public one. */
function effectReason(r) {
  switch (r) {
    case 'ok':
      return 'ok';
    case 'library_missing':
      return 'libraryMissing';
    default:
      return 'failed';
  }
}
//# sourceMappingURL=voiceEffects.js.map