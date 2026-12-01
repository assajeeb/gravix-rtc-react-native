// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { androidAudioFor } from '../android/bindings';
import {
  androidVoiceEffectStats,
  benchmarkAndroidVoiceEffect,
  setAndroidVoiceEffect,
} from '../android/voiceEffects';
import { unsupportedAsync } from '../unsupported';
import {
  iosAttach,
  iosCall,
  onIosAudioEvent,
  iosFeature,
} from '../ios/iosAudio';

/**
 * Voice effects applied to the published microphone (Flutter
 * `GravixVoiceEffect`, 35 effects + `none`). Native-only: until the platform
 * implements it, {@link GravixVoiceEffects.set} throws `GravixUnsupportedError`.
 */
export const GRAVIX_VOICE_EFFECTS = [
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
] as const;

export type GravixVoiceEffect = (typeof GRAVIX_VOICE_EFFECTS)[number];

/** Why the active effect differs from the requested one (Flutter `GravixVoiceEffectReason`). */
export type GravixVoiceEffectReason =
  'ok' | 'platformUnsupported' | 'libraryMissing' | 'watchdog' | 'failed';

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

export function isGravixVoiceEffect(v: unknown): v is GravixVoiceEffect {
  return (
    typeof v === 'string' &&
    (GRAVIX_VOICE_EFFECTS as readonly string[]).includes(v)
  );
}

const INITIAL: GravixVoiceEffectState = {
  effect: 'none',
  active: 'none',
  reason: 'ok',
  musicBypass: false,
  latencyMs: 0,
};

type NativeFxState = {
  ok?: boolean;
  reason?: string;
  effect?: string;
  active?: string;
  musicBypass?: boolean;
  watchdog?: boolean;
  latencyMs?: number;
};

function fxReason(m: NativeFxState): GravixVoiceEffectReason {
  if (m.watchdog) return 'watchdog';
  if (m.ok === false) return 'failed';
  return 'ok';
}

/** Singleton like Flutter's `GravixVoiceEffects.instance`. */
export class GravixVoiceEffects {
  static readonly instance = new GravixVoiceEffects();

  private current: GravixVoiceEffectState = INITIAL;
  private listening = false;

  private constructor() {}

  /** The last known state. */
  get state(): GravixVoiceEffectState {
    return this.current;
  }

  private apply(m: NativeFxState): GravixVoiceEffectState {
    const effect = isGravixVoiceEffect(m.effect)
      ? m.effect
      : this.current.effect;
    const active = isGravixVoiceEffect(m.active) ? m.active : 'none';
    this.current = {
      effect,
      active,
      reason: fxReason(m),
      musicBypass: m.musicBypass === true,
      latencyMs: typeof m.latencyMs === 'number' ? m.latencyMs : 0,
    };
    return this.current;
  }

  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    // iOS: watchdog / music bypass changes pushed by the capture chain
    onIosAudioEvent('onVoiceEffects', (m) => this.apply(m as NativeFxState));
  }

  /** Selects an effect for the published mic; resolves true when the native chain took it. */
  async set(effect: GravixVoiceEffect): Promise<boolean> {
    if (androidAudioFor('voiceEffects')) {
      // Android: gxfx on WebRTC's capture post-processing slot
      const r = await setAndroidVoiceEffect(effect);
      this.current = {
        ...this.current,
        effect,
        active: r.active ?? (r.ok ? effect : 'none'),
        reason: effectReason(r.reason),
        latencyMs: r.latencyMs ?? this.current.latencyMs,
      };
      return r.ok;
    }
    if (!iosFeature('voiceEffects'))
      return unsupportedAsync('voiceEffects', 'set');
    if (!isGravixVoiceEffect(effect))
      throw new Error(`unknown voice effect: ${String(effect)}`);
    await iosAttach();
    this.listen();
    const m = await iosCall<NativeFxState>('fxConfigure', { effect });
    this.apply({ ...m, effect });
    return m.ok === true;
  }

  /** Re-reads the native state. */
  async refresh(): Promise<GravixVoiceEffectState> {
    if (androidAudioFor('voiceEffects')) {
      const s = await androidVoiceEffectStats();
      if (s) {
        this.current = {
          effect: s.effect,
          active: s.active,
          reason: s.watchdog
            ? 'watchdog'
            : s.active === s.effect
              ? 'ok'
              : this.current.reason,
          musicBypass: s.musicBypass,
          latencyMs: s.latencyMs,
        };
      }
      return this.current;
    }
    if (!iosFeature('voiceEffects'))
      return unsupportedAsync('voiceEffects', 'refresh');
    return this.apply(await iosCall<NativeFxState>('fxStats'));
  }

  /** Measures one effect's processing cost on this device (Flutter default: 5 s). */
  async benchmark(
    effect: GravixVoiceEffect,
    seconds = 5
  ): Promise<GravixVoiceEffectBenchmark> {
    let m: Record<string, unknown>;
    if (androidAudioFor('voiceEffects')) {
      m = ((await benchmarkAndroidVoiceEffect(effect, 48000, seconds)) ??
        {}) as Record<string, unknown>;
    } else if (iosFeature('voiceEffects')) {
      m = await iosCall<Record<string, unknown>>('fxBenchmark', {
        effect,
        seconds: Math.max(1, Math.round(seconds)),
        rate: 48000,
      });
    } else {
      return unsupportedAsync('voiceEffects', 'benchmark');
    }
    if (m.ok !== true)
      throw new Error(
        `voice effect benchmark failed: ${String(m.reason ?? 'failed')}`
      );
    return {
      effect,
      p50Us: Number(m.p50Us ?? 0),
      p95Us: Number(m.p95Us ?? 0),
      maxUs: Number(m.maxUs ?? 0),
      latencyMs: Number(m.latencyMs ?? 0),
    };
  }
}

/** Android native reason (ok | unknown_effect | library_missing | failed) -> the public one. */
function effectReason(r: string): GravixVoiceEffectReason {
  switch (r) {
    case 'ok':
      return 'ok';
    case 'library_missing':
      return 'libraryMissing';
    default:
      return 'failed';
  }
}
