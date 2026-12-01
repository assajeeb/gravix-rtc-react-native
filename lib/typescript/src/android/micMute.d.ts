/**
 * Mute that releases the OS microphone (Flutter SDK 0.12.1 / 0.12.2, Android).
 *
 * In React Native a plain mute of a published mic (`LocalAudioTrack.mute()`
 * of the gravix-rtc core = `MediaStreamTrack.enabled = false`) does not stop
 * the AudioRecord of react-native-webrtc 155's WebRTC build. The Gravix
 * capture seam closes it instead: {@link GravixMicMute.setCaptureClosed}
 * (the room mic policy calls it on every local mic mute / unmute) stops the
 * hardware recorder while WebRTC's record thread keeps clocking silence, so
 * the OS mic indicator goes off (0.12.1 behaviour). Two cases need more,
 * ported here over the native primitives (`setMicrophoneMute`,
 * `setRecorderReleased`, `recorderNativeState`, `setCaptureClosed`):
 *
 * 1. Room music under a mute ({@link GravixMicMute.muteForMusic}, 0.12.2,
 *    `continueWhileMicReleased`): the voice is zeroed in the module, then the
 *    hardware recorder is released while WebRTC's record thread keeps
 *    delivering frames (silence + the music, clocked by the mixer). The track
 *    stays enabled and published (no mute signal): the room keeps hearing the
 *    music, the OS mic indicator goes off.
 * 2. A mic published while ALREADY muted ({@link GravixMicMute.closeMutedCapture}):
 *    WebRTC starts the recorder when the send stream is added, muted or not.
 *    With the capture seam the recorder is simply closed; without it (a
 *    native side that lacks `setCaptureClosed`) the stream is unmuted and
 *    muted again once under the module mute, until the recorder is seen
 *    stopped (at most 3 rounds).
 */
/** The parts of a gravix-rtc `LocalAudioTrack` this needs. */
export interface GravixMicTrackLike {
    readonly isMuted: boolean;
    readonly mediaStreamTrack: {
        enabled: boolean;
    };
    mute(): Promise<unknown>;
    unmute(): Promise<unknown>;
}
export interface GravixMicNative {
    setMicrophoneMute(mute: boolean): Promise<boolean>;
    setRecorderReleased(released: boolean, opts?: {
        waitOpen?: boolean;
        timeoutMs?: number;
    }): Promise<boolean>;
    recorderNativeState(): Promise<Record<string, boolean> | null>;
    /** Closes (true) or reopens the hardware recorder for a mute; null: not available. */
    setCaptureClosed?(closed: boolean): Promise<boolean | null>;
}
/** The native primitives through the Android bridge; no-ops (false / null) without it. */
export declare const bridgeMicNative: GravixMicNative;
export type GravixMicMuteKind = 'none' | 'voiceOnlyReleased' | 'voiceOnly';
/**
 * Engine-wide state (one audio device module per process), port of Dart
 * `GravixEngineMicMute` + the matching `LocalAudioTrack` flows.
 */
export declare class GravixMicMute {
    private readonly native;
    private readonly sleep;
    private readonly log;
    /**
     * `GravixMicRelease.setMuteReleasesMic`: a mute under room music may release
     * the recorder. Default true (Flutter 0.12.1+ `muteReleasesMic`); rollback:
     * `registerGlobals({ muteReleasesMic: false })`.
     */
    muteReleasesMic: boolean;
    private readonly listeners;
    private engaged;
    private recorderReleased;
    private kind;
    private owner;
    constructor(native?: GravixMicNative, sleep?: (ms: number) => Promise<void>, log?: (level: 'info' | 'warn' | 'error', msg: string) => void);
    get muteKind(): GravixMicMuteKind;
    /** Called on every voice-only mute change ({@link muteKind}). Returns the unsubscribe. */
    onChange(fn: () => void): () => void;
    /** @internal */
    setKind(kind: GravixMicMuteKind, owner: GravixMicTrackLike | null): void;
    /**
     * Mute releases the mic (stock WebRTC keeps recording under a track mute):
     * closes / reopens the hardware recorder through the capture seam. Null when
     * the native side has no seam (then nothing changed). Off while
     * {@link muteReleasesMic} is false (the reopen always runs).
     */
    setCaptureClosed(closed: boolean): Promise<boolean | null>;
    /** The room is gone: a voice-only mute and the module mute are given back. */
    leave(): Promise<void>;
    get isEngaged(): boolean;
    get isRecorderReleased(): boolean;
    /** The module mute (PCM zeroed, recorder running). False: not available (no setup / not Android). */
    engage(): Promise<boolean>;
    releaseRecorder(): Promise<boolean>;
    restoreRecorder(waitOpen: boolean): Promise<boolean>;
    /** Gives back the module mute (a released recorder first). */
    release(): Promise<void>;
    /**
     * Mute while room music plays. [releaseMic] = `continueWhileMicReleased`.
     * Returns the kind of mute taken; `none` means the caller's plain
     * `track.mute()` ran instead (music silenced for the room: the 0.12.1 mute).
     */
    muteForMusic(track: GravixMicTrackLike, releaseMic: boolean): Promise<GravixMicMuteKind>;
    /** Unmute of a {@link muteForMusic} mute (a plain mute: call `track.unmute()` yourself). */
    unmuteFromMusic(track: GravixMicTrackLike): Promise<boolean>;
    /**
     * The music ended while {@link muteForMusic} held: becomes a plain mute
     * (wire signalled; the room mic policy closes the recorder through the
     * capture seam when mute releases the mic).
     */
    musicEnded(track: GravixMicTrackLike): Promise<void>;
    /**
     * The app muted the track through the core (`setMicrophoneEnabled(false)`)
     * during a voice-only mute: the core now owns the mute. The recorder flag
     * and the module mute are given back so a later core unmute carries voice.
     */
    coreMuted(track: GravixMicTrackLike): Promise<void>;
    /** `setMuteReleasesMic(false)` under a released mute: the recorder is back, the voice stays muted. */
    unreleaseKeepingMute(): Promise<void>;
    private waitRecorder;
    /**
     * Closes the recorder of a mic published while already muted (device
     * 2026-11-28: WebRTC starts it ~300 ms after the publish returns; a toggle
     * before that changes nothing). Returns true when the recorder was seen
     * stopped (or the state is unreadable after one toggle).
     */
    closeMutedCapture(track: GravixMicTrackLike): Promise<boolean>;
}
/** Process-wide instance (the audio device module is one per process). */
export declare const gravixMicMute: GravixMicMute;
//# sourceMappingURL=micMute.d.ts.map