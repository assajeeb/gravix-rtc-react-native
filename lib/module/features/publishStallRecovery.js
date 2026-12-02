"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Camera publish stuck at the lowest layer (the "180p stall").
 *
 * Measured on a Redmi (Wi-Fi, 2026-12-01/02, ~1/3 of joins): for the first
 * second of a join the uplink delivers ~190 kbps, so GoogCC's start probe
 * (sent at 0.9/1.8 Mbps) is measured at ~190 kbps and the estimate drops there.
 * The link then speeds up to ~2 Mbps, but the sender is app-limited at 180p
 * (~110 kbps), the estimate can only grow to ~1.5x what is sent, and the probe
 * controller refuses to probe ("Not sending probe in bandwidth limited state").
 * Video stays at 180p for the whole call. Gentler start probes (longer probes,
 * repeated initial probing) still measured ~190 kbps and stalled.
 *
 * Recovery: when the camera has sent for a while with a low estimate but a
 * clean path (low RTT, no loss: the link is not what holds it back), reconnect,
 * which starts a fresh estimator on the now fast link. At most `maxRecoveries`
 * (default 2) per room. On a link that really is slow this costs up to two
 * reconnects (~2.5 s each) and the call goes on at the same quality. Rollback: `registerGlobals({ publishStallRecovery: false })`.
 */

export const DEFAULT_STALL_RECOVERY = {
  enabled: true,
  mode: 'full-reconnect',
  lowAvailBps: 400_000,
  maxRttS: 0.3,
  maxLoss: 0.02,
  minWantedBps: 500_000,
  samplesToAct: 5,
  intervalMs: 1000,
  graceMs: 3000,
  watchMs: 45_000,
  maxRecoveries: 2
};
/** One sample says "stuck low on a clean path". Unknown values never count as stuck. */
export function isStalledSample(s, cfg = DEFAULT_STALL_RECOVERY) {
  if (s.availBps === undefined || s.rttS === undefined) return false;
  if (s.wantedBps < cfg.minWantedBps) return false;
  if (s.availBps >= cfg.lowAvailBps) return false;
  if (s.rttS > cfg.maxRttS) return false;
  if ((s.maxLoss ?? 0) > cfg.maxLoss) return false;
  return true;
}
/**
 * Reads one {@link StallSample} from a video RTCRtpSender. Loss counts only for
 * layers that sent since the previous sample (`prevBytes`, updated here): a
 * paused layer keeps its last receiver report, often the start-up burst's loss.
 */
