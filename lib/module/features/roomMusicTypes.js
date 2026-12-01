"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Room music / karaoke: a local audio file mixed into the published
 * microphone (Flutter `GravixRoomMusic`). Native-only: until the platform
 * implements it, every call throws `GravixUnsupportedError`.
 */

/** Where the song comes from (Flutter `GravixMusicSource`). */

export const GravixMusicSource = {
  file: path => ({
    kind: 'file',
    path
  }),
  /** Android `content://` uri (e.g. from a document picker). */
  contentUri: uri => ({
    kind: 'contentUri',
    uri
  }),
  /** A file bundled with the app. */
  asset: key => ({
    kind: 'asset',
    key
  })
};

/** Same fields and defaults as Flutter `GravixMusicOptions` (0.12.2). */

export const DEFAULT_MUSIC_OPTIONS = Object.freeze({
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
  syncPosition: true
});

/** A singer position sample (Flutter `GravixMusicPosition`). */

/** Data topic of the listener lyric-sync messages (Flutter `kGravixMusicSyncTopic`). */
export const GRAVIX_MUSIC_SYNC_TOPIC = 'gx.music';
//# sourceMappingURL=roomMusicTypes.js.map