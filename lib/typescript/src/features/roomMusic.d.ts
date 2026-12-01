import type { Room } from 'gravix-rtc';
import { type GravixMusicOptions, type GravixMusicSource, type GravixMusicStartOptions, type GravixMusicState } from './roomMusicTypes.js';
export * from './roomMusicTypes.js';
/**
 * Room music / karaoke: a local audio file mixed into the published
 * microphone (Flutter `GravixRoomMusic`). The work is done per platform:
 * Android in `roomMusicAndroid.ts` (docs/ANDROID_NATIVE_HOOKS.md), iOS in
 * `roomMusicIos.ts` (docs/IOS_NATIVE_HOOKS.md). Where the platform has no
 * native music, every call throws `GravixUnsupportedError`.
 */
export declare class GravixRoomMusic {
    readonly options: Readonly<Required<GravixMusicOptions>>;
    private readonly impl;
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
    seek(positionMs: number): Promise<void>;
    setMusicVolume(volume: number): Promise<void>;
    setMicVolume(volume: number): Promise<void>;
    setDucking(on: boolean): Promise<void>;
    setLoop(on: boolean): Promise<void>;
    /**
     * Mutes the singer's voice. Android: with music playing this is a
     * voice-only mute (the song keeps going out; the recorder is released when
     * `continueWhileMicReleased`). iOS: a plain mic mute.
     */
    setMicMuted(muted: boolean): Promise<void>;
    /** The singer's song position now, extrapolated from the last native stamp. */
    positionNow(): number;
    /** A listener's view of a singer's position (lyric sync over `gx.music`). */
    remotePositionNow(participantIdentity: string): number | undefined;
    dispose(): Promise<void>;
}
//# sourceMappingURL=roomMusic.d.ts.map