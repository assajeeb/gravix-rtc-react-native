/**
 * Beauty / camera video effects: the React Native twin of Flutter gravix_rtc's
 * `GravixVideoEffect` / `GravixCameraEffect` / `GravixBeautyEffect` and the
 * camera part of `GravixRoomService` (reference: gravix_rtc 0.12.2, 5c4d44c).
 *
 * Thin wiring over the OPTIONAL peer packages `react-native-gravix-effects` +
 * `react-native-gravix-effects-webrtc` (Android). They are loaded lazily; an
 * app without them builds and runs, `GravixBeautyEffect.canOwnCamera()` answers
 * false and {@link GravixRoomCamera} opens the normal camera instead (Flutter:
 * a stripped native SDK).
 *
 * ```ts
 * const beauty = new GravixBeautyEffect({ licenseToken });
 * const camera = new GravixRoomCamera(room, { videoEffect: beauty });
 * await camera.setCameraEnabled(true);           // opens the Gravix camera, publishes its track
 * await camera.setVideoEffectParams({ look: 'glow' });
 * await camera.setVideoEffectEnabled(false);     // bypass, the camera keeps running
 * await camera.switchCamera();                   // same track, no republish
 * await camera.setCameraEnabled(false);          // unpublish + close the camera; on again replays enabled/params
 * ```
 */
import type { Room } from 'gravix-rtc';
type RoomConnectOptions = NonNullable<Parameters<Room['connect']>[2]>;
type CameraPublishOptions = NonNullable<Parameters<Room['localParticipant']['publishTrack']>[1]>;
import { LocalVideoTrack } from 'gravix-rtc';
import type { MediaStreamTrack } from 'react-native-webrtc';
/**
 * Flutter GravixRoomService's camera publish options: 800 kbps / 24 fps top
 * layer, one 180p rung at 160 kbps / 24 fps, balanced degradation. Only these
 * keys: codec, backup codec etc. stay the Room's publishDefaults.
 */
export declare const GRAVIX_CAMERA_PUBLISH_OPTIONS: CameraPublishOptions;
/** The part of `react-native-gravix-effects`' `GravixPackAvailability` this SDK reads. */
export interface GravixPackAvailabilityLike {
    readonly state: string;
    readonly progress: number;
    readonly code: string | null;
    readonly isReady: boolean;
}
/** The part of `react-native-gravix-effects`' running `GravixCamera` this SDK drives. */
export interface GravixEffectsCameraLike {
    readonly lens: 'front' | 'back';
    readonly streamSize: {
        readonly width: number;
        readonly height: number;
    };
    switchCamera(): Promise<'front' | 'back'>;
    setEnabled(enabled: boolean): Promise<void>;
    setBuiltinLook(name: string): Promise<void>;
    setLookBytes(bytes: string): Promise<string | null>;
    setAdjustments(adjustments: {
        tone?: Record<string, number | null>;
        region?: Record<string, number | null>;
        reshape?: Record<string, number | null>;
    }): Promise<string[]>;
    setLut?(name: string): Promise<void>;
    setLutBytes?(png: string): Promise<void>;
    resetLut?(): Promise<void>;
    clearAdjustments?(): Promise<void>;
    currentValues?(): Promise<unknown>;
    stats(): Promise<Record<string, unknown> | null>;
    stop(): Promise<void>;
    /** The rest of the package's GravixCamera API (overlays, stickers, …). */
    readonly [extra: string]: unknown;
}
/** The part of `react-native-gravix-effects-webrtc`' output this SDK publishes. */
export interface GravixEffectsOutputLike {
    readonly stream: unknown;
    readonly videoTrack: MediaStreamTrack;
    detach(): Promise<void>;
}
/** The module surface of `react-native-gravix-effects-webrtc` (it re-exports the core package). */
export interface GravixEffectsModuleLike {
    GravixCamera: {
        readonly isSupported: boolean;
        start(options?: Record<string, unknown>): Promise<GravixEffectsCameraLike>;
        setLicense(token: string | null): Promise<string>;
        licenseStatus(): Promise<string>;
        hasPermission(): Promise<boolean>;
        requestPermission(): Promise<boolean>;
        preload(): Promise<boolean>;
    };
    GravixEffects: {
        availability(): Promise<GravixPackAvailabilityLike>;
        download(options?: {
            onProgress?: (progress: number) => void;
        }): Promise<GravixPackAvailabilityLike>;
    };
    GravixWebRtc: {
        attach(camera: GravixEffectsCameraLike, options?: {
            textureFrames?: boolean;
        }): Promise<GravixEffectsOutputLike>;
    };
}
/**
 * The `react-native-gravix-effects-webrtc` module (it re-exports the whole
 * `react-native-gravix-effects` API: `GravixCamera`, `GravixPreview`,
 * `GravixLooks`, `GravixEffects` …), or null when the app does not have it.
 * Flutter re-exports these from `gravix_rtc`; an optional peer cannot be
 * re-exported statically, so React Native apps reach it here (or import the
 * package directly).
 */
