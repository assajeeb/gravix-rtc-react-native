import type { Room } from 'gravix-rtc';
import { type GravixMusicSource, type GravixMusicOptions, type GravixMusicState, type GravixMusicStartOptions } from './roomMusicTypes.js';
/**
 * iOS: the song is mixed natively after noise suppression and the voice
 * effect (Flutter 0.12 post-effect route). A mute that releases the mic also
 * silences the song for listeners and holds its position (iOS has no
 * voice-only mute). Lyric sync (`gx.music`) is not part of the iOS native
 * port; see docs/IOS_NATIVE_HOOKS.md.
 *
 * iOS applies musicVolume, micVolume, ducking, duckLevel, loop, monitor and
 * postEffectMix. musicMaxBitrate / disableDtxWhileMusic / relaxVoiceProcessing
 * go through gravix-rtc's `room.setSingerMode(true, ...)` while the song
 * plays (needs {@link IosRoomMusic.attach}; an app-owned singer mode is left
 * alone) and are undone when it stops. Not applied on iOS:
 * pauseOnInterruption, continueWhileMicMuted, continueWhileMicReleased,
 * syncPosition.
 */
export declare class IosRoomMusic {
    readonly options: Readonly<Required<GravixMusicOptions>>;
    private st;
    private sampledAt;
    /** Age of the native position stamp at the last reading (ms). */
    private readingAgeMs;
    private timer;
    private offCompleted;
    private room;
    /** Singer mode was turned on by this controller (undo on stop). */
    private singerOurs;
    constructor(options?: GravixMusicOptions);
    get state(): GravixMusicState;
    /** Binds the controller to a connected room (the published mic carries the mix). */
    attach(room: Room): void;
    /** Decodes ahead so `start` begins without a gap. */
    prepare(source: GravixMusicSource): Promise<void>;
    start(source: GravixMusicSource, options?: GravixMusicStartOptions): Promise<void>;
    pause(): Promise<void>;
    resume(): Promise<void>;
    stop(): Promise<void>;
    /** Music bitrate / DTX / processing for the song (Flutter music session). */
    private singerOn;
    private singerOff;
    seek(positionMs: number): Promise<void>;
    setMusicVolume(volume: number): Promise<void>;
    setMicVolume(volume: number): Promise<void>;
    setDucking(on: boolean): Promise<void>;
    setLoop(on: boolean): Promise<void>;
    /** The singer's song position now, extrapolated from the last native stamp. */
    positionNow(): number;
    /** A listener's view of a singer's position (lyric sync over `gx.music`). */
    remotePositionNow(_participantIdentity: string): number | undefined;
    dispose(): Promise<void>;
    private watch;
    private idle;
    private refresh;
}
//# sourceMappingURL=roomMusicIos.d.ts.map