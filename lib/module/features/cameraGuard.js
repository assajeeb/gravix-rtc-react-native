"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Camera guard (2026-12-08, client report: ERROR_CAMERA_IN_USE mid-live on a
 * Unisoc phone). While a GravixRoomCamera's effect (beauty) camera holds the
 * camera, a second `getUserMedia({ video })` from the app (or a library it
 * uses) opens the camera through react-native-webrtc, Android evicts the
 * effect camera, the live video stops for about a second and the effect
 * camera reopens and evicts the other one. Reproduced on a Redmi Note 11 with
 * the client's exact log.
 *
 * The guard rejects such a request with a `NotReadableError` instead, so the
 * live camera is never taken away. Audio-only requests pass through. Each
 * rejection is reported to the room's diagnostics (`errors`). Turn it off with
 * `registerGlobals({ cameraGuard: false })`.
 */

import { gravixLog } from "./sdkLogs.js";
/** Rooms whose effect camera is open now (one entry per open camera). */
const openEffectCameras = new Map();
const blockedListeners = new Set();
let enabled = true;

/** @internal GravixRoomCamera: its effect camera is open (true) or closed (false). */
export function gravixMarkEffectCamera(owner, room, open) {
  if (open) openEffectCameras.set(owner, {
    room
  });else openEffectCameras.delete(owner);
}

/** Whether a Gravix effect camera holds the device camera now. */
export function gravixEffectCameraOpen() {
  return openEffectCameras.size > 0;
}

/** @internal diagnostics: called with the room of each open effect camera on a block. */
export function onGravixCameraGuardBlocked(fn) {
  blockedListeners.add(fn);
  return () => blockedListeners.delete(fn);
}

/** Turns the guard on or off (default on). */
export function gravixSetCameraGuard(on) {
  enabled = on;
  if (on) installGravixCameraGuard();
}

/** Pure decision: block a request for video while an effect camera is open. */
export function gravixCameraGuardBlocks(constraints, effectCameraOpen, on = true) {
  if (!on || !effectCameraOpen) return false;
  const video = constraints?.video;
  return video !== undefined && video !== false && video !== null;
}
export const GRAVIX_CAMERA_GUARD_MESSAGE = 'Camera request refused: GravixRoomCamera is live with an effect (beauty) camera, and a second camera request would take the camera away from the live. Use the GravixRoomCamera (its published camera track, switchCamera(), setCameraEnabled()) instead of getUserMedia({ video }), or turn this off with registerGlobals({ cameraGuard: false }).';

/** Wraps one getUserMedia holder. Idempotent. */
function guard(target) {
  const inner = target?.getUserMedia;
  if (!target || typeof inner !== 'function') return false;
  if (inner.__gravixCameraGuard) return true;
  const wrapped = Object.assign(async c => {
    if (gravixCameraGuardBlocks(c, gravixEffectCameraOpen(), enabled)) {
      gravixLog('warn', `[GravixCamera] ${GRAVIX_CAMERA_GUARD_MESSAGE}`);
      for (const {
        room
      } of openEffectCameras.values()) {
        blockedListeners.forEach(fn => {
          try {
            fn(room);
          } catch {
            // a listener must never break the guard
          }
        });
      }
      const err = new Error(GRAVIX_CAMERA_GUARD_MESSAGE);
      err.name = 'NotReadableError';
      throw err;
    }
    return inner.call(target, c);
  }, {
    __gravixCameraGuard: true
  });
  target.getUserMedia = wrapped;
  return true;
}

/**
 * Wraps `navigator.mediaDevices.getUserMedia` (outermost) and
 * react-native-webrtc's own `mediaDevices.getUserMedia` (apps that import it
 * directly). Idempotent. Returns whether the navigator one is installed.
 */
export function installGravixCameraGuard() {
  try {
    guard(require('react-native-webrtc')?.mediaDevices);
  } catch {
    // not in this environment
  }
  return guard(globalThis.navigator?.mediaDevices);
}

/** @internal tests: forget every open mark. */
export function gravixResetCameraGuardForTesting() {
  openEffectCameras.clear();
  enabled = true;
}
//# sourceMappingURL=cameraGuard.js.map