export declare function gravixEffects(): GravixEffectsModuleLike | null;
/** Test seam: replaces the optional package (null = not installed; undefined = back to the real one). */
export declare function setGravixEffectsModuleForTesting(m: GravixEffectsModuleLike | null | undefined): void;
export type GravixCameraPosition = 'front' | 'back';
/** The local camera track an effect is asked to process. */
export interface GravixVideoEffectTarget {
    readonly track: LocalVideoTrack;
}
/**
 * A real-time effect on the LOCAL camera. Flutter `GravixVideoEffect`.
 * {@link attach} answers true only when frames of that track really go
 * through the effect (no silent fake success).
 */
export interface GravixVideoEffect {
    readonly name: string;
    /** The lowest capture frame rate the effect wants (a hint), or undefined. */
    readonly minFps?: number;
    attach(target: GravixVideoEffectTarget): Promise<boolean>;
    detach(): Promise<void>;
    setEnabled(enabled: boolean): Promise<void>;
    setParams(params: Record<string, unknown>): Promise<void>;
}
export interface GravixCameraOpenOptions {
    position: GravixCameraPosition;
    /** Capture frame rate. */
    fps: number;
    /** Short side of the sent picture, px (540 = 540x960). */
    shortSide: number;
}
/**
 * An effect that OWNS the camera and hands the SDK the finished picture as a
 * track (Flutter `GravixCameraEffect`). {@link GravixBeautyEffect} is one.
 */
export interface GravixCameraEffect extends GravixVideoEffect {
    canOwnCamera(): Promise<boolean>;
    /** Opens the camera with the effect applied; resolves to the WebRTC track to publish. */
    openCamera(options: GravixCameraOpenOptions): Promise<MediaStreamTrack>;
    switchCamera(): Promise<GravixCameraPosition>;
}
export interface GravixBeautyEffectOptions {
    /** The App ID's effects license token (null = watermarked). */
    licenseToken?: string | null;
    /** Engine frame rate when the room asks for none. Default 30. */
    fps?: number;
    /** See `GravixWebRtc.attach`: true only with a known hardware encoder. Default false (I420). */
    textureFrames?: boolean;
}
/**
 * Real-time beauty effects from Gravix Effects (looks, reshape, makeup,
 * stickers, 3D) as a camera-owning effect. Android only; elsewhere, or when
 * the effects packages are not installed, {@link canOwnCamera} is false and the
 * room opens its normal camera.
 *
 * Parameters ({@link GravixRoomCamera.setVideoEffectParams}): `look` (built-in
 * look name), `lookBytes` (base64 `.gfx`), `tone` / `region` / `reshape`
 * (`Record<string, number | null>`, as `GravixCamera.setAdjustments`).
 */
