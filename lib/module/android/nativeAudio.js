"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Bridge to the Android-native audio features (`GravixNativeAudio.kt`): one
 * call with the Flutter SDK's method names and argument maps, plus native
 * events. The TurboModule binding installs itself with
 * {@link setGravixAndroidAudioBridge}; tests install a fake.
 */

/** Thrown when the native side is missing (iOS, web, no `GravixRtc.setup`). */
export class GravixNativeUnavailableError extends Error {
  code = 'NATIVE_UNAVAILABLE';
  constructor(feature, why) {
    super(`${feature}: ${why}`);
    this.name = 'GravixNativeUnavailableError';
  }
}
let bridge = null;
export function setGravixAndroidAudioBridge(b) {
  bridge = b;
}
export function gravixAndroidAudioBridge() {
  return bridge;
}
export function requireBridge(feature) {
  if (!bridge) {
    throw new GravixNativeUnavailableError(feature, 'the Android native audio module is not available on this platform');
  }
  return bridge;
}

/** The native capability map (`GravixNativeAudio.capabilities`). */

export async function androidAudioCapabilities() {
  if (!bridge) return null;
  try {
    return await bridge.call('capabilities');
  } catch {
    return null;
  }
}
export function asMap(v) {
  return v !== null && typeof v === 'object' ? v : null;
}
//# sourceMappingURL=nativeAudio.js.map