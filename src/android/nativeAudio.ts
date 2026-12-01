// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Bridge to the Android-native audio features (`GravixNativeAudio.kt`): one
 * call with the Flutter SDK's method names and argument maps, plus native
 * events. The TurboModule binding installs itself with
 * {@link setGravixAndroidAudioBridge}; tests install a fake.
 */

export type GravixAndroidAudioEvent =
  | 'onVoiceEffects'
  | 'onNoiseSuppression'
  | 'onMicrophoneFailure'
  | 'music.onCompleted'
  | 'music.onError'
  | 'music.onInterruption';

export type GravixAndroidAudioListener = (
  payload: Record<string, unknown> | null
) => void;

export interface GravixAndroidAudioBridge {
  call(method: string, args?: Record<string, unknown>): Promise<unknown>;
  addListener(
    event: GravixAndroidAudioEvent,
    listener: GravixAndroidAudioListener
  ): () => void;
}

/** Thrown when the native side is missing (iOS, web, no `GravixRtc.setup`). */
export class GravixNativeUnavailableError extends Error {
  readonly code = 'NATIVE_UNAVAILABLE';
  constructor(feature: string, why: string) {
    super(`${feature}: ${why}`);
    this.name = 'GravixNativeUnavailableError';
  }
}

let bridge: GravixAndroidAudioBridge | null = null;

export function setGravixAndroidAudioBridge(
  b: GravixAndroidAudioBridge | null
): void {
  bridge = b;
}

export function gravixAndroidAudioBridge(): GravixAndroidAudioBridge | null {
  return bridge;
}

export function requireBridge(feature: string): GravixAndroidAudioBridge {
  if (!bridge) {
    throw new GravixNativeUnavailableError(
      feature,
      'the Android native audio module is not available on this platform'
    );
  }
  return bridge;
}

/** The native capability map (`GravixNativeAudio.capabilities`). */
export interface GravixAndroidAudioCapabilities {
  /** `GravixRtc.setup` ran (our audio device module exists). */
  setup: boolean;
  /** Our module / processing are still the ones WebRTC uses (another library may replace them). */
  admInstalled: boolean;
  processingInstalled: boolean;
  /** WebRTC created its factory (and with it our capture post-processing). */
  processingCreated: boolean;
  audioScenario: 'standard' | 'chatRoom';
  voiceEffects: boolean;
  noiseSuppression: boolean;
  roomMusic: boolean;
  singerMode: boolean;
  muteReleasesMic: boolean;
  audioScenarioSupported?: boolean;
}

export async function androidAudioCapabilities(): Promise<GravixAndroidAudioCapabilities | null> {
  if (!bridge) return null;
  try {
    return (await bridge.call(
      'capabilities'
    )) as GravixAndroidAudioCapabilities;
  } catch {
    return null;
  }
}

export function asMap(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object'
    ? (v as Record<string, unknown>)
    : null;
}