export declare class GravixBeautyEffect implements GravixCameraEffect {
    readonly name = "gravix-beauty";
    readonly minFps = 24;
    readonly licenseToken: string | null;
    readonly fps: number;
    readonly textureFrames: boolean;
    private _camera;
    private _output;
    private _licensed;
    constructor(options?: GravixBeautyEffectOptions);
    /** The running Gravix camera while the room's camera is on (for `<GravixPreview camera={...}>`, looks, stats). */
    get camera(): GravixEffectsCameraLike | null;
    /** The published WebRTC track while the camera is on. */
    get track(): MediaStreamTrack | null;
    /** Whether the effects packages are installed and can run on this platform. */
    static isAvailable(): boolean;
    /** The effects pack state (face models; `gravixEffectsPack=models` downloads them on first use). */
    static availability(): Promise<GravixPackAvailabilityLike | null>;
    /**
     * Downloads the effects pack if it is not ready (Flutter README: "download the
     * pack when the user opens beauty"). Resolves to the final state; null when
     * the effects packages are not installed.
     */
    static ensurePack(onProgress?: (progress: number) => void): Promise<GravixPackAvailabilityLike | null>;
    /**
     * The effects licence status now (`OK`, `MISSING`, `INVALID_SIGNATURE`,
     * `MALFORMED`, `WRONG_PACKAGE`, `WRONG_CERT`, `EXPIRED`, and after an
     * online check `LIMIT`, `REVOKED`, `UNKNOWN_APP`), or null when the effects
     * packages are not installed. Anything but `OK` draws the watermark; the
     * native SDK renews the token online by itself.
     */
    static licenseStatus(): Promise<string | null>;
    /**
     * Loads the face model and the engine ahead of the first camera open
     * (Flutter `preload`). Safe to call more than once; false where the effect
     * cannot run.
     */
    preload(): Promise<boolean>;
    canOwnCamera(): Promise<boolean>;
    openCamera(options: GravixCameraOpenOptions): Promise<MediaStreamTrack>;
    attach(target: GravixVideoEffectTarget): Promise<boolean>;
    detach(): Promise<void>;
    switchCamera(): Promise<GravixCameraPosition>;
    setEnabled(enabled: boolean): Promise<void>;
    /**
     * Applies `look` / `lookBytes` (base64 .gfx), then the adjustment groups
     * `tone` / `region` / `reshape` (values absolute, null removes one), then
     * `lut` (built-in name) / `lutBytes` (base64 PNG; null for either resets the
     * LUT). That is the replay order a new camera session needs. Each step runs
     * even if an earlier one fails; the first error is rethrown at the end.
     */
    setParams(params: Record<string, unknown>): Promise<void>;
    private close;
}
/** Merges effect params: later keys win; the adjustment groups merge name by name. @internal */
export declare function mergeEffectParams(prev: Readonly<Record<string, unknown>> | undefined, next: Readonly<Record<string, unknown>>): Record<string, unknown>;
/**
 * Drives a {@link GravixVideoEffect} from the camera lifecycle and remembers
 * the app's enabled / params so they are replayed after every attach.
 * @internal exported for tests.
 */
