// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { isFeatureSupported, type GravixNativeFeature } from '../unsupported';

/**
 * Bridge to the iOS-only native module `GravixRtcIosAudio` (ios/audio): voice
 * effects, noise suppression, room music and the recorder state. It is a
 * plain interop module (not in the shared codegen spec, so Android is
 * unaffected); the feature classes in src/features call it from their iOS
 * branches only. One generic `call(method, args)` mirrors the Flutter method
 * channels (`fxConfigure`, `nsConfigure`, `music.start`, ...).
 */
interface IosAudioNative {
  attach(): Promise<{ processingInstalled: boolean; graphHooked: boolean }>;
  getRecorderState(): Promise<GravixRecorderState>;
  /** Mute releases the mic (Gravix audio device); older native sides lack it. */
  setCaptureClosed?(closed: boolean): Promise<boolean>;
  /** The muted mic's publication ended: the close ends once WebRTC stops recording. */
  releaseCaptureClose?(): Promise<boolean>;
  /** Info.plist `GravixMuteStopsMicTrack` (rollback), exported as a constant. */
  muteStopsMicTrack?: boolean;
  getConstants?(): { muteStopsMicTrack?: boolean };
  call(method: string, args: Record<string, unknown>): Promise<unknown>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

/** The microphone recorder as the Gravix iOS audio device sees it. */
export interface GravixRecorderState {
  recording: boolean;
  /** The mic input is closed for a mute (mute releases mic). */
  captureClosed?: boolean;
  /** The muted publication ended: the close lasts until WebRTC stops recording. */
  captureReleasePending?: boolean;
  recordingInitialized: boolean;
  playing: boolean;
  engineRunning: boolean;
  microphoneMuted: boolean;
  /** -1 unknown, 0 voiceProcessing, 1 restartEngine, 2 inputMixer. */
  muteMode: number;
}

export const IOS_AUDIO_EVENT = 'GravixIosAudioEvent';

export function isIos(): boolean {
  return Platform.OS === 'ios';
}

export function iosAudioModule(): IosAudioNative | null {
  if (!isIos()) return null;
  return (
    (NativeModules.GravixRtcIosAudio as IosAudioNative | undefined) ?? null
  );
}

function requireModule(): IosAudioNative {
  const m = iosAudioModule();
  if (!m) {
    throw new Error(
      'gravix-rtc-react-native: the iOS audio module (GravixRtcIosAudio) is not linked; run pod install'
    );
  }
  return m;
}

/** Calls a native audio method; rejects with the native error code. */
export async function iosCall<T = unknown>(
  method: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  return (await requireModule().call(method, args)) as T;
}

let attachPromise: Promise<{
  processingInstalled: boolean;
  graphHooked: boolean;
}> | null = null;

/**
 * Installs the audio engine graph hook (music monitor, VPIO AGC) once. Called
 * by every iOS feature before its first native call; cheap after the first.
 */
export function iosAttach(): Promise<{
  processingInstalled: boolean;
  graphHooked: boolean;
}> {
  if (!attachPromise) {
    attachPromise = requireModule()
      .attach()
      .catch((e: unknown) => {
        attachPromise = null;
        throw e;
      });
  }
  return attachPromise;
}

export function iosRecorderState(): Promise<GravixRecorderState> {
  return requireModule().getRecorderState();
}

/**
 * Mute releases the mic on iOS: closes (true) or reopens the microphone input
 * of the Gravix audio device (stock WebRTC keeps recording under a track
 * mute). Resolves null without the native method, false when the Gravix audio
 * device is not in use.
 */
export async function iosSetCaptureClosed(
  closed: boolean
): Promise<boolean | null> {
  const m = iosAudioModule();
  if (!m?.setCaptureClosed) return null;
  return m.setCaptureClosed(closed);
}

/**
 * The muted mic's publication ended (final unpublish, room left): the Gravix
 * audio device keeps the mic closed while WebRTC still records and opens it
 * once recording stops. A plain close survives a WebRTC recording stop / start,
 * so a reconnect republish of a muted mic never opens the input. Resolves null
 * without the native method.
 */
export async function iosReleaseCaptureClose(): Promise<boolean | null> {
  const m = iosAudioModule();
  if (!m?.releaseCaptureClose) return null;
  return m.releaseCaptureClose();
}

/**
 * Rollback for the single iOS mute path: Info.plist boolean
 * `GravixMuteStopsMicTrack` = YES makes the room policy also stop the mic
 * track on mute (`stopOnMute`; the core reacquires it with getUserMedia on
 * unmute), as 0.2.0 betas did. Default false: the Gravix audio device's mic
 * close is the only mute path.
 */
export function iosMuteStopsMicTrack(): boolean {
  const m = iosAudioModule();
  if (!m) return false;
  try {
    return (
      (m.muteStopsMicTrack ?? m.getConstants?.()?.muteStopsMicTrack) === true
    );
  } catch {
    return false;
  }
}

type Listener = (body: Record<string, unknown>) => void;
const listeners = new Map<string, Set<Listener>>();
let emitter: NativeEventEmitter | null = null;
let subscribed = false;

/**
 * Subscribes to a native audio event: `onVoiceEffects`, `onNsEvent`,
 * `music.onCompleted`. Returns the unsubscribe function.
 */
export function onIosAudioEvent(name: string, fn: Listener): () => void {
  const m = iosAudioModule();
  if (!m) return () => {};
  let set = listeners.get(name);
  if (!set) listeners.set(name, (set = new Set()));
  set.add(fn);
  if (!subscribed) {
    subscribed = true;
    emitter = emitter ?? new NativeEventEmitter(m as never);
    emitter.addListener(
      IOS_AUDIO_EVENT,
      (e: { name?: string; body?: Record<string, unknown> }) => {
        const s = e?.name ? listeners.get(e.name) : undefined;
        s?.forEach((l) => {
          try {
            l(e.body ?? {});
          } catch {
            // a listener's error must not stop the others
          }
        });
      }
    );
  }
  return () => {
    set?.delete(fn);
  };
}

/** Test hook. @internal */
export function __resetIosAudioForTests(): void {
  attachPromise = null;
  listeners.clear();
  emitter = null;
  subscribed = false;
}

/**
 * Whether an iOS branch may run: on iOS and the native side reports the
 * feature (it is false when GravixRtcSetup.setup() did not install the audio
 * chain, or with an older native module); otherwise the stub throws
 * GravixUnsupportedError as on every platform without the feature.
 */
export function iosFeature(feature: GravixNativeFeature): boolean {
  return isIos() && isFeatureSupported(feature);
}
