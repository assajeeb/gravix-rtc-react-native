// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { asMap, gravixAndroidAudioBridge } from '../android/nativeAudio';

/**
 * Camera publish stuck at the lowest layer (the "180p stall").
 *
 * Measured on a Redmi (Wi-Fi, 2026-12-01..03, 1/3 to 7/8 of joins): the
 * media flow of a stuck join carries only ~190 kbps. The start probe leaves in
 * 11-17 ms but reaches the SFU spread at ~190 kbps, its feedback comes ~1 s
 * late, and the start burst queues (RTT 0.7-3.7 s in the first 6 s; clean
 * joins 0.06-0.17 s). Holding 600 kbps on such a flow for 4 s (2026-12-03)
 * pushed RTT to 7-9 s and the estimate to 30 kbps: the estimate is right and
 * the cap lasts, it is not a probe-controller artefact. Gateway pings during
 * stuck joins stayed at 2-100 ms, so the cap belongs to this connection, not to
 * the link. It is not per 5-tuple: an ICE restart (new local and SFU ports) kept
 * it in 0 of 3 runs, and adding a re-seed of the estimator recovered 2 of 4. A new
 * peer connection (full reconnect) gets the full ~2 Mbps every time. Where it sits
 * (the phone's sender or the SFU's receive side for this peer connection) is
 * open. Re-seeding only the estimator on the same flow (setBitrate start)
 * changed nothing.
 *
 * Recovery: when the camera has sent for a while with a low estimate but a
 * clean path (low RTT, no loss), reconnect: a new connection is a new flow,
 * with a fresh estimator. At most `maxRecoveries`
 * (default 2) per room. On a link that really is slow this costs up to two
 * reconnects (~2.5 s each) and the call goes on at the same quality. Rollback: `registerGlobals({ publishStallRecovery: false })`.
 *
 * `iceRestartFirst` (off by default, 2026-12-03): the first action is an ICE
 * restart instead (new candidates, so new local ports = a new flow, and the
 * route change resets the estimator), with no rejoin and no republish. When the
 * stall is still there after `graceMs` + `samplesToAct` samples, the full
 * reconnect follows. One ICE restart per room. Measured 2026-12-03: the
 * restart moves to a new 5-tuple, but WebRTC does not count a port change as a
 * route change, so the estimate stays at the stuck value; `iceRestartStartBps`
 * then re-seeds the estimator on the new flow (PeerConnection.setBitrate start).
 */

export type StallRecoveryMode = 'full-reconnect' | 'resume-reconnect';
export type StallRecoveryAction = StallRecoveryMode | 'ice-restart';

export interface StallRecoveryConfig {
  enabled: boolean;
  mode: StallRecoveryMode;
  /** Estimate below this counts as low (bps). */
  lowAvailBps: number;
  /** RTT at or below this counts as clean (s). */
  maxRttS: number;
  /** Loss fraction at or below this counts as clean. */
  maxLoss: number;
  /** Only when the encodings could use at least this much (bps). */
  minWantedBps: number;
  /** Consecutive stalled samples before acting. */
  samplesToAct: number;
  /** Sampling interval (ms). */
  intervalMs: number;
  /** Ignore the first part of a publish (ms): start-up is noisy. */
  graceMs: number;
  /** Stop watching after this long from publish (ms). */
  watchMs: number;
  /**
   * Reconnects per room. The slow first second can hit the fresh connection
   * too (seen 1 of 3 on the Redmi), so a second try is allowed by default.
   */
  maxRecoveries: number;
  /** Try one ICE restart (same connection, new flow) before `mode`. Default false. */
  iceRestartFirst: boolean;
  /** After the ICE restart, re-seed the send estimate at this start rate (bps); 0 = no. */
  iceRestartStartBps: number;
}

export const DEFAULT_STALL_RECOVERY: StallRecoveryConfig = {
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
  maxRecoveries: 2,
  iceRestartFirst: false,
  iceRestartStartBps: 1_000_000,
};

export interface StallSample {
  /** candidate-pair availableOutgoingBitrate (bps), if known. */
  availBps?: number;
  /** candidate-pair currentRoundTripTime (s), if known. */
  rttS?: number;
  /** Highest remote-inbound fractionLost over the video layers. */
  maxLoss?: number;
  /** Sum of the active encodings' maxBitrate (bps). */
  wantedBps: number;
}

