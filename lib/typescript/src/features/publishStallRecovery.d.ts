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
     * Full reconnects per call. Unset (default): 1, or 2 with
     * `conservative: false` (the 0.4.0 default: the slow first second can hit
     * the fresh connection too, seen 1 of 3 on the Redmi). A value set here is
     * kept in both modes. See {@link stallRecoveryLimits}.
     */
    maxRecoveries?: number;
    /**
     * No sample counts while the camera should not flow: muted, unpublished, not
     * active, or a region move runs (gravix_rtc `blocked()`). A muted camera
     * sends nothing on any link. false: the 0.4.0 behaviour. Default true.
     */
    cameraChecks: boolean;
    /**
     * 1 reconnect per call, the link gate and the narrow-link mark (see the
     * file comment). false: the 0.4.0 decisions (2 reconnects, every
     * sample checked on its own, a capped room is not watched). Default true.
     */
    conservative: boolean;
    /**
     * Link gate: the window's last RTT may be at most this multiple of the
     * window's lowest (a rising RTT is a queue: the link is full).
     */
    rttRiseFactor: number;
    /**
     * Link gate: the last RTT may always be this much (s) above the window's
     * lowest, so a small RTT (20 -> 31 ms) does not read as rising. The limit is
     * max(`rttRiseFactor` x lowest, lowest + this).
     */
    rttRiseSlackS: number;
    /**
     * Link gate: the camera's send rate (window median) must reach this part of
     * the estimate (window median), else the encoder is the limiter, not the
     * flow. The send rate is video payload only and the estimate covers the
     * whole transport, so the ratio is lenient (the stuck Redmi: ~150 of ~190 kbps).
     */
    minSendRatio: number;
    /**
     * Link gate: a send rate below `minSendRatio` of the estimate AND below this
     * (bps) is an idle encoder (a static scene), not a limiter: the send-rate
     * check passes then (`ratio=idle` in the log).
     */
    idleSendBps: number;
    /** Try one ICE restart (same connection, new flow) before `mode`. Default false. */
    iceRestartFirst: boolean;
    /** After the ICE restart, re-seed the send estimate at this start rate (bps); 0 = no. */
    iceRestartStartBps: number;
}
export declare const DEFAULT_STALL_RECOVERY: StallRecoveryConfig;
/**
 * The cap and the gate [cfg] stands for. `conservative: false` is the 0.4.0
 * behaviour: no link gate, and 2 reconnects unless `maxRecoveries` is set.
 */
export declare function stallRecoveryLimits(cfg: StallRecoveryConfig): {
    maxRecoveries: number;
    linkGate: boolean;
};
export interface StallSample {
    /** candidate-pair availableOutgoingBitrate (bps), if known. */
    availBps?: number;
    /** candidate-pair currentRoundTripTime (s), if known. */
    rttS?: number;
    /** Highest remote-inbound fractionLost over the video layers. */
    maxLoss?: number;
    /**
     * Sum of `bytesSent` over the video outbound-rtp layers (a running total;
     * the watch turns two samples into a send rate), if known.
     */
    sentBytes?: number;
    /** Sum of the active encodings' maxBitrate (bps). */
    wantedBps: number;
}
/**
 * One sample says "stuck low on a clean path". Unknown values never count as
 * stuck (a missing estimate or RTT: no reconnect). [linkChecks] false (the link
 * gate is on): this sample's RTT and loss are not judged here but over the
 * whole window ({@link stallLinkVerdict}).
 */
export declare function isStalledSample(s: StallSample, cfg?: StallRecoveryConfig, linkChecks?: boolean): boolean;
/** One sample of a low window, as the link gate sees it. */
export interface StallWindowEntry {
    sample: StallSample;
    /** The camera's send rate since the previous sample (bps), if known. */
    sendBps?: number;
}
/**
 * `clean-link`, `lossy-link` (loss, a high RTT or a rising RTT: the link is
 * narrow or congested) or `encoder-limited` (the camera sends far less than the
 * estimate allows).
 */
