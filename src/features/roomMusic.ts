// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import type { Room } from 'gravix-rtc';
import { Platform } from 'react-native';
import { androidAudioFor } from '../android/bindings';
import { iosFeature } from '../ios/iosAudio';
import { unsupportedAsync } from '../unsupported';
import { AndroidRoomMusic } from './roomMusicAndroid';
import { IosRoomMusic } from './roomMusicIos';
import {
  DEFAULT_MUSIC_OPTIONS,
  type GravixMusicOptions,
  type GravixMusicSource,
  type GravixMusicStartOptions,
  type GravixMusicState,
} from './roomMusicTypes';

export * from './roomMusicTypes';

type Impl = AndroidRoomMusic | IosRoomMusic;

/**
 * Room music / karaoke: a local audio file mixed into the published
 * microphone (Flutter `GravixRoomMusic`). The work is done per platform:
 * Android in `roomMusicAndroid.ts` (docs/ANDROID_NATIVE_HOOKS.md), iOS in
 * `roomMusicIos.ts` (docs/IOS_NATIVE_HOOKS.md). Where the platform has no
 * native music, every call throws `GravixUnsupportedError`.
 */
export class GravixRoomMusic {
  readonly options: Readonly<Required<GravixMusicOptions>>;
  private readonly impl: Impl;

  constructor(options: GravixMusicOptions = {}) {
    this.options = Object.freeze({ ...DEFAULT_MUSIC_OPTIONS, ...options });
    const android =
      androidAudioFor('roomMusic') != null ||
      (!iosFeature('roomMusic') && Platform.OS === 'android');
    this.impl = android
      ? new AndroidRoomMusic(options)
      : new IosRoomMusic(options);
  }

  get state(): GravixMusicState {
    return this.impl.state;
  }
  /** Binds the controller to a connected room (the published mic carries the mix). */
  attach(room: Room): void {
    this.impl.attach(room);
  }
  /** Decodes ahead so `start` begins without a gap. */
  prepare(source: GravixMusicSource): Promise<void> {
    return this.impl.prepare(source);
  }
  start(
    source: GravixMusicSource,
    options?: GravixMusicStartOptions
  ): Promise<void> {
    return this.impl.start(source, options);
  }
  pause(): Promise<void> {
    return this.impl.pause();
  }
  resume(): Promise<void> {
    return this.impl.resume();
  }
  stop(): Promise<void> {
    return this.impl.stop();
  }
  seek(positionMs: number): Promise<void> {
    return this.impl.seek(positionMs);
  }
  setMusicVolume(volume: number): Promise<void> {
    return this.impl.setMusicVolume(volume);
  }
  setMicVolume(volume: number): Promise<void> {
    return this.impl.setMicVolume(volume);
  }
  setDucking(on: boolean): Promise<void> {
    return this.impl.setDucking(on);
  }
  setLoop(on: boolean): Promise<void> {
    return this.impl.setLoop(on);
  }
  /**
   * Mutes the singer's voice. Android: with music playing this is a
   * voice-only mute (the song keeps going out; the recorder is released when
   * `continueWhileMicReleased`). iOS: a plain mic mute.
   */
  setMicMuted(muted: boolean): Promise<void> {
    if (this.impl instanceof AndroidRoomMusic) {
      return this.impl.setMicMuted(muted);
    }
    return unsupportedAsync('roomMusic', 'setMicMuted');
  }
  /** The singer's song position now, extrapolated from the last native stamp. */
  positionNow(): number {
    return this.impl.positionNow();
  }
  /** A listener's view of a singer's position (lyric sync over `gx.music`). */
  remotePositionNow(participantIdentity: string): number | undefined {
    return this.impl.remotePositionNow(participantIdentity);
  }
  dispose(): Promise<void> {
    return this.impl.dispose();
  }
}
