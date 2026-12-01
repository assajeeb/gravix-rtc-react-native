// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import type { Room } from 'gravix-rtc';
import { unsupported, unsupportedAsync } from '../unsupported';
import {
  iosAttach,
  iosCall,
  isIos,
  onIosAudioEvent,
  iosFeature,
} from '../ios/iosAudio';
import {
  DEFAULT_MUSIC_OPTIONS,
  type GravixMusicSource,
  type GravixMusicOptions,
  type GravixMusicState,
  type GravixMusicStartOptions,
} from './roomMusicTypes';

type SingerRoom = {
  singerMode?: boolean;
  setSingerMode(
    on: boolean,
    options?: {
      maxBitrate?: number;
      disableDtx?: boolean;
      echoCancellation?: boolean;
    }
  ): Promise<unknown>;
};

/** Flutter `GravixRoomMusic.staleReading` / `maxExtrapolation`. */
const STALE_READING_MS = 200;
const MAX_EXTRAPOLATION_MS = 750;

type NativeMusicState = {
  active?: boolean;
  paused?: boolean;
  positionMs?: number;
  positionAgeUs?: number;
  durationMs?: number;
};

/** iOS: a file path or `file://` URL for the native decoder. */
function iosPath(source: GravixMusicSource): string {
  if (source.kind === 'file') return source.path;
  if (source.kind === 'asset') {
    throw new Error(
      'roomMusic on iOS needs a file path: resolve the asset to a local file first'
    );
  }
  throw new Error('roomMusic: contentUri sources are Android only');
}

function clamp01(v: number | undefined, d: number): number {
  return typeof v === 'number' && Number.isFinite(v)
    ? Math.min(Math.max(v, 0), 1)
    : d;
}

/**
 * iOS: the song is mixed natively after noise suppression and the voice
 * effect (Flutter 0.12 post-effect route). A mute that releases the mic also
 * silences the song for listeners and holds its position (iOS has no
 * voice-only mute). Lyric sync (`gx.music`) is not part of the iOS native
 * port; see docs/IOS_NATIVE_HOOKS.md.
 *
 * iOS applies musicVolume, micVolume, ducking, duckLevel, loop, monitor and
 * postEffectMix. musicMaxBitrate / disableDtxWhileMusic / relaxVoiceProcessing
 * go through gravix-rtc's `room.setSingerMode(true, ...)` while the song
 * plays (needs {@link IosRoomMusic.attach}; an app-owned singer mode is left
 * alone) and are undone when it stops. Not applied on iOS:
 * pauseOnInterruption, continueWhileMicMuted, continueWhileMicReleased,
 * syncPosition.
 */
export class IosRoomMusic {
  readonly options: Readonly<Required<GravixMusicOptions>>;

  private st: GravixMusicState = { status: 'idle', positionMs: 0 };
  private sampledAt = 0;
  /** Age of the native position stamp at the last reading (ms). */
  private readingAgeMs = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private offCompleted: (() => void) | null = null;
  private room: SingerRoom | null = null;
  /** Singer mode was turned on by this controller (undo on stop). */
  private singerOurs = false;

  constructor(options: GravixMusicOptions = {}) {
    this.options = Object.freeze({ ...DEFAULT_MUSIC_OPTIONS, ...options });
  }

  get state(): GravixMusicState {
    return this.st;
  }

  /** Binds the controller to a connected room (the published mic carries the mix). */
  attach(room: Room): void {
    if (!iosFeature('roomMusic')) unsupported('roomMusic', 'attach');
    // iOS: the mix runs in the capture chain of whatever mic is published;
    // the room is for the music bitrate / DTX (singer mode).
    this.room = room as unknown as SingerRoom;
  }
  /** Decodes ahead so `start` begins without a gap. */
  async prepare(source: GravixMusicSource): Promise<void> {
    if (!iosFeature('roomMusic'))
      return unsupportedAsync('roomMusic', 'prepare');
    iosPath(source); // validates; iOS opens the file on start
  }
  async start(
    source: GravixMusicSource,
    options?: GravixMusicStartOptions
  ): Promise<void> {
    if (!iosFeature('roomMusic')) return unsupportedAsync('roomMusic', 'start');
    const o = this.options;
    if (!o.postEffectMix) {
      throw new Error('roomMusic on iOS supports only postEffectMix: true');
    }
    await iosAttach();
    this.st = {
      status: 'loading',
      source,
      positionMs: 0,
      title: options?.title,
    };
    try {
      const r = await iosCall<{ durationMs?: number }>('music.start', {
        source: iosPath(source),
        musicVolume: clamp01(options?.volume ?? o.musicVolume, 1),
        micVolume: clamp01(o.micVolume, 1),
        ducking: o.ducking,
        duckLevel: clamp01(o.duckLevel, 0.35),
        monitor: o.monitor,
        loop: options?.loop ?? o.loop,
        postMix: true,
      });
      this.st = {
        status: 'playing',
        source,
        positionMs: 0,
        durationMs:
          typeof r?.durationMs === 'number' ? r.durationMs : undefined,
        title: options?.title,
      };
      this.sampledAt = Date.now();
      this.watch();
      await this.singerOn();
    } catch (e) {
      this.st = {
        status: 'error',
        source,
        positionMs: 0,
        error: String((e as Error)?.message ?? e),
      };
      throw e;
    }
  }
  async pause(): Promise<void> {
    if (!iosFeature('roomMusic')) return unsupportedAsync('roomMusic', 'pause');
    await iosCall('music.pause');
    await this.refresh();
  }
  async resume(): Promise<void> {
    if (!iosFeature('roomMusic'))
      return unsupportedAsync('roomMusic', 'resume');
    await iosCall('music.resume');
    await this.refresh();
  }
  async stop(): Promise<void> {
    if (!iosFeature('roomMusic')) return unsupportedAsync('roomMusic', 'stop');
    await iosCall('music.stop');
    this.idle();
  }