export declare class GravixVideoEffectBinding {
    readonly effect: GravixVideoEffect | undefined;
    private _active;
    private _enabled;
    private _params;
    private _target;
    private _disposed;
    onActiveChanged?: (active: boolean) => void;
    /** Merge successive setParams maps for the replay (default true); false = Flutter's replace. */
    readonly mergeParams: boolean;
    constructor(effect?: GravixVideoEffect, options?: {
        mergeParams?: boolean;
    });
    get active(): boolean;
    get enabled(): boolean;
    get params(): Readonly<Record<string, unknown>> | undefined;
    get target(): GravixVideoEffectTarget | undefined;
    get cameraOwner(): GravixCameraEffect | undefined;
    /** The capture frame rate: `base`, raised to the effect's minFps. */
    captureFps(base: number): number;
    private setActive;
    /** The camera track is live (first start or after a flip). Never throws. */
    onCameraTrack(target: GravixVideoEffectTarget): Promise<boolean>;
    /** The camera stopped / the room went away. Never throws. */
    onCameraStopped(): Promise<void>;
    setEnabled(enabled: boolean): Promise<void>;
    /**
     * Remembers `params` for the replay after the next attach and applies them
     * now when the effect is active. With [mergeParams] (default) the replay map
     * is the MERGE of every call (top-level keys; the `tone` / `region` /
     * `reshape` groups name by name), so a look set by one call and sliders set
     * by a later one both come back after a camera off/on. Flutter 0.12.2
     * replaces the map instead (its baseline finding 3); `mergeParams: false`
     * restores that behaviour. Live, only this call's params are applied.
     */
    setParams(params: Record<string, unknown>): Promise<void>;
    dispose(): Promise<void>;
}
export interface GravixRoomCameraOptions {
    /** An optional effect; none = the normal camera and no effect code runs. */
    videoEffect?: GravixVideoEffect;
    /** Capture frame rate before the effect's minFps hint. Default 24 (Flutter room). */
    captureFps?: number;
    /** Short side of the captured / sent picture. Default 540 (Flutter `h540_169`). */
    shortSide?: number;
    /** Initial lens. Default front. */
    cameraPosition?: GravixCameraPosition;
    /**
     * Rollback flag. true (default): the params replayed after a camera reopen
     * are the merge of every setVideoEffectParams call. false: only the last
     * call's map (Flutter gravix_rtc 0.12.2 behaviour).
     */
    mergeEffectParams?: boolean;
    /**
     * Rollback flag for {@link GravixRoomCamera.connect}. true (default): the
     * effect opens its camera while the room connects and publishes it as soon
     * as the room is up (Flutter `connect(enableVideo: true)`). false: connect
     * first, then `setCameraEnabled(true)` (the 2026-12-01 morning behaviour).
     */
    openCameraDuringConnect?: boolean;
    /**
     * Publish options for the camera track. Default
     * {@link GRAVIX_CAMERA_PUBLISH_OPTIONS} (Flutter's). Rollback: `{}` = the
     * room's own publishDefaults (the 2026-12-01 morning behaviour, ~950 kbps).
     */
    publishOptions?: CameraPublishOptions;
}
export interface GravixRoomCameraState {
    cameraEnabled: boolean;
    videoEffectActive: boolean;
    cameraPosition: GravixCameraPosition;
}
/**
 * The room's camera with an optional video effect: Flutter
 * `GravixRoomService.setCameraEnabled / switchCamera / setVideoEffectEnabled /
 * setVideoEffectParams / videoEffectActive / cameraPosition`.
 *
 * With a camera-owning effect ({@link GravixBeautyEffect}) the effect opens the
 * camera and this class publishes its track as the room's camera; off =
 * unpublish + the effect closes the camera; on again = a fresh camera with the
 * remembered enabled / params replayed. Without one (or when it cannot own the
 * camera) the core's `localParticipant.setCameraEnabled` runs.
 *
 * Use this instead of `localParticipant.setCameraEnabled` for the camera:
 * calling both opens two cameras.
 */
/**
 * Run-time switches for `GravixRoomCamera.switchCamera()` on a normal (non-effect) camera.
 *
 * `keepCaptureFormat` (0.8.0, default true): the flip restarts the camera with the same capture
 * size and fps as `setCameraEnabled(true)`, and with the deviceId of the lens it asks for
 * (from `enumerateDevices()`). A phone that lists no camera with that facing keeps the live
 * camera (no restart). Up to 0.7.x the flip passed only `facingMode`: the core's restartTrack
 * then dropped the capture size and reopened the camera at 1280x720, the hardware H.264
 * encoder got an odd simulcast layer size and the track fell to VP8 (libvpx), which H.264
 * viewers cannot decode: frozen, then black (2026-12-09 phones, B1). `false` = the 0.7.x
 * facingMode-only restart (rollback).
 */