/** One sample says "stuck low on a clean path". Unknown values never count as stuck. */
export function isStalledSample(
  s: StallSample,
  cfg: StallRecoveryConfig = DEFAULT_STALL_RECOVERY
): boolean {
  if (s.availBps === undefined || s.rttS === undefined) return false;
  if (s.wantedBps < cfg.minWantedBps) return false;
  if (s.availBps >= cfg.lowAvailBps) return false;
  if (s.rttS > cfg.maxRttS) return false;
  if ((s.maxLoss ?? 0) > cfg.maxLoss) return false;
  return true;
}

type StatsReport = { forEach(fn: (r: Record<string, unknown>) => void): void };
interface SenderLike {
  /** react-native-webrtc: the owning peer connection. */
  _peerConnectionId?: number;
  getStats(): Promise<StatsReport>;
  getParameters(): { encodings?: Array<Record<string, unknown>> };
}

/**
 * Reads one {@link StallSample} from a video RTCRtpSender. Loss counts only for
 * layers that sent since the previous sample (`prevBytes`, updated here): a
 * paused layer keeps its last receiver report, often the start-up burst's loss.
 */
export async function sampleSender(
  sender: SenderLike,
  prevBytes: Map<string, number> = new Map()
): Promise<StallSample> {
  const rep = await sender.getStats();
  let pair: Record<string, unknown> | undefined;
  const sending = new Set<string>();
  const losses: Array<{ localId: unknown; loss: number }> = [];
  rep.forEach((r) => {
    if (r.type === 'outbound-rtp' && r.kind === 'video') {
      const id = String(r.id);
      const b = Number(r.bytesSent ?? 0);
      const before = prevBytes.get(id);
      if (before !== undefined && b > before) sending.add(id);
      prevBytes.set(id, b);
    } else if (r.type === 'remote-inbound-rtp' && r.kind === 'video') {
      const l = Number(r.fractionLost);
      if (Number.isFinite(l)) losses.push({ localId: r.localId, loss: l });
    } else if (
      r.type === 'candidate-pair' &&
      (r.nominated || r.state === 'succeeded') &&
      (!pair || r.nominated)
    ) {
      pair = r;
    }
  });
  let maxLoss: number | undefined;
  for (const { localId, loss } of losses) {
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
    wantedBps,
  };
}

export type StallRecoveryEvent =
  | { type: 'watch'; room: unknown }
  | { type: 'stalled'; room: unknown; sample: StallSample; count: number }
  | { type: 'recover'; room: unknown; mode: StallRecoveryAction }
  | { type: 'recover_failed'; room: unknown; error: string }
  | { type: 'reseed'; room: unknown; ok: boolean; error?: string }
  | { type: 'stop'; room: unknown; reason: string };

interface RoomLike {
  state?: string;
  simulateScenario?(scenario: string): Promise<void>;
  /** gravix-rtc internals: an ICE restart of the publisher (and subscriber) transport. */
  engine?: { pcManager?: { triggerIceRestart?(): Promise<void> } };
}

interface PublicationLike {
  kind?: string;
  source?: string;
  track?: { sender?: SenderLike };
}

const listeners = new Set<(e: StallRecoveryEvent) => void>();
const recoveries = new WeakMap<object, number>();
const watching = new WeakSet<object>();
const iceRestarted = new WeakSet<object>();

function emit(e: StallRecoveryEvent): void {
  const rest: Record<string, unknown> = { ...e };
  delete rest.room;
  console.info('[gravix] publish stall recovery', JSON.stringify(rest));
  listeners.forEach((fn) => {
    try {
      fn(e);
    } catch {
      // a listener must not break the watcher
    }
  });
}

