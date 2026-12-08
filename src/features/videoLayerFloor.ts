// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { gravixLogAllows } from './sdkLogs';

/**
 * Video layer floor (0.7.1, Android simulcast).
 *
 * Seen in a client log (RN 0.7.0, H.264 simulcast 540p @1.5 Mbps + 180p
 * @160 kbps, host far from the region, RTT 150-280 ms): the send estimate sat
 * at 220-370 kbps for ~2 min with 0 loss and the encoder sent only the 180p
 * layer. libwebrtc turns a simulcast layer on only when the estimate covers
 * the lower layers' targets plus that layer's MIN bitrate (its simulcast
 * table: 960x540 min ~350 kbps, 1280x720 ~600 kbps). With only the 180p layer
 * flowing (~150 kbps) the sender is application-limited, the estimator does not
 * grow far past what is sent, and the top layer never starts. The single
 * stream of 0.6.x always filled the estimate and ramped.
 *
 * The floor lowers the top encoding's `minBitrate` (RTCRtpSender.setParameters)
 * after every camera publish, so the top layer starts at a low rate, sends,
 * and the estimate can grow. Applied on each (re)publish; one `[GravixVideo]`
 * step line per publish (info, hidden in release builds like every SDK line).
 *
 * Rollback: `registerGlobals({ videoLayerFloor: false })` or at run time
 * `gravixVideoLayerFloor.config.enabled = false` (next publish).
 */

export interface VideoLayerFloorConfig {
  /** Default true (Android). */
  enabled: boolean;
  /** minBitrate (bps) of the top (highest resolution) encoding. Default 150 000. */
  topMinBps: number;
  /**
   * minBitrate (bps) of the middle encoding with 3 layers. 0 (default) = left
   * as libwebrtc sets it (360p min is already ~150 kbps).
   */
  midMinBps: number;
}

export const DEFAULT_VIDEO_LAYER_FLOOR: VideoLayerFloorConfig = {
  enabled: true,
  topMinBps: 150_000,
  midMinBps: 0,
};

type Encoding = Record<string, unknown> & {
  minBitrate?: number | null;
  maxBitrate?: number | null;
  scaleResolutionDownBy?: number | null;
  rid?: string;
};

export interface FloorSenderLike {
  getParameters(): { encodings?: Encoding[] } & Record<string, unknown>;
  setParameters(p: unknown): Promise<void>;
}

export type VideoLayerFloorEvent =
  | {
      type: 'applied';
      topMinBps: number;
      midMinBps?: number;
      /** minBitrate read back from the sender after setParameters. */
      readBackTopMinBps?: number;
      layers: number;
    }
  | { type: 'skipped'; reason: string }
  | { type: 'failed'; error: string };

/** Index of the highest-resolution encoding (smallest scale, else largest maxBitrate, else last). */
export function topEncodingIndex(encodings: Encoding[]): number {
  let best = -1;
  let bestScale = Infinity;
  encodings.forEach((e, i) => {
    const s = Number(e.scaleResolutionDownBy);
    if (Number.isFinite(s) && s > 0 && s < bestScale) {
      bestScale = s;
      best = i;
    }
  });
  if (best >= 0) return best;
  let bestMax = -1;
  encodings.forEach((e, i) => {
    const m = Number(e.maxBitrate);
    if (Number.isFinite(m) && m > bestMax) {
      bestMax = m;
      best = i;
    }
  });
  return best >= 0 ? best : encodings.length - 1;
}

/** A floor clamped under the encoding's maxBitrate (it must stay below it). */
function clampFloor(floor: number, e: Encoding): number {
  const max = Number(e.maxBitrate);
  if (Number.isFinite(max) && max > 0 && floor >= max)
    return Math.floor(max / 2);
  return Math.round(floor);
}

/**
 * Applies [cfg]'s floor on [sender]. Sends back the whole encodings array
 * from getParameters() with only `minBitrate` changed. Throws on a
 * setParameters error. `null` = nothing to do (single stream / disabled).
 */
export async function applyVideoLayerFloor(
  sender: FloorSenderLike,
  cfg: VideoLayerFloorConfig
): Promise<VideoLayerFloorEvent> {
  if (!cfg.enabled || !(cfg.topMinBps > 0))
    return { type: 'skipped', reason: 'disabled' };
  const params = sender.getParameters();
  const encs = params.encodings ?? [];
  if (encs.length < 2) return { type: 'skipped', reason: 'single-layer' };
  const top = topEncodingIndex(encs);
  const topMin = clampFloor(cfg.topMinBps, encs[top]!);
  encs[top]!.minBitrate = topMin;
  let midMin: number | undefined;
  if (cfg.midMinBps > 0 && encs.length >= 3) {
    // middle = the encoding with the median scale (layers sorted by scale)
    const order = encs
      .map((e, i) => ({ i, s: Number(e.scaleResolutionDownBy) || 1 }))
      .sort((a, b) => a.s - b.s);
    const mid = order[1]!.i;
    midMin = clampFloor(cfg.midMinBps, encs[mid]!);
    encs[mid]!.minBitrate = midMin;
  }
  await sender.setParameters(params);
  let readBack: number | undefined;
  try {
    const after = sender.getParameters().encodings ?? [];
    const v = Number(after[topEncodingIndex(after)]?.minBitrate);
    if (Number.isFinite(v)) readBack = v;
  } catch {
    // read-back is for the log only
  }
  return {
    type: 'applied',
    topMinBps: topMin,
    midMinBps: midMin,
    readBackTopMinBps: readBack,
    layers: encs.length,
  };
}

