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
export declare const DEFAULT_STALL_RECOVERY: StallRecoveryConfig;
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
export declare function isStalledSample(s: StallSample, cfg?: StallRecoveryConfig): boolean;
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
export type StallRecoveryEvent = {
    type: 'watch';
    room: unknown;
} | {
    type: 'stalled';
    room: unknown;
    sample: StallSample;
    count: number;
} | {
    type: 'recover';
    room: unknown;
    mode: StallRecoveryAction;
} | {
    type: 'recover_failed';
    room: unknown;
    error: string;
} | {
    type: 'reseed';
    room: unknown;
    ok: boolean;
    error?: string;
} | {
    type: 'stop';
    room: unknown;
    reason: string;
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
}
export declare const gravixPublishStallRecovery: {
    config: StallRecoveryConfig;
    /** Events (watch / stalled / recover / stop), for app logs. Returns an unsubscribe. */
    onEvent(fn: (e: StallRecoveryEvent) => void): () => void;
    /**
     * Re-seeds the send estimate of [sender]'s peer connection (Android native
     * `reseedSendBitrate`). @internal replaceable in tests.
     */
    reseed(sender: SenderLike, startBps: number): Promise<boolean>;
    /** Room event tap (installed with the other room hooks). Never throws. */
    onRoomEvent(room: RoomLike, event: string, args: unknown[]): void;
    /** @internal exported for tests */
    watch(room: RoomLike, sender: SenderLike, sleep?: (ms: number) => Promise<void>): Promise<void>;
};
/** Taps [RoomClass]'s `emit` for {@link gravixPublishStallRecovery}. Idempotent. */
export declare function installPublishStallRecovery(RoomClass: unknown): boolean;
export {};
//# sourceMappingURL=publishStallRecovery.d.ts.map