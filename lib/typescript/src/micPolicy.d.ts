import { type GravixMicMute } from './android/micMute.js';
/**
 * Mute releases the microphone, as the room default (Flutter 0.12.1+
 * `GravixRoomService(muteReleasesMic: true)`), wired into EVERY gravix-rtc
 * Room (also the ones GravixJoin creates) by {@link installRoomMicHooks}, which
 * `registerGlobals()` runs. One-flag rollback:
 * `registerGlobals({ muteReleasesMic: false })` (or
 * `GravixMicRelease.setMuteReleasesMic(false)` at run time).
 *
 * - iOS (only with the Gravix audio device, Info.plist `GravixAudioDevice`;
 *   with WebRTC's built-in device `muteReleasesMic` is unsupported and the
 *   policy does nothing): every local mic mute closes the mic input of the
 *   Gravix audio device (`setCaptureClosed`), so the OS mic indicator goes
 *   off; an unmute reopens it at once. This is the ONLY mute path: the track
 *   is not also stopped (`stopOnMute`; react-native-webrtc 155's WebRTC keeps
 *   recording under a track stop, which only disables the track, and the
 *   unmute then paid a getUserMedia). Rollback: Info.plist
 *   `GravixMuteStopsMicTrack` = YES (`iosStopTrackOnMute` on the policy is an
 *   internal / test override). The close survives WebRTC's recording stop / start, so a muted
 *   mic republished after a reconnect never opens the input; it ends with an
 *   unmute, a fresh unmuted publish, or when the muted publication ends for
 *   good (final unpublish of a stopped track, room left: `releaseCaptureClose`,
 *   applied once WebRTC stops recording).
 * - Android: every local mic mute closes the hardware recorder and every
 *   unmute reopens it (`GravixMicMute.setCaptureClosed`, the native capture
 *   seam; react-native-webrtc 155's WebRTC keeps recording under a plain
 *   mute). A mic published while already muted (also a reconnect republish)
 *   gets its recorder closed (`GravixMicMute.closeMutedCapture`). A core mute during a voice-only music mute
 *   hands the mute to the core; leaving the room gives the engine mute back.
 */
export type MicPolicyPlatform = 'android' | 'ios' | null;
type PubLike = {
    source?: string;
    isMuted?: boolean;
    track?: MicTrack;
};
type MicTrack = {
    isMuted: boolean;
    isUserProvided?: boolean;
    stopOnMute?: boolean;
    mediaStreamTrack: {
        enabled: boolean;
        readyState?: string;
        stop?(): void;
    };
    mute(): Promise<unknown>;
    unmute(): Promise<unknown>;
};
type RoomLike = {
    /** gravix-rtc `ConnectionState` ('reconnecting' while a full reconnect republishes). */
    state?: string;
    localParticipant?: {
        audioTrackPublications?: Map<string, PubLike>;
    };
};
export declare class GravixRoomMicPolicy {
    private readonly platform;
    private readonly mic;
    private readonly iosCapture;
    private readonly iosRelease;
    private readonly iosStopsTrackDefault;
    constructor(platform?: () => MicPolicyPlatform, mic?: GravixMicMute, iosCapture?: (closed: boolean) => Promise<unknown>, iosRelease?: () => Promise<unknown>, iosStopsTrackDefault?: () => boolean);
    /**
     * iOS rollback: also stop the mic track on mute (`stopOnMute`, the 0.2.0
     * beta double path). null (default) = Info.plist `GravixMuteStopsMicTrack`.
     */
    iosStopTrackOnMute: boolean | null;
    /** Whether an iOS mic gets `stopOnMute` (releasesMic AND the rollback flag). */
    iosStopsTrackOnMute(): boolean;
    /** Rooms whose muted mic holds the iOS device mic close (one device per process). */
    private readonly iosClosedBy;
    /** Rooms that unpublished a muted mic and kept it (it may be published again), with the track. */
    private readonly iosKeptMuted;
    /** iOS mic close / reopen; never throws. */
    private iosClose;
    /**
     * iOS: [room]'s muted publication ended for good. The device close ends once
     * WebRTC stops recording (no input opens before), unless another room's
     * muted mic still holds it. Never throws.
     */
    private iosReleaseFor;
    /** Mute releases the mic (default true). Mirrors the Android engine flag. */
    get releasesMic(): boolean;
    set releasesMic(on: boolean);
    /**
     * True while the local mic is muted: the core mute (`track.isMuted`) OR a
     * voice-only music mute (Android), which the core does not see.
     */
    isMicMuted(room: RoomLike): boolean;
    /** Voice-only mute changes (the core's TrackMuted / TrackUnmuted cover the rest). */
    onMicMuteChanged(fn: () => void): () => void;
    /** Room event tap (installed on `Room.prototype.emit`). Never throws into the core. */
    onRoomEvent(room: RoomLike, event: string, args: unknown[]): void;
    private onMicPublished;
}
/** Process-wide policy (one audio device module per process). */
export declare const gravixRoomMicPolicy: GravixRoomMicPolicy;
/**
 * Taps [RoomClass]'s `emit` so the policy sees every room's events, the Rooms
 * GravixJoin builds included. Idempotent; the original emit always runs.
 */
export declare function installRoomMicHooks(RoomClass: unknown, handler?: (room: RoomLike, event: string, args: unknown[]) => void): boolean;
export {};
//# sourceMappingURL=micPolicy.d.ts.map