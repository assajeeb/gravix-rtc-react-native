"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { Platform } from 'react-native';
import { nativeModuleOrNull } from "./native/module.js";
import { GRAVIX_RTC_RN_VERSION } from "./version.js";

/**
 * Native-only Gravix features (Flutter gravix_rtc parity). Each one is gated
 * on a per-platform capability the native module reports; while it is false,
 * every call of that feature throws {@link GravixUnsupportedError}.
 *
 * Keep in sync with `NATIVE_FEATURES` in the Android `GravixRtcModule.kt` and
 * `GravixNativeFeatures()` in the iOS `GravixRtc.mm`.
 */
export const NATIVE_FEATURES = ['voiceEffects', 'roomMusic', 'muteReleasesMic', 'noiseSuppression', 'singerMode', 'audioScenario', 'screenShareService'];
/** Thrown by a native-only feature on a platform where it is not implemented yet. */
export class GravixUnsupportedError extends Error {
  code = 'not_supported_on_platform';
  constructor(feature, operation, platform) {
    super(`${feature}.${operation} is not yet supported on this platform (${platform}) ` + `by gravix-rtc-react-native ${GRAVIX_RTC_RN_VERSION}. ` + 'Check isFeatureSupported() before calling it.');
    this.name = 'GravixUnsupportedError';
    this.feature = feature;
    this.operation = operation;
    this.platform = platform;
    Object.setPrototypeOf(this, GravixUnsupportedError.prototype);
  }
}
function allFalse() {
  const out = {};
  for (const f of NATIVE_FEATURES) out[f] = false;
  return out;
}
let cached;

/** The native capability map (read once, then cached). Without the native module every feature is false. */
export function getCapabilities() {
  if (cached) return cached;
  const features = allFalse();
  const native = nativeModuleOrNull();
  let reported;
  try {
    reported = native ? native.getCapabilities() : undefined;
  } catch {
    reported = undefined;
  }
  const nativeFeatures = reported?.features ?? {};
  for (const f of NATIVE_FEATURES) features[f] = nativeFeatures[f] === true;
  cached = {
    platform: typeof reported?.platform === 'string' ? reported.platform : Platform.OS,
    nativeVersion: typeof reported?.nativeVersion === 'string' ? reported.nativeVersion : null,
    setUp: reported?.setUp === true,
    features
  };
  return cached;
}

/** Whether a native-only feature is available on this platform. */
export function isFeatureSupported(feature) {
  return getCapabilities().features[feature] === true;
}

/**
 * Throws {@link GravixUnsupportedError} while `feature` is not supported here.
 * When the native side reports it supported but this JS layer has no binding
 * for `operation` yet, that is an SDK bug, reported as a plain Error.
 */
export function unsupported(feature, operation) {
  const caps = getCapabilities();
  if (!caps.features[feature]) {
    throw new GravixUnsupportedError(feature, operation, caps.platform);
  }
  throw new Error(`gravix-rtc-react-native: native ${feature} is reported available on ${caps.platform} ` + `but ${feature}.${operation} has no JS binding in ${GRAVIX_RTC_RN_VERSION}`);
}

/** Async form of {@link unsupported} for promise-returning APIs. */
export function unsupportedAsync(feature, operation) {
  try {
    return unsupported(feature, operation);
  } catch (e) {
    return Promise.reject(e);
  }
}

/** Test hook. @internal */
export function __resetCapabilitiesForTests() {
  cached = undefined;
}
//# sourceMappingURL=unsupported.js.map