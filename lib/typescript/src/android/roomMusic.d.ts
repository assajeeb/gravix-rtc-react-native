import { type GravixAndroidAudioListener } from './nativeAudio.js';
/**
 * Karaoke / room music on Android: a local file or content URI decoded
 * natively and mixed INTO the published microphone (one stream, no second
 * track, no server bot), with the host's local monitor, mic volume, ducking,
 * loop and seek. Port of the Flutter SDK's `GravixRoomMusic` native layer
 * (`MusicMixerEngine`, channel `com.gravitycompile.gravix_rtc/music`).
 *
 * Needs a running microphone capture (publish the mic first):
 * `CAPTURE_NOT_READY` otherwise.
 */
export interface GravixAndroidMusicOptions {
    /** Music level 0..1 in the mix and the host's monitor (default 1). */
    musicVolume?: number;
    /** Voice level 0..1 in the mix (default 1). */
    micVolume?: number;
    /** Lower the music while the host talks (default false). */
    ducking?: boolean;
    /** Music gain while ducked, 0..1 (default 0.35). */
    duckLevel?: number;
    loop?: boolean;
    /** The host hears the music locally (default true). */
    monitor?: boolean;
    /**
     * While music plays a mic mute removes only the voice; the music keeps
     * reaching the room (default true). False: a mute silences both
     * (`holdOnMute` natively).
     */
    continueWhileMicMuted?: boolean;
    /**
     * 0.12.2: with `continueWhileMicMuted`, the mute closes the HARDWARE mic
     * (OS mic indicator off) while the music keeps going (default true). Used
     * by {@link GravixMicMute}; false = the 0.12.1 rollback.
     */
    continueWhileMicReleased?: boolean;
    /** Pause on a call / audio-focus loss; a transient one resumes (default true). */
    pauseOnInterruption?: boolean;
}
export declare const DEFAULT_ANDROID_MUSIC_OPTIONS: Required<GravixAndroidMusicOptions>;
export interface GravixMusicNativeState {
    active: boolean;
    paused: boolean;
    interrupted: string | null;
    positionMs: number;
    durationMs: number;
    captureLive: boolean;
    captureSampleRate: number;
    captureChannels: number;
    installed: boolean;
    mixRoute: string;
    micReleased: boolean;
    [key: string]: unknown;
}
/** The `music.start` arguments (Flutter MusicMixerPlugin keys). */
export declare function musicStartArgs(source: string, o?: GravixAndroidMusicOptions): Record<string, unknown>;
/** One room-music session at a time (the native mixer is process-wide). */
export declare class GravixAndroidRoomMusic {
    private options;
    constructor(options?: GravixAndroidMusicOptions);
    get currentOptions(): Readonly<Required<GravixAndroidMusicOptions>>;
    private call;
    /** Starts [source] (file path or content:// URI), replacing a running one. Returns the duration (ms, -1 unknown). */
    start(source: string, options?: GravixAndroidMusicOptions): Promise<number>;
    pause(): Promise<unknown>;
    resume(): Promise<unknown>;
    stop(): Promise<unknown>;
    seek(positionMs: number): Promise<unknown>;
    setMusicVolume(volume: number): Promise<unknown>;
    setMicVolume(volume: number): Promise<unknown>;
    setDucking(on: boolean, level?: number): Promise<unknown>;
    setLoop(on: boolean): Promise<unknown>;
    /** continueWhileMicMuted / pauseOnInterruption at runtime. */
    configure(o: Pick<GravixAndroidMusicOptions, 'continueWhileMicMuted' | 'pauseOnInterruption' | 'continueWhileMicReleased'>): Promise<unknown>;
    isActive(): Promise<boolean>;
    getState(): Promise<GravixMusicNativeState | null>;
    onCompleted(l: () => void): () => void;
    onError(l: GravixAndroidAudioListener): () => void;
    onInterruption(l: GravixAndroidAudioListener): () => void;
}
//# sourceMappingURL=roomMusic.d.ts.map