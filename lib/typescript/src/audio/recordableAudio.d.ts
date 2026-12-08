/**
 * Android playout profile of the recordable-room-audio mode:
 * - `media`: listener. Remote audio plays as USAGE_MEDIA with
 *   ALLOW_CAPTURE_BY_ALL, audio mode NORMAL, media routing (speaker, wired or
 *   Bluetooth A2DP; the system picks, no earpiece).
 * - `communication`: on the mic. The default voice-call profile
 *   (USAGE_VOICE_COMMUNICATION, MODE_IN_COMMUNICATION), which the platform
 *   echo canceller needs.
 */
export type GravixPlayoutProfile = 'media' | 'communication';
/** What the native side runs after a request. */
export type GravixPlayoutProfileResult = {
    profile: GravixPlayoutProfile;
    /** The device's real audio mode afterwards (`inCommunication`, `normal`, ...), when known. */
    audioMode?: string;
};
/**
 * Sends one profile request. `forceMode` (with `communication`): set
 * MODE_IN_COMMUNICATION even when the app started no audio session (a mic
 * user needs it for the platform echo canceller); false = the voice profile
 * at rest (no live room), which gives a mode the SDK set back.
 */
export type GravixPlayoutProfileApplier = (profile: GravixPlayoutProfile, options: {
    forceMode: boolean;
}) => Promise<GravixPlayoutProfileResult>;
type PubLike = {
    source?: string;
    track?: unknown;
};
type RoomLike = {
    state?: string;
    localParticipant?: {
        audioTrackPublications?: Map<string, PubLike>;
    };
};
/** A native answer later than this counts as "still on voice" (the safe side). */
export declare const PLAYOUT_PROFILE_TIMEOUT_MS = 1500;
/**
 * The native switch: resolves with the profile the native side reports
 * (`{ playoutProfile }`), the requested one from an older binary that answers
 * nothing (it ignored the key: nothing changed, nothing to undo), and
 * `communication` after {@link PLAYOUT_PROFILE_TIMEOUT_MS} or on an error.
 */
export declare function nativePlayoutProfileApplier(timeoutMs?: number): GravixPlayoutProfileApplier;
/**
 * Recordable room audio (0.6.3, Android, opt-in): screen recordings include
 * the room.
 *
 * Android screen recorders capture "internal audio" through
 * AudioPlaybackCapture, which never captures voice-call playback
 * (USAGE_VOICE_COMMUNICATION), the SDK's default profile. With this mode on, a
 * listener (a room connecting / connected, no microphone published in any
 * room) plays the room as media (`media` profile), so a screen recording
 * includes it; while the local mic is published (muted or not) the session
 * runs on the default voice-call profile (`communication`), since echo
 * cancellation needs it. With no room connecting or connected (also after a
 * failed connect) the session goes back to the voice-call profile, so the
 * media profile never outlives the rooms; one room's leave does not change
 * the profile while another room is still live.
 *
 * The switch follows the local mic publish / unpublish of every Room; a
 * running playout moves to the new profile at once (the SDK swaps WebRTC's
 * playout AudioTrack, no reconnect; not yet verified on a device). The native
 * side takes `media` only when the playout really moved (and not while room
 * music runs); otherwise it stays on voice and says so, and the mode tries
 * again on the next room / mic event. A mic capture (`getUserMedia({ audio
 * })`) takes the voice profile before the mic opens, and a reconnect's
 * unpublish / republish keeps it.
 *
 * Turn on with `registerGlobals({ recordableAudio: true })`; off (default)
 * makes no native call. `setEnabled(false)` at run time is the rollback (back
 * to the voice-call profile). Notes:
 * - In the media profile the volume keys move the media volume, and the
 *   earpiece / `AudioSession.setSpeakerphoneOn(false)` are not available.
 * - The app's manifest `android:allowAudioPlaybackCapture="false"` still
 *   blocks capture (the default is true from targetSdk 29); capture needs
 *   Android 10+.
 * - An app calling `AudioSession.configureAudio` with `audioTypeOptions`
 *   (e.g. the communication preset before joining) is followed by the mode's
 *   profile again, so the mode wins while it is on.
 * - iOS: no effect (the session stays playAndRecord with voice
 *   processing).
 */
export declare class GravixRecordableAudio {
    private readonly isAndroid;
    private readonly apply;
    constructor(isAndroid?: () => boolean, apply?: GravixPlayoutProfileApplier);
    private on;
    private readonly rooms;
    /** A mic capture started that has not reached a publication yet. */
    private captureHint;
    private desired;
    /** What the native side reported last (null: nothing sent yet, the default voice). */
    private applied;
    private mode;
    private running;
    /** Whether the mode is on (and the platform is Android). */
    get enabled(): boolean;
    /** The profile the mode asks for, or null while off / before any room. */
    get profile(): GravixPlayoutProfile | null;
    /** The profile the native side last reported, or null when none was sent. */
    get appliedProfile(): GravixPlayoutProfile | null;
    /** The device's audio mode the native side reported last (`inCommunication`, `normal`, ...). */
    get appliedAudioMode(): string | null;
    /**
     * Turns the mode on (media while a room is live without a mic) or off (back
     * to the voice-call profile, only if the mode had changed it). No-op off
     * Android.
     */
    setEnabled(on: boolean): Promise<void>;
    /**
     * The app changed the session profile itself (`AudioSession.configureAudio`
     * with `audioTypeOptions`): send the mode's profile again over it.
     */
    reapply(): Promise<void>;
    /** Resolves once the native side has answered the latest request. */
    whenSettled(): Promise<void>;
    /** A mic capture is about to open (getUserMedia audio): take the voice profile first. */
    onMicCaptureStarting(): void;
    /** Room event tap (installed on `Room.prototype.emit`). Never throws. */
    onRoomEvent(room: RoomLike, event: string, args: unknown[]): void;
    /** Test hook: forget rooms and state. @internal */
    reset(): void;
    /** With no live room: voice, sent only if the mode had sent anything. */
    private restProfile;
    private static live;
    private hasMic;
    private evaluate;
    /**
     * Applies [desired] serially; the latest wins, a repeat is not sent. A
     * refusal (native stayed on voice) ends the loop: the next room / mic
     * event tries again.
     */
    private schedule;
}
/** Process-wide instance (one audio device module per process). */
export declare const gravixRecordableAudio: GravixRecordableAudio;
/**
 * Taps [RoomClass]'s `emit` so [handler] sees every room's events.
 * Idempotent; the original emit always runs.
 */
export declare function installRecordableAudioHook(RoomClass: unknown, handler?: (room: RoomLike, event: string, args: unknown[]) => void): boolean;
export {};
//# sourceMappingURL=recordableAudio.d.ts.map