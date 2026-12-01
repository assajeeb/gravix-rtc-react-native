// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { DeviceEventEmitter, Platform } from 'react-native';
import NativeGravixAudio from '../native/NativeGravixAudio';
import { isFeatureSupported, type GravixNativeFeature } from '../unsupported';
import {
  gravixAndroidAudioBridge,
  setGravixAndroidAudioBridge,
  type GravixAndroidAudioBridge,
  type GravixAndroidAudioEvent,
  type GravixAndroidAudioListener,
} from './nativeAudio';

/** Device event of `GravixAudioModule.kt`: `{ name, payload }`. */
export const GRAVIX_AUDIO_EVENT = 'GravixAudioEvent';

/** Installs the bridge over the `GravixAudio` TurboModule (Android). Idempotent; false when absent. */
export function installGravixAndroidAudioBridge(): boolean {
  if (gravixAndroidAudioBridge()) return true;
  if (Platform.OS !== 'android') return false;
  const m = NativeGravixAudio;
  if (!m) return false;
  const bridge: GravixAndroidAudioBridge = {
    async call(method, args = {}) {
      const r = (await m.call(method, args)) as { value?: unknown } | null;
      return r?.value ?? null;
    },
    addListener(
      event: GravixAndroidAudioEvent,
      listener: GravixAndroidAudioListener
    ) {
      const sub = DeviceEventEmitter.addListener(
        GRAVIX_AUDIO_EVENT,
        (e: { name?: string; payload?: unknown }) => {
          if (e?.name === event)
            listener((e.payload as Record<string, unknown> | null) ?? null);
        }
      );
      return () => sub.remove();
    },
  };
  setGravixAndroidAudioBridge(bridge);
  return true;
}

/** The bridge, installed on first use. Null off Android or without the module. */
export function androidAudio(): GravixAndroidAudioBridge | null {
  installGravixAndroidAudioBridge();
  return gravixAndroidAudioBridge();
}

/**
 * The bridge when [feature] runs natively here (Android, `GravixRtc.setup` done,
 * capability flag on), else null: the caller then keeps its `unsupported*()` path.
 */
export function androidAudioFor(
  feature: GravixNativeFeature
): GravixAndroidAudioBridge | null {
  if (Platform.OS !== 'android' || !isFeatureSupported(feature)) return null;
  return androidAudio();
}
