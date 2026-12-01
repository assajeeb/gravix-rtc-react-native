// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { androidAudioFor } from '../android/bindings';
import { setAndroidSingerMode } from '../android/singerMode';
import { GravixUnsupportedError, unsupportedAsync } from '../unsupported';
import { iosAttach, iosCall, iosFeature } from '../ios/iosAudio';

/**
 * Singer mode, native half. The publish half (processing off, DTX off,
 * 96 kbps) is gravix-rtc's `room.setSingerMode(on, options)` and works in React
 * Native today. What needs native code is the recorder source switch and the
 * level normaliser (Flutter `GravixSingerCaptureSource`, `GxSingerSource.kt`).
 *
 * iOS (as in Flutter): there is no recorder source switch (the voice
 * processing unit belongs to the audio session); singer mode bypasses the
 * Gravix noise suppression chain instead. Any source other than `keep`
 * turns that bypass on, `keep` turns it off. The level normaliser is Android
 * only.
 */
export type GravixSingerCaptureSource =
  'keep' | 'mic' | 'voiceRecognition' | 'unprocessed';

const singer = { source: 'keep' as GravixSingerCaptureSource, level: false };

/**
 * Android: one native call (Flutter `nsSetSingerMode`). The native singer half
 * is on while a source other than `keep` or the level normaliser is set: our
 * NS / AGC / pause expander are bypassed, the recorder re-opens with the
 * source (no audio device module rebuild). `setCaptureSource('keep')` plus
 * `setLevelNormaliser(false)` turns it off.
 */
async function applySinger(op: string): Promise<void> {
  if (!androidAudioFor('singerMode')) {
    return unsupportedAsync('singerMode', op);
  }
  const on = singer.source !== 'keep' || singer.level;
  const r = await setAndroidSingerMode(on, {
    source: singer.source,
    levelNormalizer: singer.level,
  });
  if (!r.ok) throw new Error(`singerMode.${op}: the native side refused`);
}

export const GravixSingerCapture = {
  /** Switches the Android/iOS recorder source while singer mode is on. */
  async setCaptureSource(source: GravixSingerCaptureSource): Promise<void> {
    if (androidAudioFor('singerMode')) {
      singer.source = source;
      return applySinger('setCaptureSource');
    }
    if (!iosFeature('singerMode'))
      return unsupportedAsync('singerMode', 'setCaptureSource');
    singer.source = source;
    await iosAttach();
    await iosCall('nsSetSingerMode', { on: source !== 'keep', source });
  },
  /** Singer level normaliser (makeup gain, pause guard) in the capture chain. Android only. */
  setLevelNormaliser(on: boolean): Promise<void> {
    if (androidAudioFor('singerMode')) {
      singer.level = on;
      return applySinger('setLevelNormaliser');
    }
    if (iosFeature('singerMode')) {
      return Promise.reject(
        new GravixUnsupportedError('singerMode', 'setLevelNormaliser', 'ios')
      );
    }
    return unsupportedAsync('singerMode', 'setLevelNormaliser');
  },
};
