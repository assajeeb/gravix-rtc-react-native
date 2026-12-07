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

import { gravixLog } from './sdkLogs';

type Gum = ((c: unknown) => Promise<unknown>) & { __gravixCameraGuard?: true };

/** Rooms whose effect camera is open now (one entry per open camera). */
const openEffectCameras = new Map<object, { room: unknown }>();
const blockedListeners = new Set<(room: unknown) => void>();

let enabled = true;

/** @internal GravixRoomCamera: its effect camera is open (true) or closed (false). */
export function gravixMarkEffectCamera(
  owner: object,
  room: unknown,
  open: boolean
): void {
  if (open) openEffectCameras.set(owner, { room });
  else openEffectCameras.delete(owner);
}

/** Whether a Gravix effect camera holds the device camera now. */
export function gravixEffectCameraOpen(): boolean {
  return openEffectCameras.size > 0;
}

/** @internal diagnostics: called with the room of each open effect camera on a block. */
export function onGravixCameraGuardBlocked(
  fn: (room: unknown) => void
): () => void {
  blockedListeners.add(fn);
  return () => blockedListeners.delete(fn);
}

/** Turns the guard on or off (default on). */
export function gravixSetCameraGuard(on: boolean): void {
  enabled = on;
  if (on) installGravixCameraGuard();
}

/** Pure decision: block a request for video while an effect camera is open. */
export function gravixCameraGuardBlocks(
  constraints: unknown,
  effectCameraOpen: boolean,
  on: boolean = true
): boolean {
  if (!on || !effectCameraOpen) return false;
  const video = (constraints as { video?: unknown } | null | undefined)?.video;
  return video !== undefined && video !== false && video !== null;
}

export const GRAVIX_CAMERA_GUARD_MESSAGE =
  'Camera request refused: GravixRoomCamera is live with an effect (beauty) camera, and a second camera request would take the camera away from the live. Use the GravixRoomCamera (its published camera track, switchCamera(), setCameraEnabled()) instead of getUserMedia({ video }), or turn this off with registerGlobals({ cameraGuard: false }).';

/** Wraps one getUserMedia holder. Idempotent. */
function guard(target: { getUserMedia?: Gum } | undefined): boolean {
  const inner = target?.getUserMedia;
  if (!target || typeof inner !== 'function') return false;
  if (inner.__gravixCameraGuard) return true;
  const wrapped: Gum = Object.assign(
    async (c: unknown) => {
      if (gravixCameraGuardBlocks(c, gravixEffectCameraOpen(), enabled)) {
        gravixLog('warn', `[GravixCamera] ${GRAVIX_CAMERA_GUARD_MESSAGE}`);
        for (const { room } of openEffectCameras.values()) {
          blockedListeners.forEach((fn) => {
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
    },
    { __gravixCameraGuard: true as const }
  );
  target.getUserMedia = wrapped;
  return true;
}

/**
 * Wraps `navigator.mediaDevices.getUserMedia` (outermost) and
 * react-native-webrtc's own `mediaDevices.getUserMedia` (apps that import it
 * directly). Idempotent. Returns whether the navigator one is installed.
 */
export function installGravixCameraGuard(): boolean {
  try {
    guard(require('react-native-webrtc')?.mediaDevices);
  } catch {
    // not in this environment
  }
  return guard(
    (globalThis as { navigator?: { mediaDevices?: { getUserMedia?: Gum } } })
      .navigator?.mediaDevices
  );
}

/** @internal tests: forget every open mark. */
export function gravixResetCameraGuardForTesting(): void {
  openEffectCameras.clear();
  enabled = true;
}
