// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

import 'well-known-symbols/Symbol.asyncIterator/auto';
import 'well-known-symbols/Symbol.iterator/auto';
import { registerGlobals as webrtcRegisterGlobals } from 'react-native-webrtc';
import { PixelRatio, Platform } from 'react-native';
import { setupURLPolyfill } from 'react-native-url-polyfill';
import {
  CountQueuingStrategy,
  ReadableStream,
  TransformStream,
  WritableStream,
} from 'web-streams-polyfill';
import {
  setupIOSAudioManagement,
  type IOSAudioSessionPolicy,
} from './audio/AudioManager';
import { Room } from 'gravix-rtc';
import { installRemoteVolumeHook } from './audio/remoteVolume';
import { gravixRoomMicPolicy, installRoomMicHooks } from './micPolicy';
import {
  gravixPublishStallRecovery,
  installPublishStallRecovery,
  type StallRecoveryConfig,
} from './features/publishStallRecovery';
import { installAndroidCaptureConstraints } from './android/captureConstraints';
import type { GravixNoiseSuppressionMode } from 'gravix-rtc';
import { GravixNoiseSuppression } from './features/noiseSuppression';
import { installDOMException } from './polyfills/DOMException';
import { installSubtleHmacShim } from './polyfills/subtleHmac';
import { installTextCoding } from './polyfills/textCoding';

export interface RegisterGlobalsOptions {
  /**
   * iOS: let the audio engine configure and activate the AVAudioSession as
   * playout/recording start and stop (see `setupIOSAudioManagement`).
   * Default true. No effect on Android.
   */
  autoConfigureAudioSession?: boolean;
  /** iOS: prefer the loudspeaker while publishing the mic. Default true. */
  preferSpeakerOutput?: boolean;
  /** iOS: a custom per-engine-state session policy. */
  iosAudioSessionPolicy?: IOSAudioSessionPolicy;
  /**
   * Install the HMAC-SHA256-only `crypto.subtle` stand-in when the runtime has
   * no WebCrypto, so local join tokens (`createToken`,
   * `GravixTokenProvider.local`) work on Hermes. Default true.
   */
  cryptoHmacShim?: boolean;
  /**
   * Mute releases the microphone on every Room (Flutter 0.12.1+ default):
   * iOS (Gravix audio device) closes the mic input on mute, Android mics published while muted get their
   * recorder closed. Default true; `false` is the one-flag rollback (no room
   * hook installed, the plain core mute).
   */
  muteReleasesMic?: boolean;
  /**
   * Android: send the microphone processing constraints (`autoGainControl`,
   * `noiseSuppression`, `echoCancellation`) under the `goog*` names libwebrtc
   * reads, so a capture asked for without WebRTC AGC / NS really runs without
   * them (Flutter parity). Default true (0.2.1); `false` is the rollback (the
   * names go through unmapped and WebRTC's AGC / NS stay on, as in 0.2.0).
   * No effect on iOS.
   */
  mapAudioConstraints?: boolean;
  /**
   * Android: libwebrtc's own AGC on the microphone (AGC1 FixedDigital, +9 dB
   * with a limiter). true (default) = follow the `autoGainControl` capture
   * option; false = always off. Needs `mapAudioConstraints`. No effect on iOS.
   */
  androidWebRtcAgc?: boolean;
  /**
   * Android: noise suppression mode a mic capture starts with when the app
   * has not set one (Flutter parity: `auto`, WebRTC AGC off while ours runs).
   * Default 'auto'; `false` is the rollback (0.3.0: no NS, WebRTC AGC on).
   */
  noiseSuppressionOnJoin?: GravixNoiseSuppressionMode | false;
  /**
   * Android: reconnect once when the camera publish is stuck at the lowest
   * layer on a clean path (the "180p stall", see
   * src/features/publishStallRecovery.ts). true (default), false = off
   * (rollback), or settings to override.
   */
  publishStallRecovery?: boolean | Partial<StallRecoveryConfig>;
}

/** What the gravix-rtc core reads to tell it runs in React Native (`getReactNativeOs`). */
export type GravixReactNativeGlobal = {
  platform: string;
  devicePixelRatio: number;
};

let registered = false;

/**
 * Installs WebRTC and the web APIs gravix-rtc needs into the React Native
 * runtime. Call once, at app start, before any `Room` is created.
 * Safe to call more than once.
 */
