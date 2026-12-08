// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { gravixIsDebugBuild } from './sdkLogs';

/**
 * Camera-before-mic publish order (0.7.2).
 *
 * Seen in the simulator (2026-12-08, H.264 simulcast 540p + 180p, Chrome):
 * when the mic is published first and the camera seconds later, the send
 * estimate restarts near the 300 kbps start level at camera start and creeps
 * up ~40-50 kbps/s with only the 180p layer flowing; 540p arrives after
 * ~13-14 s (field, Android RN: up to ~2 min). The same path with the camera
 * published first (mic +5 s) ramped in 3-4 s (2/2). The SDK does not publish
 * the mic itself, so the order is the app's: publish the camera first, the mic
 * right after ({@link gravixPublishCameraThenMic}).
 *
 * In a debug build the SDK prints one warning per connection when the first
 * camera publish lands more than 2 s after the mic's (any time in the call: the
 * estimate restart at camera start does not depend on how long audio ran)
 * ({@link MediaOrderWatch}). Release builds print nothing.
 */

/** Mic published this long before the first camera = warn (debug builds). */
export const MIC_FIRST_WARN_MS = 2000;

/** Longest wait for the camera publish before the mic starts anyway. */
export const DEFAULT_MIC_MAX_WAIT_MS = 200;

/** Upper bound for `micMaxWaitMs`: the mic always starts < 300 ms after the camera. */
export const MAX_MIC_WAIT_MS = 250;

export const MIC_FIRST_WARNING =
  '[GravixVideo] the camera was published %ss after the microphone on this connection. ' +
  'With simulcast this can hold video at the low layer for many seconds (the send ' +
  'estimate restarts at camera start). Publish the camera first and the mic right ' +
  'after: gravixPublishCameraThenMic(...). (debug builds only)';

export interface CameraThenMicResult<C, M> {
  camera: PromiseSettledResult<C>;
  microphone: PromiseSettledResult<M>;
  /** ms from the camera start to the mic start. */
  micStartDelayMs: number;
}

/**
 * Starts [camera] (e.g. `() => roomCamera.setCameraEnabled(true)` or
 * `() => room.localParticipant.setCameraEnabled(true)`), then [microphone]
 * (e.g. `() => room.localParticipant.setMicrophoneEnabled(true)`) as soon as
 * the camera publish resolves or [micMaxWaitMs] (default 200 ms) passed,
 * whichever is first (`micMaxWaitMs` is capped at 250 ms): audio is never
 * held back more than that, and the mic
 * still starts when the camera fails. Resolves when both settled; never
 * rejects (check the settled results).
 */
export async function gravixPublishCameraThenMic<C, M>(
  camera: () => Promise<C>,
  microphone: () => Promise<M>,
  options: { micMaxWaitMs?: number } = {}
): Promise<CameraThenMicResult<C, M>> {
  const maxWait = Math.max(
    0,
    Math.min(options.micMaxWaitMs ?? DEFAULT_MIC_MAX_WAIT_MS, MAX_MIC_WAIT_MS)
  );
  const t0 = Date.now();
  let cam: Promise<C>;
  try {
    cam = Promise.resolve(camera());
  } catch (e) {
    cam = Promise.reject(e);
  }
  const camSettled = cam.then(
    () => undefined,
    () => undefined
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    camSettled,
    new Promise<void>((r) => {
      timer = setTimeout(r, maxWait);
    }),
  ]);
  if (timer !== undefined) clearTimeout(timer);
  const micStartDelayMs = Date.now() - t0;
  let mic: Promise<M>;
  try {
    mic = Promise.resolve(microphone());
  } catch (e) {
    mic = Promise.reject(e);
  }
  const [c, m] = await Promise.allSettled([cam, mic]);
  return { camera: c, microphone: m, micStartDelayMs };
}

interface PublicationLike {
  kind?: string;
  source?: string;
}

/**
 * Per-room publish-order state: one warning per connection, only for the
 * first camera publish, never during a reconnect (its republish is not an
 * app decision). Pure (time passed in) for tests.
 */
export class MediaOrderWatch {
  private micAt: number | undefined;
  private cameraSeen = false;
  private warned = false;
  private reconnecting = false;

  /** Returns the warning text to print, or null. */
  onRoomEvent(event: string, args: unknown[], now: number): string | null {
    switch (event) {
      case 'connected':
      case 'disconnected':
        this.micAt = undefined;
        this.cameraSeen = false;
        this.warned = false;
        this.reconnecting = false;
        return null;
      case 'reconnecting':
        this.reconnecting = true;
        return null;
      case 'reconnected':
        this.reconnecting = false;
        return null;
      case 'localTrackPublished':
        break;
      default:
        return null;
    }
    if (this.reconnecting) return null;
    const pub = args[0] as PublicationLike | undefined;
    if (pub?.source === 'microphone') {
      if (this.micAt === undefined) this.micAt = now;
      return null;
    }
    if (pub?.kind !== 'video' || pub.source !== 'camera') return null;
    if (this.cameraSeen) return null;
    this.cameraSeen = true;
    if (this.warned || this.micAt === undefined) return null;
    const lead = now - this.micAt;
    if (lead <= MIC_FIRST_WARN_MS) return null;
    this.warned = true;
    return MIC_FIRST_WARNING.replace('%s', (lead / 1000).toFixed(1));
  }
}

export const gravixMediaOrderWarning = {
  /** Default true; prints only in a debug build. */
  enabled: true,
};

const TAPPED = '__gravixMediaOrderWatch';
const watches = new WeakMap<object, MediaOrderWatch>();

/** Taps [RoomClass]'s `emit` for the debug-build mic-first warning. Idempotent. */
export function installMediaOrderWarning(RoomClass: unknown): boolean {
  const proto = (RoomClass as { prototype?: Record<string, unknown> })
    ?.prototype;
  if (!proto || typeof proto.emit !== 'function' || proto[TAPPED]) return false;
  const original = proto.emit as (...a: unknown[]) => boolean;
  proto.emit = function (this: object, event: string, ...args: unknown[]) {
    const r = original.call(this, event, ...args);
    try {
      if (gravixMediaOrderWarning.enabled && gravixIsDebugBuild()) {
        let w = watches.get(this);
        if (!w) {
          w = new MediaOrderWatch();
          watches.set(this, w);
        }
        const msg = w.onRoomEvent(event, args, Date.now());
        if (msg) console.warn(msg);
      }
    } catch {
      // never break the room's event flow
    }
    return r;
  };
  Object.defineProperty(proto, TAPPED, { value: true });
  return true;
}
