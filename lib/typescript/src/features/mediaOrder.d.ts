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
export declare const MIC_FIRST_WARN_MS = 2000;
/** Longest wait for the camera publish before the mic starts anyway. */
export declare const DEFAULT_MIC_MAX_WAIT_MS = 200;
/** Upper bound for `micMaxWaitMs`: the mic always starts < 300 ms after the camera. */
export declare const MAX_MIC_WAIT_MS = 250;
export declare const MIC_FIRST_WARNING: string;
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
export declare function gravixPublishCameraThenMic<C, M>(camera: () => Promise<C>, microphone: () => Promise<M>, options?: {
    micMaxWaitMs?: number;
}): Promise<CameraThenMicResult<C, M>>;
/**
 * Per-room publish-order state: one warning per connection, only for the
 * first camera publish, never during a reconnect (its republish is not an
 * app decision). Pure (time passed in) for tests.
 */
export declare class MediaOrderWatch {
    private micAt;
    private cameraSeen;
    private warned;
    private reconnecting;
    /** Returns the warning text to print, or null. */
    onRoomEvent(event: string, args: unknown[], now: number): string | null;
}
export declare const gravixMediaOrderWarning: {
    /** Default true; prints only in a debug build. */
    enabled: boolean;
};
/** Taps [RoomClass]'s `emit` for the debug-build mic-first warning. Idempotent. */
export declare function installMediaOrderWarning(RoomClass: unknown): boolean;
//# sourceMappingURL=mediaOrder.d.ts.map