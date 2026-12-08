"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { gravixLogAllows } from "./sdkLogs.js";
import { asMap, gravixAndroidAudioBridge } from "../android/nativeAudio.js";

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
 * with a fresh estimator. At most `maxRecoveries` per call. On a link that
 * really is slow this costs a reconnect (~2.5 s) and the call goes on at the
 * same quality. OFF by default since 0.7.1 (simulcast + the layer floor make
 * it unnecessary, and its reconnect freezes viewers); opt in with
 * `registerGlobals({ publishStallRecovery: true })` or
 * `gravixPublishStallRecovery.config.enabled = true`.
 *
 * Conservative reconnect (2026-12-06, port of gravix_rtc `publishStallConservative`,
 * owner-approved 2026-12-05): the low estimate is most likely a real per-flow
 * cap (600 kbps forced on a stuck flow took RTT to 5-9 s), and no major vendor
 * reconnects because bandwidth is low. With `conservative` (default true):
 *  - 1 full reconnect per call (0.4.0: 2). Only an accepted reconnect counts.
 *    The republish after it is watched on: an estimate still low for
 *    `samplesToAct` samples marks the call's link narrow (`cause=narrow-link`)
 *    and nothing reconnects for a stall again. The count and the mark are per
 *    call: they end when the room disconnects.
 *  - The link gate ({@link stallLinkVerdict}): the low window must be clean as
 *    a whole (median loss, median RTT, an RTT that does not rise, a send rate
 *    near the estimate). A window that fails is skipped (`cause=lossy-link` /
 *    `cause=encoder-limited`) and the watch goes on.
 * Rollback to the 0.4.0 decisions (2 reconnects, each sample checked on its
 * own, a try counted before it runs; the camera checks and the per-call reset
 * stay on):
 * `registerGlobals({ publishStallRecovery: { conservative: false } })`.
 *
 * `iceRestartFirst` (off by default, 2026-12-03): the first action is an ICE
 * restart instead (new candidates, so new local ports = a new flow, and the
 * route change resets the estimator), with no rejoin and no republish. When the
 * stall is still there after `graceMs` + `samplesToAct` samples, the full
 * reconnect follows. One ICE restart per call. Measured 2026-12-03: the
 * restart moves to a new 5-tuple, but WebRTC does not count a port change as a
 * route change, so the estimate stays at the stuck value; `iceRestartStartBps`
 * then re-seeds the estimator on the new flow (PeerConnection.setBitrate start).
 */

export const DEFAULT_STALL_RECOVERY = {
  // 0.7.1: off by default (opt-in). The full reconnect resets the send
  // estimate and freezes viewers; with simulcast + the layer floor
  // (videoLayerFloor.ts) it is not needed.
  enabled: false,
  mode: 'full-reconnect',
  lowAvailBps: 400_000,
  maxRttS: 0.3,
  maxLoss: 0.02,
  minWantedBps: 500_000,
  samplesToAct: 5,
  intervalMs: 1000,
  graceMs: 3000,
  watchMs: 45_000,
  cameraChecks: true,
  conservative: true,
  rttRiseFactor: 1.5,
  rttRiseSlackS: 0.05,
  minSendRatio: 0.5,
  idleSendBps: 150_000,
  iceRestartFirst: false,
  iceRestartStartBps: 1_000_000
};

/** Reconnects per call when `maxRecoveries` is unset: conservative, and 0.4.0. */
const CONSERVATIVE_MAX_RECOVERIES = 1;
const LEGACY_MAX_RECOVERIES = 2;

/**
 * The cap and the gate [cfg] stands for. `conservative: false` is the 0.4.0
 * behaviour: no link gate, and 2 reconnects unless `maxRecoveries` is set.
 */
