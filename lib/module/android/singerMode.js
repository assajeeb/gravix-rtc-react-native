"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { asMap, requireBridge } from "./nativeAudio.js";

/**
 * The Android-native half of singer mode (Flutter `nsSetSingerMode`): our
 * NS / AGC / pause expander bypassed (limiter near clip kept), the singer
 * level normaliser, and WebRTC's recorder re-opened with the singer capture
 * source (no audio device module rebuild). The browser-style half (WebRTC
 * processing off, bitrate, DTX) is the gravix-rtc core's `room.setSingerMode`.
 */

export async function setAndroidSingerMode(on, o = {}) {
  const {
    source = 'mic',
    ...level
  } = o;
  const r = asMap(await requireBridge('singerMode').call('nsSetSingerMode', {
    on,
    source,
    ...level
  })) ?? {};
  return {
    ok: r.ok === true,
    sourceRequested: typeof r.sourceRequested === 'number' ? r.sourceRequested : null,
    unprocessedSupported: r.unprocessedSupported === true
  };
}
//# sourceMappingURL=singerMode.js.map