"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { isFeatureSupported } from "../unsupported.js";

/**
 * Bridge to the iOS-only native module `GravixRtcIosAudio` (ios/audio): voice
 * effects, noise suppression, room music and the recorder state. It is a
 * plain interop module (not in the shared codegen spec, so Android is
 * unaffected); the feature classes in src/features call it from their iOS
 * branches only. One generic `call(method, args)` mirrors the Flutter method
 * channels (`fxConfigure`, `nsConfigure`, `music.start`, ...).
 */

/** The microphone recorder as the Gravix iOS audio device sees it. */

export const IOS_AUDIO_EVENT = 'GravixIosAudioEvent';
export function isIos() {
  return Platform.OS === 'ios';
}
export function iosAudioModule() {
  if (!isIos()) return null;
  return NativeModules.GravixRtcIosAudio ?? null;
}
function requireModule() {
  const m = iosAudioModule();
  if (!m) {
    throw new Error('gravix-rtc-react-native: the iOS audio module (GravixRtcIosAudio) is not linked; run pod install');
  }
  return m;
}

/** Calls a native audio method; rejects with the native error code. */
export async function iosCall(method, args = {}) {
  return await requireModule().call(method, args);
}
let attachPromise = null;

/**
 * Installs the audio engine graph hook (music monitor, VPIO AGC) once. Called
 * by every iOS feature before its first native call; cheap after the first.
 */
export function iosAttach() {
  if (!attachPromise) {
    attachPromise = requireModule().attach().catch(e => {
      attachPromise = null;
      throw e;
    });
  }
  return attachPromise;
}
export function iosRecorderState() {
  return requireModule().getRecorderState();
}

/**
 * Mute releases the mic on iOS: closes (true) or reopens the microphone input
 * of the Gravix audio device (stock WebRTC keeps recording under a track
 * mute). Resolves null without the native method, false when the Gravix audio
 * device is not in use.
 */
export async function iosSetCaptureClosed(closed) {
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
export async function iosReleaseCaptureClose() {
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
export function iosMuteStopsMicTrack() {
  const m = iosAudioModule();
  if (!m) return false;
  try {
    return (m.muteStopsMicTrack ?? m.getConstants?.()?.muteStopsMicTrack) === true;
  } catch {
    return false;
  }
}
const listeners = new Map();
let emitter = null;
let subscribed = false;

/**
 * Subscribes to a native audio event: `onVoiceEffects`, `onNsEvent`,
 * `music.onCompleted`. Returns the unsubscribe function.
 */
export function onIosAudioEvent(name, fn) {
  const m = iosAudioModule();
  if (!m) return () => {};
  let set = listeners.get(name);
  if (!set) listeners.set(name, set = new Set());
  set.add(fn);
  if (!subscribed) {
    subscribed = true;
    emitter = emitter ?? new NativeEventEmitter(m);
    emitter.addListener(IOS_AUDIO_EVENT, e => {
      const s = e?.name ? listeners.get(e.name) : undefined;
      s?.forEach(l => {
        try {
          l(e.body ?? {});
        } catch {
          // a listener's error must not stop the others
        }
      });
    });
  }
  return () => {
    set?.delete(fn);
  };
}

/** Test hook. @internal */
export function __resetIosAudioForTests() {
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
export function iosFeature(feature) {
  return isIos() && isFeatureSupported(feature);
}
//# sourceMappingURL=iosAudio.js.map