export declare const gravixCameraFlip: {
    keepCaptureFormat: boolean;
};
export declare class GravixRoomCamera {
    readonly room: Room;
    private readonly binding;
    private readonly baseFps;
    private readonly shortSide;
    private readonly openDuringConnect;
    private readonly publishOptions;
    private _cameraEnabled;
    private _position;
    private _ownedTrack;
    private _queue;
    private _wanted;
    private _disposed;
    private readonly listeners;
    private readonly onDisconnected;
    /**
     * The room could not republish the camera after a full reconnect / region
     * move (Flutter LocalTrackRepublishFailedEvent): the camera is off. An
     * unpublish during the reconnect itself is not a loss (the same track is
     * republished), so only this event counts.
     */
    private readonly onRepublishFailed;
    constructor(room: Room, options?: GravixRoomCameraOptions);
    get videoEffect(): GravixVideoEffect | undefined;
    /** True while the effect reports it processes the live camera track. */
    get videoEffectActive(): boolean;
    get isCameraEnabled(): boolean;
    get cameraPosition(): GravixCameraPosition;
    /** The published camera track (effect-owned or normal), if any. */
    get localVideoTrack(): LocalVideoTrack | undefined;
    get state(): GravixRoomCameraState;
    /** Subscribe to state changes; returns the unsubscribe function. */
    addListener(listener: (s: GravixRoomCameraState) => void): () => void;
    private emit;
    /** Calls run one after another; each waits for the one before it. */
    private serial;
    /** Turn [videoEffect] on/off (a bypass; the camera keeps running). Remembered across camera off/on. */
    setVideoEffectEnabled(enabled: boolean): Promise<void>;
    /** Effect parameters; remembered and replayed after every camera open. */
    setVideoEffectParams(params: Record<string, unknown>): Promise<void>;
    /**
     * Camera on/off. Resolves true when the camera ended up as asked. The newest
     * call decides: a call overtaken by a later one returns without touching the camera.
     */
    setCameraEnabled(enabled: boolean): Promise<boolean>;
    /**
     * Joins the room with the camera on (Flutter `connect(enableVideo: true)`).
     * With an effect that owns the camera, the camera opens while the room
     * connects and is published as soon as it is up; with the normal camera it
     * is turned on right after the connect. The join declares `media: 'video'`
     * unless `options.media` is set, so it never lands on an audio-only region.
     * Rejects when the room does not connect (the camera opened for it is
     * closed); otherwise resolves with the camera result, like
     * {@link setCameraEnabled}.
     *
     * 0.8.0: the token is all it needs (`camera.connect(token)`); the SDK picks
     * the nearest region and fails over by itself (gravix-rtc 0.13).
     */
    connect(token: string, options?: RoomConnectOptions): Promise<boolean>;
    /**
     * @deprecated 0.8.0: use `connect(token)`. A Gravix fleet url is only a
     * hint (the SDK picks the region); another server's url is dialled as given.
     */
    connect(url: string | undefined, token: string, options?: RoomConnectOptions): Promise<boolean>;
    private applyCamera;
    private openOwned;
    /** Opens the effect's camera; null when it could not. */
    private openOwnedTrack;
    private publishOwned;
    private closeOwned;
    private openNormal;
    /** The capture size + fps of the normal camera (open and flip use the same). */
    private captureResolution;
    /** Front <-> back. With the effect owning the camera it flips its own lens (same track, no republish). */
    switchCamera(): Promise<void>;
    private closeAfterLeave;
    /** Closes the camera (effect or normal) and stops listening to the room. Call when the screen goes away. */
    dispose(): Promise<void>;
}
export {};
//# sourceMappingURL=beauty.d.ts.map