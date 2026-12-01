// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import {
  asMap,
  requireBridge,
  type GravixAndroidAudioListener,
} from './nativeAudio';

/**
 * Karaoke / room music on Android: a local file or content URI decoded
 * natively and mixed INTO the published microphone (one stream, no second
 * track, no server bot), with the host's local monitor, mic volume, ducking,
 * loop and seek. Port of the Flutter SDK's `GravixRoomMusic` native layer
 * (`MusicMixerEngine`, channel `com.gravitycompile.gravix_rtc/music`).
 *
 * Needs a running microphone capture (publish the mic first):
 * `CAPTURE_NOT_READY` otherwise.
 */
export interface GravixAndroidMusicOptions {
  /** Music level 0..1 in the mix and the host's monitor (default 1). */
  musicVolume?: number;
  /** Voice level 0..1 in the mix (default 1). */
  micVolume?: number;
  /** Lower the music while the host talks (default false). */
  ducking?: boolean;
  /** Music gain while ducked, 0..1 (default 0.35). */
  duckLevel?: number;
  loop?: boolean;
  /** The host hears the music locally (default true). */
  monitor?: boolean;
  /**
   * While music plays a mic mute removes only the voice; the music keeps
   * reaching the room (default true). False: a mute silences both
   * (`holdOnMute` natively).
   */
  continueWhileMicMuted?: boolean;
  /**
   * 0.12.2: with `continueWhileMicMuted`, the mute closes the HARDWARE mic
   * (OS mic indicator off) while the music keeps going (default true). Used
   * by {@link GravixMicMute}; false = the 0.12.1 rollback.
   */
  continueWhileMicReleased?: boolean;
  /** Pause on a call / audio-focus loss; a transient one resumes (default true). */
  pauseOnInterruption?: boolean;
}

export const DEFAULT_ANDROID_MUSIC_OPTIONS: Required<GravixAndroidMusicOptions> =
  {
    musicVolume: 1,
    micVolume: 1,
    ducking: false,
    duckLevel: 0.35,
    loop: false,
    monitor: true,
    continueWhileMicMuted: true,
    continueWhileMicReleased: true,
    pauseOnInterruption: true,
  };

export interface GravixMusicNativeState {
  active: boolean;
  paused: boolean;
  interrupted: string | null;
  positionMs: number;
  durationMs: number;
  captureLive: boolean;
  captureSampleRate: number;
  captureChannels: number;
  installed: boolean;
  mixRoute: string;
  micReleased: boolean;
  [key: string]: unknown;
}

const clamp01 = (v: number) =>
  Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;

/** The `music.start` arguments (Flutter MusicMixerPlugin keys). */
export function musicStartArgs(
  source: string,
  o: GravixAndroidMusicOptions = {}
): Record<string, unknown> {
  const m = { ...DEFAULT_ANDROID_MUSIC_OPTIONS, ...o };
  return {
    source,
    contentUri: source.startsWith('content://'),
    loop: m.loop,
    monitor: m.monitor,
    musicVolume: clamp01(m.musicVolume),
    micVolume: clamp01(m.micVolume),
    ducking: m.ducking,
    duckLevel: clamp01(m.duckLevel),
    holdOnMute: !m.continueWhileMicMuted,
    pauseOnInterruption: m.pauseOnInterruption,
  };
}

/** One room-music session at a time (the native mixer is process-wide). */
export class GravixAndroidRoomMusic {
  private options: Required<GravixAndroidMusicOptions>;

  constructor(options: GravixAndroidMusicOptions = {}) {
    this.options = { ...DEFAULT_ANDROID_MUSIC_OPTIONS, ...options };
  }

  get currentOptions(): Readonly<Required<GravixAndroidMusicOptions>> {
    return this.options;
  }

  private call(
    method: string,
    args?: Record<string, unknown>
  ): Promise<unknown> {
    return requireBridge('roomMusic').call(`music.${method}`, args);
  }

  /** Starts [source] (file path or content:// URI), replacing a running one. Returns the duration (ms, -1 unknown). */
  async start(
    source: string,
    options: GravixAndroidMusicOptions = {}
  ): Promise<number> {
    this.options = { ...this.options, ...options };
    const r = asMap(
      await this.call('start', musicStartArgs(source, this.options))
    );
    return typeof r?.durationMs === 'number' ? r.durationMs : -1;
  }

  pause(): Promise<unknown> {
    return this.call('pause');
  }
  resume(): Promise<unknown> {
    return this.call('resume');
  }
  stop(): Promise<unknown> {
    return this.call('stop');
  }
  seek(positionMs: number): Promise<unknown> {
    return this.call('seek', {
      positionMs: Math.max(0, Math.round(positionMs)),
    });
  }
  setMusicVolume(volume: number): Promise<unknown> {
    this.options.musicVolume = clamp01(volume);
    return this.call('setMusicVolume', { volume: this.options.musicVolume });
  }
  setMicVolume(volume: number): Promise<unknown> {
    this.options.micVolume = clamp01(volume);
    return this.call('setMicVolume', { volume: this.options.micVolume });
  }
  setDucking(on: boolean, level?: number): Promise<unknown> {
    this.options.ducking = on;
    if (level !== undefined) this.options.duckLevel = clamp01(level);
    return this.call('setDucking', { on, level: this.options.duckLevel });
  }
  setLoop(on: boolean): Promise<unknown> {
    this.options.loop = on;
    return this.call('setLoop', { on });
  }
  /** continueWhileMicMuted / pauseOnInterruption at runtime. */
  configure(
    o: Pick<
      GravixAndroidMusicOptions,
      | 'continueWhileMicMuted'
      | 'pauseOnInterruption'
      | 'continueWhileMicReleased'
    >
  ): Promise<unknown> {
    this.options = { ...this.options, ...o };
    return this.call('configure', {
      holdOnMute: !this.options.continueWhileMicMuted,
      pauseOnInterruption: this.options.pauseOnInterruption,
    });
  }
  async isActive(): Promise<boolean> {
    return (await this.call('isActive')) === true;
  }
  async getState(): Promise<GravixMusicNativeState | null> {
    return asMap(await this.call('getState')) as GravixMusicNativeState | null;
  }

  onCompleted(l: () => void): () => void {
    return requireBridge('roomMusic').addListener('music.onCompleted', () =>
      l()
    );
  }
  onError(l: GravixAndroidAudioListener): () => void {
    return requireBridge('roomMusic').addListener('music.onError', l);
  }
  onInterruption(l: GravixAndroidAudioListener): () => void {
    return requireBridge('roomMusic').addListener('music.onInterruption', l);
  }
}