export function registerGlobals(options: RegisterGlobalsOptions = {}): void {
  const opts = {
    autoConfigureAudioSession: true,
    preferSpeakerOutput: true,
    cryptoHmacShim: true,
    muteReleasesMic: true,
    mapAudioConstraints: true,
    androidWebRtcAgc: true,
    noiseSuppressionOnJoin: 'auto' as GravixNoiseSuppressionMode | false,
    publishStallRecovery: true as boolean | Partial<StallRecoveryConfig>,
    ...options,
  };
  if (registered) return;
  registered = true;

  installDOMException();
  webrtcRegisterGlobals();
  if (opts.mapAudioConstraints && Platform.OS === 'android') {
    GravixNoiseSuppression.instance.joinDefaultMode =
      opts.noiseSuppressionOnJoin || null;
    installAndroidCaptureConstraints({
      webrtcAgc: opts.androidWebRtcAgc,
      beforeAudioCapture: () =>
        GravixNoiseSuppression.instance.processingForCapture(),
    });
  }
  if (opts.autoConfigureAudioSession) {
    setupIOSAudioManagement(
      opts.preferSpeakerOutput,
      opts.iosAudioSessionPolicy
    );
  }
  const info: GravixReactNativeGlobal = {
    platform: Platform.OS,
    devicePixelRatio: PixelRatio.get(),
  };
  (
    globalThis as { GravixReactNativeGlobal?: GravixReactNativeGlobal }
  ).GravixReactNativeGlobal = info;
  setupURLPolyfill();
  fixUserAgent();
  shimPromiseAllSettled();
  shimArrayAt();
  shimCryptoRandom();
  installTextCoding();
  if (opts.cryptoHmacShim) installSubtleHmacShim();
  installGlobalEventTarget();
  gravixRoomMicPolicy.releasesMic = opts.muteReleasesMic;
  if (opts.muteReleasesMic) installRoomMicHooks(Room);
  installRemoteVolumeHook(Room);
  if (opts.publishStallRecovery !== false && Platform.OS === 'android') {
    if (typeof opts.publishStallRecovery === 'object')
      Object.assign(
        gravixPublishStallRecovery.config,
        opts.publishStallRecovery
      );
    installPublishStallRecovery(Room);
  } else {
    gravixPublishStallRecovery.config.enabled = false;
  }
  shimWebStreams();
}

/** Test hook: lets a test call `registerGlobals` again. @internal */
export function __resetRegisterGlobalsForTests(): void {
  registered = false;
}

function fixUserAgent() {
  // webrtc-adapter (bundled in gravix-rtc) reads navigator.userAgent.
  const nav = (
    globalThis as { navigator?: { userAgent?: string; product?: string } }
  ).navigator;
  if (nav && nav.userAgent === undefined) {
    nav.userAgent = nav.product ?? 'Unknown';
  }
}

function shimPromiseAllSettled() {
  if (typeof Promise.allSettled !== 'function') {
    require('promise.allsettled').shim();
  }
}

function shimArrayAt() {
  // sdp-transform uses Array.prototype.at.
  if (!Array.prototype.at) {
    require('array.prototype.at').shim();
  }
}

/* eslint-disable no-bitwise */
type CryptoLike = {
  getRandomValues?: <T extends ArrayBufferView | null>(arr: T) => T;
  randomUUID?: () => string;
};

function shimCryptoRandom() {
  const g = globalThis as { crypto?: CryptoLike };
  if (!g.crypto) (g as { crypto: object }).crypto = {};
  const c = g.crypto as CryptoLike;
  if (typeof c.getRandomValues !== 'function') {
    // Used for ids only (never for key material: E2EE is not supported here).
    c.getRandomValues = (<T extends ArrayBufferView | null>(arr: T): T => {
      if (arr) {
        const bytes = new Uint8Array(
          arr.buffer,
          arr.byteOffset,
          arr.byteLength
        );
        for (let i = 0; i < bytes.length; i++)
          bytes[i] = (Math.random() * 256) | 0;
      }
      return arr;
    }) as CryptoLike['getRandomValues'];
  }
  if (typeof c.randomUUID !== 'function') {
    c.randomUUID = (() =>
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
        const r = (Math.random() * 16) | 0;
        const v = ch === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      })) as CryptoLike['randomUUID'];
  }
}
/* eslint-enable no-bitwise */

function shimWebStreams() {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.WritableStream === 'undefined')
    g.WritableStream = WritableStream;
  if (typeof g.ReadableStream === 'undefined')
    g.ReadableStream = ReadableStream;
  if (typeof g.CountQueuingStrategy === 'undefined')
    g.CountQueuingStrategy = CountQueuingStrategy;
  if (typeof g.TransformStream === 'undefined')
    g.TransformStream = TransformStream;
}

/**
 * React Native's global object (`window`) has no add/removeEventListener;
 * gravix-rtc's `startRegionMeasurement()` without `networkEvents` falls back
 * to `window` (online / offline). Listeners are kept but never fire: pass
 * `networkEvents` (e.g. from @react-native-community/netinfo) for real ones.
 */
function installGlobalEventTarget(): void {
  const g = globalThis as {
    addEventListener?: unknown;
    removeEventListener?: unknown;
    dispatchEvent?: unknown;
    EventTarget?: new () => EventTarget;
  };
  if (typeof g.addEventListener === 'function' || !g.EventTarget) return;
  const t = new g.EventTarget();
  g.addEventListener = t.addEventListener.bind(t);
  g.removeEventListener = t.removeEventListener.bind(t);
  if (typeof g.dispatchEvent !== 'function')
    g.dispatchEvent = t.dispatchEvent.bind(t);
}