export type StallLinkCause = 'clean-link' | 'lossy-link' | 'encoder-limited';
export interface StallLinkVerdict {
    cause: StallLinkCause;
    reason: string;
    clean: boolean;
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
export declare function stallLinkVerdict(w: StallWindowEntry[], cfg?: StallRecoveryConfig): StallLinkVerdict;
type StatsReport = {
    forEach(fn: (r: Record<string, unknown>) => void): void;
};
interface SenderLike {
    /** react-native-webrtc: the owning peer connection. */
    _peerConnectionId?: number;
    getStats(): Promise<StatsReport>;
    getParameters(): {
        encodings?: Array<Record<string, unknown>>;
    };
}
/**
 * Reads one {@link StallSample} from a video RTCRtpSender. Loss counts only for
 * layers that sent since the previous sample (`prevBytes`, updated here): a
 * paused layer keeps its last receiver report, often the start-up burst's loss.
 */
export declare function sampleSender(sender: SenderLike, prevBytes?: Map<string, number>): Promise<StallSample>;
/**
 * Why a decision was taken (`cause=...` at the end of the log line):
 * `stuck-estimate` (the reconnect), `clean-link` / `lossy-link` /
 * `encoder-limited` (the link gate), `narrow-link` (still low after the
 * reconnect), `no-stall`, `switched-off`, `room-state`,
 * `stats-read-failed`, `no-reconnect`, `reconnect-failed`, `ice-restart-failed`,
 * `camera-blocked` (muted, unpublished, not active or a region move), `stopped`
 * (a newer camera publish took over, or the call ended).
 */
export type StallRecoveryCause = StallLinkCause | 'stuck-estimate' | 'narrow-link' | 'no-stall' | 'switched-off' | 'room-state' | 'stats-read-failed' | 'no-reconnect' | 'reconnect-failed' | 'ice-restart-failed' | 'camera-blocked' | 'stopped';
export type StallRecoveryEvent = {
    type: 'watch';
    room: unknown;
    /** Full reconnects used / allowed in this room, and the mode. */
    recoveries?: number;
    maxRecoveries?: number;
    conservative?: boolean;
} | {
    type: 'stalled';
    room: unknown;
    sample: StallSample;
    count: number;
    /** The camera's send rate since the previous sample (bps), if known. */
    sendBps?: number;
}
/** Link gate: the low window is a clean link, the reconnect follows. */
 | {
    type: 'gate';
    room: unknown;
    cause: 'clean-link';
    reason: string;
}
/** Link gate: no reconnect for this low window; the watch goes on. */
 | {
    type: 'skip';
    room: unknown;
    cause: 'lossy-link' | 'encoder-limited';
    reason: string;
}
/** The low count was dropped: the camera should not flow now (`cameraChecks`). */
 | {
    type: 'reset';
    room: unknown;
    reason: string;
    cause: 'camera-blocked';
}
/** The estimate is still low on the republish after the room's last reconnect. */
 | {
    type: 'still_low';
    room: unknown;
    sample: StallSample;
    count: number;
} | {
    type: 'recover';
    room: unknown;
    mode: StallRecoveryAction;
    cause?: StallRecoveryCause;
    reason?: string;
} | {
    type: 'recover_failed';
    room: unknown;
    error: string;
    cause?: StallRecoveryCause;
} | {
    type: 'reseed';
    room: unknown;
    ok: boolean;
    error?: string;
} | {
    type: 'stop';
    room: unknown;
    reason: string;
    cause?: StallRecoveryCause;
};
interface RoomLike {
    state?: string;
    simulateScenario?(scenario: string): Promise<void>;
    /** gravix-rtc internals: an ICE restart of the publisher (and subscriber) transport. */
    engine?: {
        pcManager?: {
            triggerIceRestart?(): Promise<void>;
        };
    };
    localParticipant?: {
        trackPublications?: {
            get?(sid: string): unknown;
        };
    };
    /** gravix-rtc internals (0.10): the promise of a region move. */
    gravixCameraOnMove?: unknown;
    gravixRefusalMove?: unknown;
}
interface PublicationLike {
    kind?: string;
    source?: string;
    trackSid?: string;
    isMuted?: boolean;
    track?: {
        sender?: SenderLike;
        isMuted?: boolean;
        mediaStreamTrack?: {
            readyState?: string;
            enabled?: boolean;
        };
    };
}
/**
 * Why no sample counts now, or undefined when the camera should flow (port of
 * gravix_rtc's `blocked()`; "not connected" is the watch's own room-state stop).
 * A field the room or the publication does not carry never blocks.
 */
export declare function stallWatchBlocked(room: RoomLike, pub: PublicationLike | undefined, sender: SenderLike): string | undefined;
export declare const gravixPublishStallRecovery: {
    config: StallRecoveryConfig;
    /**
     * Events (watch / stalled / gate / skip / still_low / recover / stop), for
     * app logs. Returns an unsubscribe.
     */
    onEvent(fn: (e: StallRecoveryEvent) => void): () => void;
    /**
     * Whether [room]'s link was marked narrow in this call: the estimate stayed
     * low after the call's full reconnect, so no stall reconnect follows
     * (`conservative`).
     */
    isNarrow(room: unknown): boolean;
    /**
     * A new call: the reconnect count, the narrow mark and the ICE restart mark
     * of [room] are dropped and its running watch ends (gravix_rtc: a new budget
     * at each connect()). Called when the room disconnects; a full reconnect
     * emits no `disconnected`, so the budget lasts across it.
     */
    resetCall(room: unknown): void;
    /**
     * Re-seeds the send estimate of [sender]'s peer connection (Android native
     * `reseedSendBitrate`). @internal replaceable in tests.
     */
    reseed(sender: SenderLike, startBps: number): Promise<boolean>;
    /** Room event tap (installed with the other room hooks). Never throws. */
    onRoomEvent(room: RoomLike, event: string, args: unknown[]): void;
    /** @internal exported for tests */
    watch(room: RoomLike, sender: SenderLike, sleep?: (ms: number) => Promise<void>, now?: () => number, pub?: PublicationLike): Promise<void>;
};
/** Taps [RoomClass]'s `emit` for {@link gravixPublishStallRecovery}. Idempotent. */
export declare function installPublishStallRecovery(RoomClass: unknown): boolean;
export {};
//# sourceMappingURL=publishStallRecovery.d.ts.map