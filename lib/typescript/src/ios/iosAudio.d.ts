import { type GravixNativeFeature } from '../unsupported.js';
/**
 * Bridge to the iOS-only native module `GravixRtcIosAudio` (ios/audio): voice
 * effects, noise suppression, room music and the recorder state. It is a
 * plain interop module (not in the shared codegen spec, so Android is
 * unaffected); the feature classes in src/features call it from their iOS
 * branches only. One generic `call(method, args)` mirrors the Flutter method
 * channels (`fxConfigure`, `nsConfigure`, `music.start`, ...).
 */
interface IosAudioNative {
    attach(): Promise<{
        processingInstalled: boolean;
        graphHooked: boolean;
    }>;
    getRecorderState(): Promise<GravixRecorderState>;
    /** Mute releases the mic (Gravix audio device); older native sides lack it. */
    setCaptureClosed?(closed: boolean): Promise<boolean>;
    /** The muted mic's publication ended: the close ends once WebRTC stops recording. */
    releaseCaptureClose?(): Promise<boolean>;
    /** Info.plist `GravixMuteStopsMicTrack` (rollback), exported as a constant. */
    muteStopsMicTrack?: boolean;
    getConstants?(): {
        muteStopsMicTrack?: boolean;
    };
    call(method: string, args: Record<string, unknown>): Promise<unknown>;
    addListener(eventName: string): void;
    removeListeners(count: number): void;
}
/** The microphone recorder as the Gravix iOS audio device sees it. */
export interface GravixRecorderState {
    recording: boolean;
    /** The mic input is closed for a mute (mute releases mic). */
    captureClosed?: boolean;
    /** The muted publication ended: the close lasts until WebRTC stops recording. */
    captureReleasePending?: boolean;
    recordingInitialized: boolean;
    playing: boolean;
    engineRunning: boolean;
    microphoneMuted: boolean;
    /** -1 unknown, 0 voiceProcessing, 1 restartEngine, 2 inputMixer. */
    muteMode: number;
}
export declare const IOS_AUDIO_EVENT = "GravixIosAudioEvent";
export declare function isIos(): boolean;
export declare function iosAudioModule(): IosAudioNative | null;
/** Calls a native audio method; rejects with the native error code. */
export declare function iosCall<T = unknown>(method: string, args?: Record<string, unknown>): Promise<T>;
/**
 * Installs the audio engine graph hook (music monitor, VPIO AGC) once. Called
 * by every iOS feature before its first native call; cheap after the first.
 */
export declare function iosAttach(): Promise<{
    processingInstalled: boolean;
    graphHooked: boolean;
}>;
export declare function iosRecorderState(): Promise<GravixRecorderState>;
/**
 * Mute releases the mic on iOS: closes (true) or reopens the microphone input
 * of the Gravix audio device (stock WebRTC keeps recording under a track
 * mute). Resolves null without the native method, false when the Gravix audio
 * device is not in use.
 */
export declare function iosSetCaptureClosed(closed: boolean): Promise<boolean | null>;
/**
 * The muted mic's publication ended (final unpublish, room left): the Gravix
 * audio device keeps the mic closed while WebRTC still records and opens it
 * once recording stops. A plain close survives a WebRTC recording stop / start,
 * so a reconnect republish of a muted mic never opens the input. Resolves null
 * without the native method.
 */
export declare function iosReleaseCaptureClose(): Promise<boolean | null>;
/**
 * Rollback for the single iOS mute path: Info.plist boolean
 * `GravixMuteStopsMicTrack` = YES makes the room policy also stop the mic
 * track on mute (`stopOnMute`; the core reacquires it with getUserMedia on
 * unmute), as 0.2.0 betas did. Default false: the Gravix audio device's mic
 * close is the only mute path.
 */
export declare function iosMuteStopsMicTrack(): boolean;
type Listener = (body: Record<string, unknown>) => void;
/**
 * Subscribes to a native audio event: `onVoiceEffects`, `onNsEvent`,
 * `music.onCompleted`. Returns the unsubscribe function.
 */
export declare function onIosAudioEvent(name: string, fn: Listener): () => void;
/** Test hook. @internal */
export declare function __resetIosAudioForTests(): void;
/**
 * Whether an iOS branch may run: on iOS and the native side reports the
 * feature (it is false when GravixRtcSetup.setup() did not install the audio
 * chain, or with an older native module); otherwise the stub throws
 * GravixUnsupportedError as on every platform without the feature.
 */
export declare function iosFeature(feature: GravixNativeFeature): boolean;
export {};
//# sourceMappingURL=iosAudio.d.ts.map