interface PublicationLike {
  kind?: string;
  source?: string;
  track?: { sender?: FloorSenderLike };
}

const listeners = new Set<(e: VideoLayerFloorEvent) => void>();

function emitEvent(e: VideoLayerFloorEvent): void {
  if (gravixLogAllows('info')) {
    if (e.type === 'applied') {
      const k = (v: number) => `${Math.round(v / 1000)}k`;
      console.info(
        `[GravixVideo] layerFloor top=${k(e.topMinBps)}` +
          (e.midMinBps !== undefined ? ` mid=${k(e.midMinBps)}` : '') +
          ` layers=${e.layers} applied` +
          (e.readBackTopMinBps !== undefined
            ? ` readBack=${k(e.readBackTopMinBps)}`
            : '')
      );
    } else if (e.type === 'failed') {
      console.info(`[GravixVideo] layerFloor failed cause=${e.error}`);
    }
  }
  listeners.forEach((fn) => {
    try {
      fn(e);
    } catch {
      // a listener must not break the floor
    }
  });
}

/** How long after a publish the floor is checked again (a late setParameters). */
const RECHECK_MS = 3000;

export const gravixVideoLayerFloor = {
  config: { ...DEFAULT_VIDEO_LAYER_FLOOR } as VideoLayerFloorConfig,

  /** applied / skipped / failed, one per camera publish. Returns an unsubscribe. */
  onEvent(fn: (e: VideoLayerFloorEvent) => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** @internal replaceable in tests */
  recheckMs: RECHECK_MS,

  /** Applies the floor to one camera sender (retries once after a failure). */
  async apply(sender: FloorSenderLike): Promise<VideoLayerFloorEvent> {
    const cfg = this.config;
    let ev: VideoLayerFloorEvent;
    try {
      ev = await applyVideoLayerFloor(sender, cfg);
    } catch {
      // the sender may not be ready right at the publish event: once more
      await new Promise<void>((r) => setTimeout(r, 500));
      try {
        ev = await applyVideoLayerFloor(sender, cfg);
      } catch (e2) {
        ev = { type: 'failed', error: String((e2 as Error)?.message ?? e2) };
      }
    }
    if (ev.type !== 'skipped' || ev.reason !== 'disabled') emitEvent(ev);
    if (ev.type === 'applied' && this.recheckMs > 0) {
      setTimeout(() => {
        this.recheck(sender).catch(() => {});
      }, this.recheckMs);
    }
    return ev;
  },

  /** Re-applies silently when a later setParameters dropped the floor. @internal */
  async recheck(sender: FloorSenderLike): Promise<boolean> {
    if (!this.config.enabled) return false;
    const encs = sender.getParameters().encodings ?? [];
    if (encs.length < 2) return false;
    const v = Number(encs[topEncodingIndex(encs)]?.minBitrate);
    if (Number.isFinite(v) && v > 0 && v <= this.config.topMinBps) return false;
    await applyVideoLayerFloor(sender, this.config);
    return true;
  },

  /** Room event tap. Never throws. */
  onRoomEvent(event: string, args: unknown[]): void {
    if (!this.config.enabled || event !== 'localTrackPublished') return;
    const pub = args[0] as PublicationLike | undefined;
    if (pub?.kind !== 'video' || pub.source !== 'camera') return;
    const sender = pub.track?.sender;
    if (!sender || typeof sender.setParameters !== 'function') return;
    this.apply(sender).catch(() => {});
  },
};

const TAPPED = '__gravixVideoLayerFloor';

/** Taps [RoomClass]'s `emit` for {@link gravixVideoLayerFloor}. Idempotent. */
export function installVideoLayerFloor(RoomClass: unknown): boolean {
  const proto = (RoomClass as { prototype?: Record<string, unknown> })
    ?.prototype;
  if (!proto || typeof proto.emit !== 'function' || proto[TAPPED]) return false;
  const original = proto.emit as (...a: unknown[]) => boolean;
  proto.emit = function (this: unknown, event: string, ...args: unknown[]) {
    const r = original.call(this, event, ...args);
    try {
      gravixVideoLayerFloor.onRoomEvent(event, args);
    } catch {
      // never break the room's event flow
    }
    return r;
  };
  Object.defineProperty(proto, TAPPED, { value: true });
  return true;
}