  /** Music bitrate / DTX / processing for the song (Flutter music session). */
  private async singerOn(): Promise<void> {
    const r = this.room;
    const o = this.options;
    if (!r || typeof r.setSingerMode !== 'function' || r.singerMode) return;
    if (!o.disableDtxWhileMusic && o.musicMaxBitrate <= 0) return;
    this.singerOurs = true;
    try {
      await r.setSingerMode(true, {
        maxBitrate: o.musicMaxBitrate > 0 ? o.musicMaxBitrate : undefined,
        disableDtx: o.disableDtxWhileMusic,
        echoCancellation: true,
      });
    } catch {
      // the song plays at the voice bitrate
    }
  }

  private singerOff(): void {
    if (!this.singerOurs) return;
    this.singerOurs = false;
    this.room?.setSingerMode(false)?.catch?.(() => {});
  }
  async seek(positionMs: number): Promise<void> {
    if (!iosFeature('roomMusic')) return unsupportedAsync('roomMusic', 'seek');
    await iosCall('music.seekTo', {
      positionMs: Math.max(0, Math.round(positionMs)),
    });
    await this.refresh();
  }
  async setMusicVolume(volume: number): Promise<void> {
    if (!iosFeature('roomMusic'))
      return unsupportedAsync('roomMusic', 'setMusicVolume');
    await iosCall('music.setVolume', { volume: clamp01(volume, 1) });
  }
  async setMicVolume(volume: number): Promise<void> {
    if (!iosFeature('roomMusic'))
      return unsupportedAsync('roomMusic', 'setMicVolume');
    await iosCall('music.setMicVolume', { volume: clamp01(volume, 1) });
  }
  async setDucking(on: boolean): Promise<void> {
    if (!iosFeature('roomMusic'))
      return unsupportedAsync('roomMusic', 'setDucking');
    await iosCall('music.setDucking', {
      on,
      level: clamp01(this.options.duckLevel, 0.35),
    });
  }
  async setLoop(on: boolean): Promise<void> {
    if (!iosFeature('roomMusic'))
      return unsupportedAsync('roomMusic', 'setLoop');
    await iosCall('music.setLoop', { on });
  }
  /** The singer's song position now, extrapolated from the last native stamp. */
  positionNow(): number {
    if (!iosFeature('roomMusic'))
      return unsupported('roomMusic', 'positionNow');
    if (this.st.status !== 'playing') return this.st.positionMs;
    // Flutter rules: a native reading older than STALE_READING_MS means the
    // song is not advancing (capture stopped / muted): hold at the reading;
    // never run more than MAX_EXTRAPOLATION_MS past it.
    if (this.readingAgeMs > STALE_READING_MS) return this.st.positionMs;
    const age = Math.min(
      Math.max(Date.now() - this.sampledAt, 0),
      MAX_EXTRAPOLATION_MS
    );
    const p = this.st.positionMs + age;
    return this.st.durationMs ? Math.min(p, this.st.durationMs) : p;
  }
  /** A listener's view of a singer's position (lyric sync over `gx.music`). */
  remotePositionNow(_participantIdentity: string): number | undefined {
    return unsupported('roomMusic', 'remotePositionNow');
  }
  async dispose(): Promise<void> {
    if (isIos() && this.st.status !== 'idle') {
      try {
        await iosCall('music.stop');
      } catch {
        // already stopped
      }
    }
    this.idle();
  }

  private watch(): void {
    if (!this.offCompleted) {
      this.offCompleted = onIosAudioEvent('music.onCompleted', () =>
        this.idle()
      );
    }
    if (!this.timer) {
      this.timer = setInterval(() => {
        this.refresh().catch(() => {});
      }, 500);
    }
  }

  private idle(): void {
    this.singerOff();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.offCompleted?.();
    this.offCompleted = null;
    this.st = { status: 'idle', positionMs: 0 };
  }

  private async refresh(): Promise<void> {
    const m = await iosCall<NativeMusicState>('music.getState');
    if (!m.active) {
      if (this.st.status === 'playing' || this.st.status === 'paused')
        this.idle();
      return;
    }
    this.st = {
      ...this.st,
      status: m.paused ? 'paused' : 'playing',
      positionMs: Math.max(0, Number(m.positionMs ?? 0)),
      durationMs:
        typeof m.durationMs === 'number' && m.durationMs >= 0
          ? m.durationMs
          : this.st.durationMs,
    };
    this.readingAgeMs = Math.round(Number(m.positionAgeUs ?? 0) / 1000);
    this.sampledAt = Date.now() - this.readingAgeMs;
  }
}
