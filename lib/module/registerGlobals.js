"use strict";

// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

import 'well-known-symbols/Symbol.asyncIterator/auto';
import 'well-known-symbols/Symbol.iterator/auto';
import { registerGlobals as webrtcRegisterGlobals } from 'react-native-webrtc';
import { PixelRatio, Platform } from 'react-native';
import { setupURLPolyfill } from 'react-native-url-polyfill';
import { CountQueuingStrategy, ReadableStream, TransformStream, WritableStream } from 'web-streams-polyfill';
import { setupIOSAudioManagement } from "./audio/AudioManager.js";
import * as gravixCore from 'gravix-rtc';
import { Room } from 'gravix-rtc';
import { installRegionStore } from "./features/regionStore.js";
import { createNativeNetworkSource, installReceiveWatchAppState } from "./features/autoRegion.js";
import { applyDefaultSdkLogs, gravixSetLogLevel } from "./features/sdkLogs.js";
import { installNetworkInfo } from "./features/networkInfo.js";
import { installRemoteVolumeHook } from "./audio/remoteVolume.js";
import { gravixRecordableAudio, installRecordableAudioHook } from "./audio/recordableAudio.js";
import { gravixRoomMicPolicy, installRoomMicHooks } from "./micPolicy.js";
import { gravixPublishStallRecovery, installPublishStallRecovery } from "./features/publishStallRecovery.js";
import { gravixVideoLayerFloor, installVideoLayerFloor } from "./features/videoLayerFloor.js";
import { installAndroidCaptureConstraints } from "./android/captureConstraints.js";
import { gravixMediaOrderWarning, installMediaOrderWarning } from "./features/mediaOrder.js";
import { installGravixCameraGuard } from "./features/cameraGuard.js";
import { gravixVideoView } from "./components/VideoView.js";
import { gravixCameraFlip } from "./features/beauty.js";
import { GravixNoiseSuppression } from "./features/noiseSuppression.js";
import { installDOMException } from "./polyfills/DOMException.js";
import { installSubtleHmacShim } from "./polyfills/subtleHmac.js";
import { installTextCoding } from "./polyfills/textCoding.js";

/** What the gravix-rtc core reads to tell it runs in React Native (`getReactNativeOs`). */

let registered = false;

/**
 * Installs WebRTC and the web APIs gravix-rtc needs into the React Native
 * runtime. Call once, at app start, before any `Room` is created.
 * Safe to call more than once.
 */
