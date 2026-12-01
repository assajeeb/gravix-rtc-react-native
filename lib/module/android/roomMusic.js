"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { asMap, requireBridge } from "./nativeAudio.js";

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

export const DEFAULT_ANDROID_MUSIC_OPTIONS = {
  musicVolume: 1,
  micVolume: 1,
  ducking: false,
  duckLevel: 0.35,
  loop: false,
  monitor: true,
  continueWhileMicMuted: true,
  continueWhileMicReleased: true,
  pauseOnInterruption: true
};
const clamp01 = v => Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;

/** The `music.start` arguments (Flutter MusicMixerPlugin keys). */
export function musicStartArgs(source, o = {}) {
  const m = {
    ...DEFAULT_ANDROID_MUSIC_OPTIONS,
    ...o
  };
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
    pauseOnInterruption: m.pauseOnInterruption
  };
}

/** One room-music session at a time (the native mixer is process-wide). */
export class GravixAndroidRoomMusic {
  constructor(options = {}) {
    this.options = {
      ...DEFAULT_ANDROID_MUSIC_OPTIONS,
      ...options
    };
  }
  get currentOptions() {
    return this.options;
  }
  call(method, args) {
    return requireBridge('roomMusic').call(`music.${method}`, args);
  }

  /** Starts [source] (file path or content:// URI), replacing a running one. Returns the duration (ms, -1 unknown). */
  async start(source, options = {}) {
    this.options = {
      ...this.options,
      ...options
    };
    const r = asMap(await this.call('start', musicStartArgs(source, this.options)));
    return typeof r?.durationMs === 'number' ? r.durationMs : -1;
  }
  pause() {
    return this.call('pause');
  }
  resume() {
    return this.call('resume');
  }
  stop() {
    return this.call('stop');
  }
  seek(positionMs) {
    return this.call('seek', {
      positionMs: Math.max(0, Math.round(positionMs))
    });
  }
  setMusicVolume(volume) {
    this.options.musicVolume = clamp01(volume);
    return this.call('setMusicVolume', {
      volume: this.options.musicVolume
    });
  }
  setMicVolume(volume) {
    this.options.micVolume = clamp01(volume);
    return this.call('setMicVolume', {
      volume: this.options.micVolume
    });
  }
  setDucking(on, level) {
    this.options.ducking = on;
    if (level !== undefined) this.options.duckLevel = clamp01(level);
    return this.call('setDucking', {
      on,
      level: this.options.duckLevel
    });
  }
  setLoop(on) {
    this.options.loop = on;
    return this.call('setLoop', {
      on
    });
  }
  /** continueWhileMicMuted / pauseOnInterruption at runtime. */
  configure(o) {
    this.options = {
      ...this.options,
      ...o
    };
    return this.call('configure', {
      holdOnMute: !this.options.continueWhileMicMuted,
      pauseOnInterruption: this.options.pauseOnInterruption
    });
  }
  async isActive() {
    return (await this.call('isActive')) === true;
  }
  async getState() {
    return asMap(await this.call('getState'));
  }
  onCompleted(l) {
    return requireBridge('roomMusic').addListener('music.onCompleted', () => l());
  }
  onError(l) {
    return requireBridge('roomMusic').addListener('music.onError', l);
  }
  onInterruption(l) {
    return requireBridge('roomMusic').addListener('music.onInterruption', l);
  }
}
//# sourceMappingURL=roomMusic.js.map