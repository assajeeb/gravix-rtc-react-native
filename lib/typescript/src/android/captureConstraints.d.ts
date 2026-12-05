export interface CaptureConstraintPolicy {
    /**
     * libwebrtc's own AGC on the Android mic (AGC1 FixedDigital: a fixed +9 dB
     * gain with a limiter, from the APM config log). true (default) = follow the
     * caller's `autoGainControl` (the core's default is on; `webrtcProcessingFor`
     * turns it off while Gravix NS + its own AGC run, as Flutter does). false =
     * always off. Measured 2026-12-01 (Redmi, 4+4 interleaved runs): forcing it
     * off without Gravix NS cut speech peaks by 10-15 dB and did not reduce the
     * speakerphone loop, so it is not the default.
     */
    webrtcAgc: boolean;
    /**
     * Called before each audio capture: WebRTC processing keys that override the
     * caller's (the noise suppression join default; see registerGlobals
     * `noiseSuppressionOnJoin`). An app's explicit `false` stays false.
     */
    beforeAudioCapture?: () => Promise<{
        noiseSuppression?: boolean;
        autoGainControl?: boolean;
    }>;
}
/** [audio] with [over] applied: an override may turn processing off, never back on. */
export declare function withProcessingOverride(audio: unknown, over: {
    noiseSuppression?: boolean;
    autoGainControl?: boolean;
}): unknown;
/** The audio constraints with the `goog*` twins added (a copy; the input is not changed). */
export declare function withLibwebrtcAudioKeys(audio: Record<string, unknown>, policy?: CaptureConstraintPolicy): Record<string, unknown>;
/**
 * getUserMedia constraints with the audio part mapped (video untouched;
 * `audio: true` becomes an object only when the policy forces AGC off).
 */
export declare function mapGetUserMediaConstraints<T>(constraints: T, policy?: CaptureConstraintPolicy): T;
/**
 * Wraps `navigator.mediaDevices.getUserMedia` (installed by react-native-webrtc's
 * registerGlobals) so every capture, also the core's own re-acquire on unmute,
 * gets the mapped constraints. Idempotent. Returns whether it is installed.
 */
export declare function installAndroidCaptureConstraints(policy?: CaptureConstraintPolicy): boolean;
//# sourceMappingURL=captureConstraints.d.ts.map