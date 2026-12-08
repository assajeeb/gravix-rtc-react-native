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
export declare const DEFAULT_VIDEO_LAYER_FLOOR: VideoLayerFloorConfig;
type Encoding = Record<string, unknown> & {
    minBitrate?: number | null;
    maxBitrate?: number | null;
    scaleResolutionDownBy?: number | null;
    rid?: string;
};
export interface FloorSenderLike {
    getParameters(): {
        encodings?: Encoding[];
    } & Record<string, unknown>;
    setParameters(p: unknown): Promise<void>;
}
export type VideoLayerFloorEvent = {
    type: 'applied';
    topMinBps: number;
    midMinBps?: number;
    /** minBitrate read back from the sender after setParameters. */
    readBackTopMinBps?: number;
    layers: number;
} | {
    type: 'skipped';
    reason: string;
} | {
    type: 'failed';
    error: string;
};
/** Index of the highest-resolution encoding (smallest scale, else largest maxBitrate, else last). */
export declare function topEncodingIndex(encodings: Encoding[]): number;
/**
 * Applies [cfg]'s floor on [sender]. Sends back the whole encodings array
 * from getParameters() with only `minBitrate` changed. Throws on a
 * setParameters error. `null` = nothing to do (single stream / disabled).
 */
export declare function applyVideoLayerFloor(sender: FloorSenderLike, cfg: VideoLayerFloorConfig): Promise<VideoLayerFloorEvent>;
export declare const gravixVideoLayerFloor: {
    config: VideoLayerFloorConfig;
    /** applied / skipped / failed, one per camera publish. Returns an unsubscribe. */
    onEvent(fn: (e: VideoLayerFloorEvent) => void): () => void;
    /** @internal replaceable in tests */
    recheckMs: number;
    /** Applies the floor to one camera sender (retries once after a failure). */
    apply(sender: FloorSenderLike): Promise<VideoLayerFloorEvent>;
    /** Re-applies silently when a later setParameters dropped the floor. @internal */
    recheck(sender: FloorSenderLike): Promise<boolean>;
    /** Room event tap. Never throws. */
    onRoomEvent(event: string, args: unknown[]): void;
};
/** Taps [RoomClass]'s `emit` for {@link gravixVideoLayerFloor}. Idempotent. */
export declare function installVideoLayerFloor(RoomClass: unknown): boolean;
export {};
//# sourceMappingURL=videoLayerFloor.d.ts.map