export const gravixPublishStallRecovery = {
  config: { ...DEFAULT_STALL_RECOVERY } as StallRecoveryConfig,

  /** Events (watch / stalled / recover / stop), for app logs. Returns an unsubscribe. */
  onEvent(fn: (e: StallRecoveryEvent) => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /**
   * Re-seeds the send estimate of [sender]'s peer connection (Android native
   * `reseedSendBitrate`). @internal replaceable in tests.
   */
  async reseed(sender: SenderLike, startBps: number): Promise<boolean> {
    const b = gravixAndroidAudioBridge();
    if (!b || sender._peerConnectionId === undefined) return false;
    const r = asMap(
      await b.call('reseedSendBitrate', {
        pcId: sender._peerConnectionId,
        startBps,
      })
    );
    return r?.ok === true;
  },

  /** Room event tap (installed with the other room hooks). Never throws. */
  onRoomEvent(room: RoomLike, event: string, args: unknown[]): void {
    if (!this.config.enabled || event !== 'localTrackPublished') return;
    const pub = args[0] as PublicationLike | undefined;
    if (pub?.kind !== 'video' || pub.source !== 'camera') return;
    if (watching.has(room as object)) return;
    if ((recoveries.get(room as object) ?? 0) >= this.config.maxRecoveries)
      return;
    const sender = pub.track?.sender;
    if (!sender) return;
    this.watch(room, sender).catch(() => {});
  },

  /** @internal exported for tests */
  async watch(
    room: RoomLike,
    sender: SenderLike,
    sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms))
  ): Promise<void> {
    const cfg = this.config;
    const key = room as object;
    watching.add(key);
    emit({ type: 'watch', room });
    const start = Date.now();
    let count = 0;
    const prevBytes = new Map<string, number>();
    try {
      await sleep(cfg.graceMs);
      while (Date.now() - start < cfg.watchMs) {
        if (!cfg.enabled) {
          emit({ type: 'stop', room, reason: 'disabled' });
          return;
        }
        if (room.state && room.state !== 'connected') {
          emit({ type: 'stop', room, reason: `room ${room.state}` });
          return;
        }
        let s: StallSample;
        try {
          s = await sampleSender(sender, prevBytes);
        } catch (e) {
          emit({ type: 'stop', room, reason: `stats: ${String(e)}` });
          return;
        }
        // The stats read can span a leave or a switch-off: check again before the
        // sample counts (Fable review 2026-12-05, same fix as gravix_rtc 0.12.4).
        if (!this.config.enabled) {
          emit({ type: 'stop', room, reason: 'disabled' });
          return;
        }
        if (room.state && room.state !== 'connected') {
          emit({ type: 'stop', room, reason: `room ${room.state}` });
          return;
        }
        if (isStalledSample(s, cfg)) {
          count += 1;
          emit({ type: 'stalled', room, sample: s, count });
          if (count >= cfg.samplesToAct) {
            const pcm = room.engine?.pcManager;
            if (
              cfg.iceRestartFirst &&
              !iceRestarted.has(key) &&
              typeof pcm?.triggerIceRestart === 'function'
            ) {
              iceRestarted.add(key);
              emit({ type: 'recover', room, mode: 'ice-restart' });
              let restarted = true;
              try {
                await pcm.triggerIceRestart();
              } catch (e) {
                restarted = false;
                emit({ type: 'recover_failed', room, error: String(e) });
              }
              if (restarted && cfg.iceRestartStartBps > 0) {
                await sleep(1000); // the new pair is selected ~0.3 s after the offer
                try {
                  const r = await this.reseed(sender, cfg.iceRestartStartBps);
                  emit({ type: 'reseed', room, ok: r });
                } catch (e) {
                  emit({ type: 'reseed', room, ok: false, error: String(e) });
                }
              }
              if (restarted) {
                // watch the new flow; the full reconnect follows if it is still stuck
                count = 0;
                prevBytes.clear();
                await sleep(cfg.graceMs);
                continue;
              }
            }
            if (
              !this.config.enabled ||
              (room.state && room.state !== 'connected')
            ) {
              emit({
                type: 'stop',
                room,
                reason:
                  room.state && room.state !== 'connected'
                    ? `room ${room.state}`
                    : 'disabled',
              });
              return;
            }
            recoveries.set(key, (recoveries.get(key) ?? 0) + 1);
            if (typeof room.simulateScenario !== 'function') {
              emit({ type: 'recover_failed', room, error: 'no reconnect' });
              return;
            }
            emit({ type: 'recover', room, mode: cfg.mode });
            try {
              await room.simulateScenario(cfg.mode);
            } catch (e) {
              emit({ type: 'recover_failed', room, error: String(e) });
            }
            return;
          }
        } else {
          count = 0;
        }
        await sleep(cfg.intervalMs);
      }
      emit({ type: 'stop', room, reason: 'watch window over' });
    } finally {
      watching.delete(key);
    }
  },
};

const TAPPED = '__gravixStallRecovery';

/** Taps [RoomClass]'s `emit` for {@link gravixPublishStallRecovery}. Idempotent. */
export function installPublishStallRecovery(RoomClass: unknown): boolean {
  const proto = (RoomClass as { prototype?: Record<string, unknown> })
    ?.prototype;
  if (!proto || typeof proto.emit !== 'function' || proto[TAPPED]) return false;
  const original = proto.emit as (...a: unknown[]) => boolean;
  proto.emit = function (this: RoomLike, event: string, ...args: unknown[]) {
    const r = original.call(this, event, ...args);
    try {
      gravixPublishStallRecovery.onRoomEvent(this, event, args);
    } catch {
      // never break the room's event flow
    }
    return r;
  };
  Object.defineProperty(proto, TAPPED, { value: true });
  return true;
}