export async function sampleSender(sender, prevBytes = new Map()) {
  const rep = await sender.getStats();
  let pair;
  const sending = new Set();
  const losses = [];
  rep.forEach(r => {
    if (r.type === 'outbound-rtp' && r.kind === 'video') {
      const id = String(r.id);
      const b = Number(r.bytesSent ?? 0);
      const before = prevBytes.get(id);
      if (before !== undefined && b > before) sending.add(id);
      prevBytes.set(id, b);
    } else if (r.type === 'remote-inbound-rtp' && r.kind === 'video') {
      const l = Number(r.fractionLost);
      if (Number.isFinite(l)) losses.push({
        localId: r.localId,
        loss: l
      });
    } else if (r.type === 'candidate-pair' && (r.nominated || r.state === 'succeeded') && (!pair || r.nominated)) {
      pair = r;
    }
  });
  let maxLoss;
  for (const {
    localId,
    loss
  } of losses) {
    if (localId !== undefined && !sending.has(String(localId))) continue;
    maxLoss = Math.max(maxLoss ?? 0, loss);
  }
  let wantedBps = 0;
  for (const e of sender.getParameters().encodings ?? []) {
    if (e.active === false) continue;
    const m = Number(e.maxBitrate);
    if (Number.isFinite(m)) wantedBps += m;
  }
  const avail = Number(pair?.availableOutgoingBitrate);
  const rtt = Number(pair?.currentRoundTripTime);
  return {
    availBps: Number.isFinite(avail) ? avail : undefined,
    rttS: Number.isFinite(rtt) ? rtt : undefined,
    maxLoss,
    wantedBps
  };
}
const listeners = new Set();
const recoveries = new WeakMap();
const watching = new WeakSet();
function emit(e) {
  const rest = {
    ...e
  };
  delete rest.room;
  console.info('[gravix] publish stall recovery', JSON.stringify(rest));
  listeners.forEach(fn => {
    try {
      fn(e);
    } catch {
      // a listener must not break the watcher
    }
  });
}
export const gravixPublishStallRecovery = {
  config: {
    ...DEFAULT_STALL_RECOVERY
  },
  /** Events (watch / stalled / recover / stop), for app logs. Returns an unsubscribe. */
  onEvent(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** Room event tap (installed with the other room hooks). Never throws. */
  onRoomEvent(room, event, args) {
    if (!this.config.enabled || event !== 'localTrackPublished') return;
    const pub = args[0];
    if (pub?.kind !== 'video' || pub.source !== 'camera') return;
    if (watching.has(room)) return;
    if ((recoveries.get(room) ?? 0) >= this.config.maxRecoveries) return;
    const sender = pub.track?.sender;
    if (!sender) return;
    this.watch(room, sender).catch(() => {});
  },
  /** @internal exported for tests */
  async watch(room, sender, sleep = ms => new Promise(r => setTimeout(r, ms))) {
    const cfg = this.config;
    const key = room;
    watching.add(key);
    emit({
      type: 'watch',
      room
    });
    const start = Date.now();
    let count = 0;
    const prevBytes = new Map();
    try {
      await sleep(cfg.graceMs);
      while (Date.now() - start < cfg.watchMs) {
        if (!cfg.enabled) {
          emit({
            type: 'stop',
            room,
            reason: 'disabled'
          });
          return;
        }
        if (room.state && room.state !== 'connected') {
          emit({
            type: 'stop',
            room,
            reason: `room ${room.state}`
          });
          return;
        }
        let s;
        try {
          s = await sampleSender(sender, prevBytes);
        } catch (e) {
          emit({
            type: 'stop',
            room,
            reason: `stats: ${String(e)}`
          });
          return;
        }
        if (isStalledSample(s, cfg)) {
          count += 1;
          emit({
            type: 'stalled',
            room,
            sample: s,
            count
          });
          if (count >= cfg.samplesToAct) {
            recoveries.set(key, (recoveries.get(key) ?? 0) + 1);
            if (typeof room.simulateScenario !== 'function') {
              emit({
                type: 'recover_failed',
                room,
                error: 'no reconnect'
              });
              return;
            }
            emit({
              type: 'recover',
              room,
              mode: cfg.mode
            });
            try {
              await room.simulateScenario(cfg.mode);
            } catch (e) {
              emit({
                type: 'recover_failed',
                room,
                error: String(e)
              });
            }
            return;
          }
        } else {
          count = 0;
        }
        await sleep(cfg.intervalMs);
      }
      emit({
        type: 'stop',
        room,
        reason: 'watch window over'
      });
    } finally {
      watching.delete(key);
    }
  }
};
const TAPPED = '__gravixStallRecovery';

/** Taps [RoomClass]'s `emit` for {@link gravixPublishStallRecovery}. Idempotent. */
export function installPublishStallRecovery(RoomClass) {
  const proto = RoomClass?.prototype;
  if (!proto || typeof proto.emit !== 'function' || proto[TAPPED]) return false;
  const original = proto.emit;
  proto.emit = function (event, ...args) {
    const r = original.call(this, event, ...args);
    try {
      gravixPublishStallRecovery.onRoomEvent(this, event, args);
    } catch {
      // never break the room's event flow
    }
    return r;
  };
  Object.defineProperty(proto, TAPPED, {
    value: true
  });
  return true;
}
//# sourceMappingURL=publishStallRecovery.js.map