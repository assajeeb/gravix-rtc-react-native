// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Room music / karaoke: a local audio file mixed into the published
 * microphone (Flutter `GravixRoomMusic`). Native-only: until the platform
 * implements it, every call throws `GravixUnsupportedError`.
 */

/** Where the song comes from (Flutter `GravixMusicSource`). */
export type GravixMusicSource =
  | { kind: 'file'; path: string }
  | { kind: 'contentUri'; uri: string }
  | { kind: 'asset'; key: string };

export const GravixMusicSource = {
  file: (path: string): GravixMusicSource => ({ kind: 'file', path }),
  /** Android `content://` uri (e.g. from a document picker). */
  contentUri: (uri: string): GravixMusicSource => ({ kind: 'contentUri', uri }),
  /** A file bundled with the app. */
  asset: (key: string): GravixMusicSource => ({ kind: 'asset', key }),
};

/** Same fields and defaults as Flutter `GravixMusicOptions` (0.12.2). */
export interface GravixMusicOptions {
  /** Song level in the mix, 0..1. Default 1. */
  musicVolume?: number;
  /** Voice level in the mix, 0..1. Default 1. */
  micVolume?: number;
  /** Lower the song while the singer talks. Default false. */
  ducking?: boolean;
  /** Song level while ducked, 0..1. Default 0.35. */
  duckLevel?: number;
  loop?: boolean;
  /** The singer hears the song locally. Default true. */
  monitor?: boolean;
  /** Mic bitrate while music plays, bps. Default 96000. */
  musicMaxBitrate?: number;
  /** The song keeps going out while the mic is muted. Default true. */
  continueWhileMicMuted?: boolean;
  /** The song keeps going out while mute has released the mic (0.12.2, Android). Default true. */
  continueWhileMicReleased?: boolean;
  pauseOnInterruption?: boolean;
  disableDtxWhileMusic?: boolean;
  relaxVoiceProcessing?: boolean;
  /** Mix after the voice effect so the effect stays on while the song plays. Default true. */
  postEffectMix?: boolean;
  /** Send `gx.music` position messages so listeners can sync lyrics. Default true. */
  syncPosition?: boolean;
}

export const DEFAULT_MUSIC_OPTIONS: Readonly<Required<GravixMusicOptions>> =
  Object.freeze({
    musicVolume: 1.0,
    micVolume: 1.0,
    ducking: false,
    duckLevel: 0.35,
    loop: false,
    monitor: true,
    musicMaxBitrate: 96000,
    continueWhileMicMuted: true,
    continueWhileMicReleased: true,
    pauseOnInterruption: true,
    disableDtxWhileMusic: true,
    relaxVoiceProcessing: true,
    postEffectMix: true,
    syncPosition: true,
  });

export type GravixMusicStatus =
  'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface GravixMusicState {
  status: GravixMusicStatus;
  source?: GravixMusicSource;
  positionMs: number;
  durationMs?: number;
  title?: string;
  error?: string;
}

/** A singer position sample (Flutter `GravixMusicPosition`). */
export interface GravixMusicPosition {
  positionMs: number;
  sampledAt: number;
  playing: boolean;
  durationMs?: number;
}

/** Data topic of the listener lyric-sync messages (Flutter `kGravixMusicSyncTopic`). */
export const GRAVIX_MUSIC_SYNC_TOPIC = 'gx.music';

export interface GravixMusicStartOptions {
  loop?: boolean;
  volume?: number;
  trackId?: string;
  title?: string;
}