export function registerGlobals(options = {}) {
  if (options.logLevel) gravixSetLogLevel(options.logLevel);else applyDefaultSdkLogs();
  const opts = {
    autoConfigureAudioSession: true,
    preferSpeakerOutput: true,
    cryptoHmacShim: true,
    muteReleasesMic: true,
    mapAudioConstraints: true,
    androidWebRtcAgc: true,
    noiseSuppressionOnJoin: 'auto',
    publishStallRecovery: undefined,
    videoLayerFloor: true,
    mediaOrderWarning: true,
    regionStore: true,
    ...options
  };
  if (registered) return;
  registered = true;
  installDOMException();
  webrtcRegisterGlobals();
  if (opts.mapAudioConstraints && Platform.OS === 'android') {
    GravixNoiseSuppression.instance.joinDefaultMode = opts.noiseSuppressionOnJoin || null;
    installAndroidCaptureConstraints({
      webrtcAgc: opts.androidWebRtcAgc,
      beforeAudioCapture: () => {
        // recordable audio: the voice profile before the mic opens (no-op when off)
        gravixRecordableAudio.onMicCaptureStarting();
        return GravixNoiseSuppression.instance.processingForCapture();
      }
    });
  }
  // outermost getUserMedia wrapper: keeps a live effect camera from being evicted
  if (opts.cameraGuard !== false) installGravixCameraGuard();
  if (opts.autoConfigureAudioSession) {
    setupIOSAudioManagement(opts.preferSpeakerOutput, opts.iosAudioSessionPolicy);
  }
  const info = {
    platform: Platform.OS,
    devicePixelRatio: PixelRatio.get()
  };
  globalThis.GravixReactNativeGlobal = info;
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
  if (Platform.OS === 'android') {
    // the tap does nothing while the mode is off; installed so
    // gravixRecordableAudio.setEnabled(true) also works at run time
    installRecordableAudioHook(Room);
    if (opts.recordableAudio === true) gravixRecordableAudio.setEnabled(true).catch(() => {});
  }
  if (Platform.OS === 'android') {
    // tap installed always: run-time opt-in works and a disconnect still
    // resets the per-call budget
    const sr = opts.publishStallRecovery;
    if (typeof sr === 'object') Object.assign(gravixPublishStallRecovery.config, {
      enabled: true
    }, sr);else gravixPublishStallRecovery.config.enabled = sr === true;
    installPublishStallRecovery(Room);
    const lf = opts.videoLayerFloor;
    if (typeof lf === 'object') Object.assign(gravixVideoLayerFloor.config, {
      enabled: true
    }, lf);else gravixVideoLayerFloor.config.enabled = lf !== false;
    installVideoLayerFloor(Room);
  } else {
    gravixPublishStallRecovery.config.enabled = false;
    gravixVideoLayerFloor.config.enabled = false;
  }
  gravixVideoView.remountOnTrackChange = opts.videoViewRemount !== false;
  gravixVideoView.renderPresence = opts.videoViewRenderPresence !== false;
  gravixCameraFlip.keepCaptureFormat = opts.cameraFlipKeepFormat !== false;
  gravixMediaOrderWarning.enabled = opts.mediaOrderWarning !== false;
  installMediaOrderWarning(Room);
  shimWebStreams();
  if (opts.regionStore) installRegionStore(gravixCore);
  if (opts.networkInfo !== false) {
    const source = opts.networkInfo ?? createNativeNetworkSource();
    if (source) installNetworkInfo(gravixCore, source);
  }
  // the core's remote-video receive watcher: no `document` here, AppState says
  // when the app is in the background (rollback: GravixReceiveWatch.enabled = false)
  installReceiveWatchAppState(gravixCore.GravixReceiveWatch);
}

/** Test hook: lets a test call `registerGlobals` again. @internal */
export function __resetRegisterGlobalsForTests() {
  registered = false;
}
function fixUserAgent() {
  // webrtc-adapter (bundled in gravix-rtc) reads navigator.userAgent.
  const nav = globalThis.navigator;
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

function shimCryptoRandom() {
  const g = globalThis;
  if (!g.crypto) g.crypto = {};
  const c = g.crypto;
  if (typeof c.getRandomValues !== 'function') {
    // Used for ids only (never for key material: E2EE is not supported here).
    c.getRandomValues = arr => {
      if (arr) {
        const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.random() * 256 | 0;
      }
      return arr;
    };
  }
  if (typeof c.randomUUID !== 'function') {
    c.randomUUID = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
      const r = Math.random() * 16 | 0;
      const v = ch === 'x' ? r : r & 0x3 | 0x8;
      return v.toString(16);
    });
  }
}
/* eslint-enable no-bitwise */

function shimWebStreams() {
  const g = globalThis;
  if (typeof g.WritableStream === 'undefined') g.WritableStream = WritableStream;
  if (typeof g.ReadableStream === 'undefined') g.ReadableStream = ReadableStream;
  if (typeof g.CountQueuingStrategy === 'undefined') g.CountQueuingStrategy = CountQueuingStrategy;
  if (typeof g.TransformStream === 'undefined') g.TransformStream = TransformStream;
}

/**
 * React Native's global object (`window`) has no add/removeEventListener;
 * gravix-rtc's `startRegionMeasurement()` without `networkEvents` falls back
 * to `window` (online / offline). Listeners are kept but never fire: pass
 * `networkEvents` (e.g. from @react-native-community/netinfo) for real ones.
 */
function installGlobalEventTarget() {
  const g = globalThis;
  if (typeof g.addEventListener === 'function' || !g.EventTarget) return;
  const t = new g.EventTarget();
  g.addEventListener = t.addEventListener.bind(t);
  g.removeEventListener = t.removeEventListener.bind(t);
  if (typeof g.dispatchEvent !== 'function') g.dispatchEvent = t.dispatchEvent.bind(t);
}
//# sourceMappingURL=registerGlobals.js.map