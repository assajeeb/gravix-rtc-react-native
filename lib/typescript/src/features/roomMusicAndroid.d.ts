import { type Room } from 'gravix-rtc';
import { type GravixMusicSource, type GravixMusicOptions, type GravixMusicState, type GravixMusicStartOptions } from './roomMusicTypes.js';
/**
 * Android: the song is decoded natively and mixed into the published mic
 * (one stream, `MusicMixerEngine`), with monitor, mic volume, ducking, loop,
 * seek and the 0.12.2 mute rules. Not ported yet on React Native:
 * `asset` sources (copy the file out and use `file`), the lyric-sync
 * `gx.music` messages (`syncPosition`, `remotePositionNow` stays undefined),
 * `musicMaxBitrate` / `disableDtxWhileMusic` (use the core's publish options).
 */
export declare class AndroidRoomMusic {
    readonly options: Readonly<Required<GravixMusicOptions>>;
    private room;
    private native;
    private current;
    private stampAt;
    private unlisten;
    constructor(options?: GravixMusicOptions);
    get state(): GravixMusicState;
    private android;
    private set;
    private run;
    /** The published mic track (null before it is published). */
    private micTrack;
    private relaxed;
    /**
     * WebRTC NS / AGC / HPF relaxed while the song plays (Flutter relaxVoiceProcessing).
     * Given back to WebRTC's defaults only while neither Gravix NS nor the singer
     * capture is on (both want WebRTC's NS / AGC off).
     */
    private relax;
    private micAfterMusic;
    /** Binds the controller to a connected room (the published mic carries the mix). */
    attach(room: Room): void;
    /** Checks the source; the native decoder opens it on `start`. */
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
     * Android: mutes / unmutes the mic while the song plays with the 0.12.2
     * rules: `continueWhileMicMuted` keeps the song going out (voice zeroed,
     * the publication stays live); with `GravixMicRelease.setMuteReleasesMic(true)`
     * and `continueWhileMicReleased` the recorder is released too (OS mic
     * indicator off). Without music, or with those off, it is a plain track mute.
     */
    setMicMuted(muted: boolean): Promise<void>;
    /** The singer's song position now, extrapolated from the last native stamp. */
    positionNow(): number;
    /** A listener's view of a singer's position (lyric sync over `gx.music`; not on React Native yet). */
    remotePositionNow(_participantIdentity: string): number | undefined;
    dispose(): Promise<void>;
}
//# sourceMappingURL=roomMusicAndroid.d.ts.map