export function stallRecoveryLimits(cfg) {
  return {
    maxRecoveries: cfg.maxRecoveries ?? (cfg.conservative ? CONSERVATIVE_MAX_RECOVERIES : LEGACY_MAX_RECOVERIES),
    linkGate: cfg.conservative
  };
}
/**
 * One sample says "stuck low on a clean path". Unknown values never count as
 * stuck (a missing estimate or RTT: no reconnect). [linkChecks] false (the link
 * gate is on): this sample's RTT and loss are not judged here but over the
 * whole window ({@link stallLinkVerdict}).
 */
export function isStalledSample(s, cfg = DEFAULT_STALL_RECOVERY, linkChecks = true) {
  if (s.availBps === undefined || s.rttS === undefined) return false;
  if (s.wantedBps < cfg.minWantedBps) return false;
  if (s.availBps >= cfg.lowAvailBps) return false;
  if (linkChecks && s.rttS > cfg.maxRttS) return false;
  if (linkChecks && (s.maxLoss ?? 0) > cfg.maxLoss) return false;
  return true;
}

/** One sample of a low window, as the link gate sees it. */

/**
 * `clean-link`, `lossy-link` (loss, a high RTT or a rising RTT: the link is
 * narrow or congested) or `encoder-limited` (the camera sends far less than the
 * estimate allows).
 */

function median(values) {
  if (values.length === 0) return undefined;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}
function known(values) {
  return values.filter(x => x !== undefined);
}

/**
 * The link gate: whether the low window [w] (oldest first) is a clean link,
 * where a new connection can help. All must hold:
 *  - the median `fractionLost` is at most `maxLoss`;
 *  - the median RTT is at most `maxRttS` and the last RTT at most
 *    max(`rttRiseFactor` x the lowest, the lowest + `rttRiseSlackS`);
 *  - no single sample above either limit (the 0.4.0 per-sample checks, kept);
 *  - the median send rate reaches `minSendRatio` of the median estimate,
 *    unless it is also below `idleSendBps` (an idle encoder: passes).
 * A value the stats do not carry passes its check (missing = clean), so a
 * platform without a field acts as 0.4.0 did, on the new cap.
 */
