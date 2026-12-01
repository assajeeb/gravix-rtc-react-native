// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { Platform } from 'react-native';
import { nativeModuleOrNull } from './native/module';
import { GRAVIX_RTC_RN_VERSION } from './version';

/**
 * Native-only Gravix features (Flutter gravix_rtc parity). Each one is gated
 * on a per-platform capability the native module reports; while it is false,
 * every call of that feature throws {@link GravixUnsupportedError}.
 *
 * Keep in sync with `NATIVE_FEATURES` in the Android `GravixRtcModule.kt` and
 * `GravixNativeFeatures()` in the iOS `GravixRtc.mm`.
 */
export const NATIVE_FEATURES = [
  'voiceEffects',
  'roomMusic',
  'muteReleasesMic',
  'noiseSuppression',
  'singerMode',
  'audioScenario',
  'screenShareService',
] as const;

export type GravixNativeFeature = (typeof NATIVE_FEATURES)[number];

export interface GravixCapabilities {
  /** 'android' | 'ios' | another `Platform.OS`. */
  platform: string;
  /** Version of the linked native module, or null when it is not linked. */
  nativeVersion: string | null;
  /** Whether `GravixRtc.setup` (Android) / `GravixRtcSetup.setup` (iOS) ran. */
  setUp: boolean;
  features: Record<GravixNativeFeature, boolean>;
}

/** Thrown by a native-only feature on a platform where it is not implemented yet. */
export class GravixUnsupportedError extends Error {
  readonly code = 'not_supported_on_platform' as const;
  readonly feature: GravixNativeFeature;
  readonly operation: string;
  readonly platform: string;

  constructor(
    feature: GravixNativeFeature,
    operation: string,
    platform: string
  ) {
    super(
      `${feature}.${operation} is not yet supported on this platform (${platform}) ` +
        `by gravix-rtc-react-native ${GRAVIX_RTC_RN_VERSION}. ` +
        'Check isFeatureSupported() before calling it.'
    );
    this.name = 'GravixUnsupportedError';
    this.feature = feature;
    this.operation = operation;
    this.platform = platform;
    Object.setPrototypeOf(this, GravixUnsupportedError.prototype);
  }
}

function allFalse(): Record<GravixNativeFeature, boolean> {
  const out = {} as Record<GravixNativeFeature, boolean>;
  for (const f of NATIVE_FEATURES) out[f] = false;
  return out;
}

let cached: GravixCapabilities | undefined;

/** The native capability map (read once, then cached). Without the native module every feature is false. */
export function getCapabilities(): GravixCapabilities {
  if (cached) return cached;
  const features = allFalse();
  const native = nativeModuleOrNull();
  let reported: Partial<GravixCapabilities> | undefined;
  try {
    reported = native
      ? (native.getCapabilities() as Partial<GravixCapabilities>)
      : undefined;
  } catch {
    reported = undefined;
  }
  const nativeFeatures = (reported?.features ?? {}) as Partial<
    Record<string, unknown>
  >;
  for (const f of NATIVE_FEATURES) features[f] = nativeFeatures[f] === true;
  cached = {
    platform:
      typeof reported?.platform === 'string' ? reported.platform : Platform.OS,
    nativeVersion:
      typeof reported?.nativeVersion === 'string'
        ? reported.nativeVersion
        : null,
    setUp: reported?.setUp === true,
    features,
  };
  return cached;
}

/** Whether a native-only feature is available on this platform. */
export function isFeatureSupported(feature: GravixNativeFeature): boolean {
  return getCapabilities().features[feature] === true;
}

/**
 * Throws {@link GravixUnsupportedError} while `feature` is not supported here.
 * When the native side reports it supported but this JS layer has no binding
 * for `operation` yet, that is an SDK bug, reported as a plain Error.
 */
export function unsupported(
  feature: GravixNativeFeature,
  operation: string
): never {
  const caps = getCapabilities();
  if (!caps.features[feature]) {
    throw new GravixUnsupportedError(feature, operation, caps.platform);
  }
  throw new Error(
    `gravix-rtc-react-native: native ${feature} is reported available on ${caps.platform} ` +
      `but ${feature}.${operation} has no JS binding in ${GRAVIX_RTC_RN_VERSION}`
  );
}

/** Async form of {@link unsupported} for promise-returning APIs. */
export function unsupportedAsync(
  feature: GravixNativeFeature,
  operation: string
): Promise<never> {
  try {
    return unsupported(feature, operation);
  } catch (e) {
    return Promise.reject(e);
  }
}

/** Test hook. @internal */
export function __resetCapabilitiesForTests(): void {
  cached = undefined;
}
