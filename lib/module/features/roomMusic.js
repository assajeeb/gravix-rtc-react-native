"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { Platform } from 'react-native';
import { androidAudioFor } from "../android/bindings.js";
import { iosFeature } from "../ios/iosAudio.js";
import { unsupportedAsync } from "../unsupported.js";
import { AndroidRoomMusic } from "./roomMusicAndroid.js";
import { IosRoomMusic } from "./roomMusicIos.js";
import { DEFAULT_MUSIC_OPTIONS } from "./roomMusicTypes.js";
export * from "./roomMusicTypes.js";
/**
 * Room music / karaoke: a local audio file mixed into the published
 * microphone (Flutter `GravixRoomMusic`). The work is done per platform:
 * Android in `roomMusicAndroid.ts` (docs/ANDROID_NATIVE_HOOKS.md), iOS in
 * `roomMusicIos.ts` (docs/IOS_NATIVE_HOOKS.md). Where the platform has no
 * native music, every call throws `GravixUnsupportedError`.
 */
export class GravixRoomMusic {
  constructor(options = {}) {
    this.options = Object.freeze({
      ...DEFAULT_MUSIC_OPTIONS,
      ...options
    });
    const android = androidAudioFor('roomMusic') != null || !iosFeature('roomMusic') && Platform.OS === 'android';
    this.impl = android ? new AndroidRoomMusic(options) : new IosRoomMusic(options);
  }
  get state() {
    return this.impl.state;
  }
  /** Binds the controller to a connected room (the published mic carries the mix). */
  attach(room) {
    this.impl.attach(room);
  }
  /** Decodes ahead so `start` begins without a gap. */
  prepare(source) {
    return this.impl.prepare(source);
  }
  start(source, options) {
    return this.impl.start(source, options);
  }
  pause() {
    return this.impl.pause();
  }
  resume() {
    return this.impl.resume();
  }
  stop() {
    return this.impl.stop();
  }
  seek(positionMs) {
    return this.impl.seek(positionMs);
  }
  setMusicVolume(volume) {
    return this.impl.setMusicVolume(volume);
  }
  setMicVolume(volume) {
    return this.impl.setMicVolume(volume);
  }
  setDucking(on) {
    return this.impl.setDucking(on);
  }
  setLoop(on) {
    return this.impl.setLoop(on);
  }
  /**
   * Mutes the singer's voice. Android: with music playing this is a
   * voice-only mute (the song keeps going out; the recorder is released when
   * `continueWhileMicReleased`). iOS: a plain mic mute.
   */
  setMicMuted(muted) {
    if (this.impl instanceof AndroidRoomMusic) {
      return this.impl.setMicMuted(muted);
    }
    return unsupportedAsync('roomMusic', 'setMicMuted');
  }
  /** The singer's song position now, extrapolated from the last native stamp. */
  positionNow() {
    return this.impl.positionNow();
  }
  /** A listener's view of a singer's position (lyric sync over `gx.music`). */
  remotePositionNow(participantIdentity) {
    return this.impl.remotePositionNow(participantIdentity);
  }
  dispose() {
    return this.impl.dispose();
  }
}
//# sourceMappingURL=roomMusic.js.map