export function stallLinkVerdict(w, cfg = DEFAULT_STALL_RECOVERY) {
  const kbps = bps => `${Math.round(bps / 1000)} kbps`;
  const ms = us => `${Math.round(us / 1000)} ms`;
  const verdict = (cause, reason) => ({
    cause,
    reason,
    clean: cause === 'clean-link'
  });
  const losses = known(w.map(e => e.sample.maxLoss));
  const loss = median(losses);
  // whole microseconds: the limits compare exactly (70 vs 71 ms)
  const rtts = known(w.map(e => e.sample.rttS)).map(s => Math.round(s * 1e6));
  const rttMed = median(rtts);
  const send = median(known(w.map(e => e.sendBps)));
  const avail = median(known(w.map(e => e.sample.availBps)));
  const maxRttUs = Math.round(cfg.maxRttS * 1e6);
  const maxRttMs = Math.round(cfg.maxRttS * 1000);
  if (loss !== undefined && loss > cfg.maxLoss) {
    return verdict('lossy-link', `loss median ${loss.toFixed(3)} > ${cfg.maxLoss}`);
  }
  if (rttMed !== undefined && rttMed > maxRttUs) {
    return verdict('lossy-link', `rtt median ${ms(rttMed)} > ${maxRttMs} ms: slow path`);
  }
  // the 0.4.0 per-sample limits stay on top of the medians: one bad sample fails the window
  const worstLoss = Math.max(0, ...losses);
  if (worstLoss > cfg.maxLoss) {
    return verdict('lossy-link', `loss ${worstLoss.toFixed(3)} > ${cfg.maxLoss} in one sample`);
  }
  if (rtts.length > 0) {
    const worst = Math.max(...rtts);
    if (worst > maxRttUs) {
      return verdict('lossy-link', `rtt ${ms(worst)} > ${maxRttMs} ms in one sample: slow path`);
    }
    const low = Math.min(...rtts);
    const last = rtts[rtts.length - 1];
    const limit = Math.max(low * cfg.rttRiseFactor, low + Math.round(cfg.rttRiseSlackS * 1e6));
    if (last > limit) {
      return verdict('lossy-link', `rtt rising: last ${ms(last)} > ${ms(limit)} (max of ${cfg.rttRiseFactor} x the window minimum ${ms(low)} ` + `and +${Math.round(cfg.rttRiseSlackS * 1000)} ms)`);
    }
  }
  let ratio = `ratio=${send === undefined || avail === undefined || avail <= 0 ? '?' : (send / avail).toFixed(2)}`;
  if (send !== undefined && avail !== undefined && send < avail * cfg.minSendRatio) {
    if (send < cfg.idleSendBps) {
      // an idle or static scene sends little on any link: not evidence against the flow
      ratio = 'ratio=idle';
    } else {
      return verdict('encoder-limited', `send rate ${kbps(send)} < ${cfg.minSendRatio} x the estimate ${kbps(avail)}: the encoder is the limiter`);
    }
  }
  return verdict('clean-link', `loss median ${loss === undefined ? '?' : loss.toFixed(3)}, ` + `rtt median ${rttMed === undefined ? '?' : ms(rttMed)}, ` + `send ${send === undefined ? '?' : kbps(send)} of ${avail === undefined ? '?' : kbps(avail)}, ${ratio}`);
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
  let sentBytes;
  rep.forEach(r => {
    if (r.type === 'outbound-rtp' && r.kind === 'video') {
      const id = String(r.id);
      const b = Number(r.bytesSent ?? 0);
      if (r.bytesSent !== undefined && Number.isFinite(b)) sentBytes = (sentBytes ?? 0) + b;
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
    sentBytes,
    wantedBps
  };
}

/**
 * Why a decision was taken (`cause=...` at the end of the log line):
 * `stuck-estimate` (the reconnect), `clean-link` / `lossy-link` /
 * `encoder-limited` (the link gate), `narrow-link` (still low after the
 * reconnect), `no-stall`, `switched-off`, `room-state`,
 * `stats-read-failed`, `no-reconnect`, `reconnect-failed`, `ice-restart-failed`,
 * `camera-blocked` (muted, unpublished, not active or a region move), `stopped`
 * (a newer camera publish took over, or the call ended).
 */

const movesSeen = new WeakSet();
const movesDone = new WeakSet();

/**
 * Whether the core's move promise [m] is still running. The core clears
 * `gravixRefusalMove` only after a move that worked, so a settled promise can
 * stay there for the rest of the call: it must not block the watch.
 */
function moveRuns(m) {
  if (m == null) return false;
  const p = m;
  if (typeof m !== 'object' || typeof p.then !== 'function') return true;
  if (movesDone.has(m)) return false;
  if (!movesSeen.has(m)) {
    movesSeen.add(m);
    const done = () => movesDone.add(m);
    m.then(done, done);
  }
  return true;
}

/**
 * Why no sample counts now, or undefined when the camera should flow (port of
 * gravix_rtc's `blocked()`; "not connected" is the watch's own room-state stop).
 * A field the room or the publication does not carry never blocks.
 */
export function stallWatchBlocked(room, pub, sender) {
  if (moveRuns(room.gravixCameraOnMove) || moveRuns(room.gravixRefusalMove)) return 'a region move runs';
  if (!pub) return undefined;
  const pubs = room.localParticipant?.trackPublications;
  if (pub.trackSid !== undefined && typeof pubs?.get === 'function' && pubs.get(pub.trackSid) !== pub) return 'camera unpublished';
  if (pub.isMuted === true || pub.track?.isMuted === true) return 'camera muted';
  const t = pub.track;
  if (!t || t.sender !== sender) return 'camera not active';
  if (t.mediaStreamTrack?.readyState === 'ended' || t.mediaStreamTrack?.enabled === false) return 'camera not active';
  return undefined;
}
const listeners = new Set();
// Per call: all three are dropped when the room disconnects (`resetCall`).
const recoveries = new WeakMap();
const iceRestarted = new WeakSet();
/** Rooms whose estimate stayed low after the call's last reconnect. */
const narrow = new WeakSet();
/** The room's running watch. */
const watches = new WeakMap();
function emit(e) {
  const rest = {
    ...e
  };
  delete rest.room;
  const line = JSON.stringify(rest);
  const cause = e.cause;
  // cause= at the end, as in gravix_rtc's [GravixPubStall] lines
  // the SDK log level gates it (off in a release build); same line shape as before
  if (gravixLogAllows('info')) {
    if (cause) console.info('[gravix] publish stall recovery', line, `cause=${cause}`);else console.info('[gravix] publish stall recovery', line);
  }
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
  /**
   * Events (watch / stalled / gate / skip / still_low / recover / stop), for
   * app logs. Returns an unsubscribe.
   */
  onEvent(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /**
   * Whether [room]'s link was marked narrow in this call: the estimate stayed
   * low after the call's full reconnect, so no stall reconnect follows
   * (`conservative`).
   */
  isNarrow(room) {
    return typeof room === 'object' && room !== null && narrow.has(room);
  },
  /**
   * A new call: the reconnect count, the narrow mark and the ICE restart mark
   * of [room] are dropped and its running watch ends (gravix_rtc: a new budget
   * at each connect()). Called when the room disconnects; a full reconnect
   * emits no `disconnected`, so the budget lasts across it.
   */
  resetCall(room) {
    if (typeof room !== 'object' || room === null) return;
    recoveries.delete(room);
    narrow.delete(room);
    iceRestarted.delete(room);
    const running = watches.get(room);
    if (running) running.stopped = true;
  },
  /**
   * Re-seeds the send estimate of [sender]'s peer connection (Android native
   * `reseedSendBitrate`). @internal replaceable in tests.
   */
  async reseed(sender, startBps) {
    const b = gravixAndroidAudioBridge();
    if (!b || sender._peerConnectionId === undefined) return false;
    const r = asMap(await b.call('reseedSendBitrate', {
      pcId: sender._peerConnectionId,
      startBps
    }));
    return r?.ok === true;
  },
  /** Room event tap (installed with the other room hooks). Never throws. */
  onRoomEvent(room, event, args) {
    if (event === 'disconnected') {
      this.resetCall(room);
      return;
    }
    if (!this.config.enabled || event !== 'localTrackPublished') return;
    const pub = args[0];
    if (pub?.kind !== 'video' || pub.source !== 'camera') return;
    const limits = stallRecoveryLimits(this.config);
    const running = watches.get(room);
    if (running) {
      // 0.4.0: a publish while a watch runs is dropped
      if (!limits.linkGate) return;
      // as in gravix_rtc: a newer publish replaces the running watch
      running.stopped = true;
    }
    // 0.4.0: a capped room is not watched. Conservative: the republish after the
    // last reconnect is watched on, to tell a cured flow from a narrow link.
    if (!limits.linkGate && (recoveries.get(room) ?? 0) >= limits.maxRecoveries) return;
    const sender = pub.track?.sender;
    if (!sender) return;
    this.watch(room, sender, undefined, undefined, pub).catch(() => {});
  },
  /** @internal exported for tests */
  async watch(room, sender, sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now, pub) {
    const cfg = this.config;
    const key = room;
    const {
      maxRecoveries,
      linkGate
    } = stallRecoveryLimits(cfg);
    // the call's reconnects are used (conservative only: 0.4.0 does not watch a
    // capped room). Read at every step: the watch a republish starts can begin
    // before the reconnect that caused it is counted.
    const isCapped = () => linkGate && (recoveries.get(key) ?? 0) >= maxRecoveries;
    const token = {
      stopped: false
    };
    const before = watches.get(key);
    if (before) before.stopped = true;
    watches.set(key, token);
    emit({
      type: 'watch',
      room,
      recoveries: recoveries.get(key) ?? 0,
      maxRecoveries,
      conservative: linkGate
    });
    const stopped = () => {
      if (!token.stopped) return false;
      emit({
        type: 'stop',
        room,
        reason: 'a newer camera publish took over or the call ended',
        cause: 'stopped'
      });
      return true;
    };
    /** True when the camera should not flow now: the low count is dropped. */
    const blocked = () => {
      if (!cfg.cameraChecks) return false;
      const why = stallWatchBlocked(room, pub, sender);
      if (why === undefined) return false;
      if (count > 0) emit({
        type: 'reset',
        room,
        reason: why,
        cause: 'camera-blocked'
      });
      count = 0;
      window = [];
      lastBytes = undefined;
      return true;
    };
    const start = now();
    let count = 0;
    const prevBytes = new Map();
    let window = [];
    let lastBytes;
    let lastBytesAt = 0;
    try {
      if (linkGate && narrow.has(key)) {
        emit({
          type: 'stop',
          room,
          reason: 'the link was marked narrow in this call: no reconnect',
          cause: 'narrow-link'
        });
        return;
      }
      await sleep(cfg.graceMs);
      while (now() - start < cfg.watchMs) {
        if (stopped()) return;
        if (!cfg.enabled) {
          emit({
            type: 'stop',
            room,
            reason: 'disabled',
            cause: 'switched-off'
          });
          return;
        }
        if (room.state && room.state !== 'connected') {
          emit({
            type: 'stop',
            room,
            reason: `room ${room.state}`,
            cause: 'room-state'
          });
          return;
        }
        if (blocked()) {
          await sleep(cfg.intervalMs);
          continue;
        }
        const capped = isCapped();
        let s;
        try {
          s = await sampleSender(sender, prevBytes);
        } catch (e) {
          emit({
            type: 'stop',
            room,
            reason: `stats: ${String(e)}`,
            cause: 'stats-read-failed'
          });
          return;
        }
        // the camera's send rate since the previous sample, on this watch's clock (undefined: unknown)
        const readAt = now();
        let sendBps;
        if (s.sentBytes !== undefined && lastBytes !== undefined && s.sentBytes >= lastBytes && readAt > lastBytesAt) sendBps = (s.sentBytes - lastBytes) * 8000 / (readAt - lastBytesAt);
        lastBytes = s.sentBytes;
        lastBytesAt = readAt;
        // The stats read can span a leave, a switch-off or a mute: check again before the
        // sample counts (Fable review 2026-12-05, same fix as gravix_rtc 0.12.4).
        if (stopped()) return;
        if (!this.config.enabled) {
          emit({
            type: 'stop',
            room,
            reason: 'disabled',
            cause: 'switched-off'
          });
          return;
        }
        if (room.state && room.state !== 'connected') {
          emit({
            type: 'stop',
            room,
            reason: `room ${room.state}`,
            cause: 'room-state'
          });
          return;
        }
        if (blocked()) {
          await sleep(cfg.intervalMs);
          continue;
        }
        if (capped) {
          // Still low after the room's last reconnect: the link is narrow, not the flow.
          if (s.availBps !== undefined && s.availBps < cfg.lowAvailBps && s.wantedBps >= cfg.minWantedBps) {
            count += 1;
            emit({
              type: 'still_low',
              room,
              sample: s,
              count
            });
            if (count >= cfg.samplesToAct) {
              narrow.add(key);
              emit({
                type: 'stop',
                room,
                reason: `estimate ${Math.round(s.availBps / 1000)} kbps < ${Math.round(cfg.lowAvailBps / 1000)} kbps ` + `for ${count} samples after full reconnect ${recoveries.get(key) ?? 0}/${maxRecoveries}: ` + 'the link is narrow, no more reconnects in this call',
                cause: 'narrow-link'
              });
              return;
            }
          } else {
            count = 0;
          }
          await sleep(cfg.intervalMs);
          continue;
        }
        if (isStalledSample(s, cfg, !linkGate)) {
          count += 1;
          window.push({
            sample: s,
            sendBps
          });
          emit({
            type: 'stalled',
            room,
            sample: s,
            count,
            sendBps
          });
          if (count >= cfg.samplesToAct) {
            if (linkGate) {
              const v = stallLinkVerdict(window, cfg);
              if (v.cause !== 'clean-link') {
                // a narrow or congested link, or the encoder is the limiter: a new connection would not help
                emit({
                  type: 'skip',
                  room,
                  cause: v.cause,
                  reason: `no reconnect, estimate low for ${count} samples but ${v.reason}; watching on`
                });
                count = 0;
                window = [];
                await sleep(cfg.intervalMs);
                continue;
              }
              emit({
                type: 'gate',
                room,
                cause: 'clean-link',
                reason: v.reason
              });
            }
            const pcm = room.engine?.pcManager;
            if (cfg.iceRestartFirst && !iceRestarted.has(key) && typeof pcm?.triggerIceRestart === 'function') {
              iceRestarted.add(key);
              emit({
                type: 'recover',
                room,
                mode: 'ice-restart',
                cause: 'stuck-estimate'
              });
              let restarted = true;
              try {
                await pcm.triggerIceRestart();
              } catch (e) {
                restarted = false;
                emit({
                  type: 'recover_failed',
                  room,
                  error: String(e),
                  cause: 'ice-restart-failed'
                });
              }
              if (restarted && cfg.iceRestartStartBps > 0) {
                await sleep(1000); // the new pair is selected ~0.3 s after the offer
                try {
                  const r = await this.reseed(sender, cfg.iceRestartStartBps);
                  emit({
                    type: 'reseed',
                    room,
                    ok: r
                  });
                } catch (e) {
                  emit({
                    type: 'reseed',
                    room,
                    ok: false,
                    error: String(e)
                  });
                }
              }
              if (restarted) {
                // watch the new flow; the full reconnect follows if it is still stuck
                count = 0;
                window = [];
                prevBytes.clear();
                lastBytes = undefined;
                await sleep(cfg.graceMs);
                continue;
              }
            }
            if (!this.config.enabled || room.state && room.state !== 'connected') {
              emit({
                type: 'stop',
                room,
                reason: room.state && room.state !== 'connected' ? `room ${room.state}` : 'disabled',
                cause: room.state && room.state !== 'connected' ? 'room-state' : 'switched-off'
              });
              return;
            }
            const n = (recoveries.get(key) ?? 0) + 1;
            // 0.4.0 counted the try before it ran. Conservative: only a reconnect
            // that was accepted is counted, so a failed one does not use the call's
            // only try and the republish watch cannot mark a link narrow for it.
            if (!linkGate) recoveries.set(key, n);
            if (typeof room.simulateScenario !== 'function') {
              emit({
                type: 'recover_failed',
                room,
                error: 'no reconnect',
                cause: 'no-reconnect'
              });
              return;
            }
            emit({
              type: 'recover',
              room,
              mode: cfg.mode,
              cause: 'stuck-estimate',
              reason: `publish stall ${n}/${maxRecoveries}: estimate ${Math.round((s.availBps ?? 0) / 1000)} kbps < ` + `${Math.round(cfg.lowAvailBps / 1000)} kbps on a clean path ` + `(rtt ${Math.round((s.rttS ?? 0) * 1000)} ms) for ${count} samples`
            });
            try {
              await room.simulateScenario(cfg.mode);
            } catch (e) {
              emit({
                type: 'recover_failed',
                room,
                error: String(e),
                cause: 'reconnect-failed'
              });
              if (!linkGate) return;
              // not accepted: nothing is counted and the watch goes on (as gravix_rtc)
              count = 0;
              window = [];
              await sleep(cfg.intervalMs);
              continue;
            }
            if (linkGate) recoveries.set(key, n);
            return;
          }
        } else {
          count = 0;
          window = [];
        }
        await sleep(cfg.intervalMs);
      }
      emit({
        type: 'stop',
        room,
        reason: isCapped() ? 'watch window over, the estimate is not low after the reconnect' : 'watch window over',
        cause: 'no-stall'
      });
    } finally {
      if (watches.get(key) === token) watches.delete(key);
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