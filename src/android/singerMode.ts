// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { asMap, requireBridge } from './nativeAudio';

/**
 * The Android-native half of singer mode (Flutter `nsSetSingerMode`): our
 * NS / AGC / pause expander bypassed (limiter near clip kept), the singer
 * level normaliser, and WebRTC's recorder re-opened with the singer capture
 * source (no audio device module rebuild). The browser-style half (WebRTC
 * processing off, bitrate, DTX) is the gravix-rtc core's `room.setSingerMode`.
 */
export type GravixSingerCaptureSource =
  'mic' | 'voiceRecognition' | 'unprocessed' | 'keep';

export interface GravixAndroidSingerOptions {
  /** Recorder source while on (default `mic`). */
  source?: GravixSingerCaptureSource;
  levelNormalizer?: boolean;
  levelTargetDbfs?: number;
  levelMaxGainDb?: number;
  levelRiseDbPerSec?: number;
  levelOnWired?: boolean;
  levelOnBluetooth?: boolean;
  builtInMakeupDb?: number;
}

export interface GravixAndroidSingerResult {
  ok: boolean;
  /** MediaRecorder.AudioSource asked for (null = kept). */
  sourceRequested: number | null;
  unprocessedSupported: boolean;
}

export async function setAndroidSingerMode(
  on: boolean,
  o: GravixAndroidSingerOptions = {}
): Promise<GravixAndroidSingerResult> {
  const { source = 'mic', ...level } = o;
  const r =
    asMap(
      await requireBridge('singerMode').call('nsSetSingerMode', {
        on,
        source,
        ...level,
      })
    ) ?? {};
  return {
    ok: r.ok === true,
    sourceRequested:
      typeof r.sourceRequested === 'number' ? r.sourceRequested : null,
    unprocessedSupported: r.unprocessedSupported === true,
  };
}
