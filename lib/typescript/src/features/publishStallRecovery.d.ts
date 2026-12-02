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
export type StallRecoveryMode = 'full-reconnect' | 'resume-reconnect';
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
    mode: StallRecoveryMode;
} | {
    type: 'recover_failed';
    room: unknown;
    error: string;
} | {
    type: 'stop';
    room: unknown;
    reason: string;
};
interface RoomLike {
    state?: string;
    simulateScenario?(scenario: string): Promise<void>;
}
export declare const gravixPublishStallRecovery: {
    config: StallRecoveryConfig;
    /** Events (watch / stalled / recover / stop), for app logs. Returns an unsubscribe. */
    onEvent(fn: (e: StallRecoveryEvent) => void): () => void;
    /** Room event tap (installed with the other room hooks). Never throws. */
    onRoomEvent(room: RoomLike, event: string, args: unknown[]): void;
    /** @internal exported for tests */
    watch(room: RoomLike, sender: SenderLike, sleep?: (ms: number) => Promise<void>): Promise<void>;
};
/** Taps [RoomClass]'s `emit` for {@link gravixPublishStallRecovery}. Idempotent. */
export declare function installPublishStallRecovery(RoomClass: unknown): boolean;
export {};
//# sourceMappingURL=publishStallRecovery.d.ts.map