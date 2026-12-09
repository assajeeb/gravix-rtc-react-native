// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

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
type CameraPublishOptions = NonNullable<
  Parameters<Room['localParticipant']['publishTrack']>[1]
>;

import { LocalVideoTrack, RoomEvent, Track, VideoPreset } from 'gravix-rtc';
import { gravixLog } from './sdkLogs';
import { gravixMarkEffectCamera } from './cameraGuard';
import { Platform } from 'react-native';
import type { MediaStreamTrack } from 'react-native-webrtc';

/**
 * Flutter GravixRoomService's camera publish options: 800 kbps / 24 fps top
 * layer, one 180p rung at 160 kbps / 24 fps, balanced degradation. Only these
 * keys: codec, backup codec etc. stay the Room's publishDefaults.
 */
export const GRAVIX_CAMERA_PUBLISH_OPTIONS: CameraPublishOptions = {
  simulcast: true,
  videoEncoding: { maxBitrate: 800_000, maxFramerate: 24 },
  degradationPreference: 'balanced',
  videoSimulcastLayers: [new VideoPreset(320, 180, 160_000, 24)],
};

/** The core's track constructor takes the web MediaStreamTrack type; react-native-webrtc's is that object at runtime. */
type CoreMediaStreamTrack = ConstructorParameters<typeof LocalVideoTrack>[0];

// ── the optional effects packages, structurally typed (no import of their types) ──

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
  readonly streamSize: { readonly width: number; readonly height: number };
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
    attach(
      camera: GravixEffectsCameraLike,
      options?: { textureFrames?: boolean }
    ): Promise<GravixEffectsOutputLike>;
  };
}

let moduleOverride: GravixEffectsModuleLike | null | undefined;
let loaded: GravixEffectsModuleLike | null | undefined;

function log(msg: string): void {
  // Owner rule: every step logs its reason. One tag so it can be grepped in logcat (ReactNativeJS).
  gravixLog('info', `[gravix-beauty] ${msg}`);
}

/**
 * The `react-native-gravix-effects-webrtc` module (it re-exports the whole
 * `react-native-gravix-effects` API: `GravixCamera`, `GravixPreview`,
 * `GravixLooks`, `GravixEffects` …), or null when the app does not have it.
 * Flutter re-exports these from `gravix_rtc`; an optional peer cannot be
 * re-exported statically, so React Native apps reach it here (or import the
 * package directly).
 */
export function gravixEffects(): GravixEffectsModuleLike | null {
  if (moduleOverride !== undefined) return moduleOverride;
  if (loaded !== undefined) return loaded;
  try {
    // Metro: a require inside try/catch is an optional dependency (allowOptionalDependencies, on by default).
    loaded =
      require('react-native-gravix-effects-webrtc') as GravixEffectsModuleLike;
  } catch (e) {
    const msg = String(e);
    log(
      /Unable to resolve|Cannot find module|Requiring unknown module/.test(msg)
        ? 'react-native-gravix-effects-webrtc is not installed; beauty effects are off'
        : `react-native-gravix-effects-webrtc failed to load (${msg}); beauty effects are off`
    );
    loaded = null;
  }
  return loaded;
}

/** Test seam: replaces the optional package (null = not installed; undefined = back to the real one). */
export function setGravixEffectsModuleForTesting(
  m: GravixEffectsModuleLike | null | undefined
): void {
  moduleOverride = m;
  loaded = undefined;
}

// ── the effect interfaces (Flutter gravix_video_effect.dart) ──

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

function isCameraEffect(
  e: GravixVideoEffect | undefined
): e is GravixCameraEffect {
  return (
    !!e &&
    typeof (e as GravixCameraEffect).openCamera === 'function' &&
    typeof (e as GravixCameraEffect).canOwnCamera === 'function'
  );
}

// ── the built-in beauty effect (Flutter gravix_beauty_effect.dart) ──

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
export class GravixBeautyEffect implements GravixCameraEffect {
  readonly name = 'gravix-beauty';
  readonly minFps = 24;
  readonly licenseToken: string | null;
  readonly fps: number;
  readonly textureFrames: boolean;

  private _camera: GravixEffectsCameraLike | null = null;
  private _output: GravixEffectsOutputLike | null = null;
  private _licensed = false;

  constructor(options: GravixBeautyEffectOptions = {}) {
    this.licenseToken = options.licenseToken ?? null;
    this.fps = options.fps ?? 30;
    this.textureFrames = options.textureFrames ?? false;
  }

  /** The running Gravix camera while the room's camera is on (for `<GravixPreview camera={...}>`, looks, stats). */
  get camera(): GravixEffectsCameraLike | null {
    return this._camera;
  }

  /** The published WebRTC track while the camera is on. */
  get track(): MediaStreamTrack | null {
    return this._output?.videoTrack ?? null;
  }

  /** Whether the effects packages are installed and can run on this platform. */
  static isAvailable(): boolean {
    if (Platform.OS !== 'android') return false;
    const m = gravixEffects();
    try {
      return !!m && m.GravixCamera.isSupported;
    } catch {
      return false;
    }
  }

  /** The effects pack state (face models; `gravixEffectsPack=models` downloads them on first use). */
  static async availability(): Promise<GravixPackAvailabilityLike | null> {
    if (!GravixBeautyEffect.isAvailable()) return null;
    return gravixEffects()!.GravixEffects.availability();
  }

  /**
   * Downloads the effects pack if it is not ready (Flutter README: "download the
   * pack when the user opens beauty"). Resolves to the final state; null when
   * the effects packages are not installed.
   */
  static async ensurePack(
    onProgress?: (progress: number) => void
  ): Promise<GravixPackAvailabilityLike | null> {
    if (!GravixBeautyEffect.isAvailable()) return null;
    const fx = gravixEffects()!.GravixEffects;
    const a = await fx.availability();
    if (a.isReady) return a;
    log(`effects pack ${a.state}; downloading`);
    const r = await fx.download({ onProgress });
    log(`effects pack download -> ${r.state}${r.code ? ` (${r.code})` : ''}`);
    return r;
  }

  /**
   * The effects licence status now (`OK`, `MISSING`, `INVALID_SIGNATURE`,
   * `MALFORMED`, `WRONG_PACKAGE`, `WRONG_CERT`, `EXPIRED`, and after an
   * online check `LIMIT`, `REVOKED`, `UNKNOWN_APP`), or null when the effects
   * packages are not installed. Anything but `OK` draws the watermark; the
   * native SDK renews the token online by itself.
   */
  static async licenseStatus(): Promise<string | null> {
    if (!GravixBeautyEffect.isAvailable()) return null;
    return gravixEffects()!.GravixCamera.licenseStatus();
  }

  /**
   * Loads the face model and the engine ahead of the first camera open
   * (Flutter `preload`). Safe to call more than once; false where the effect
   * cannot run.
   */
  async preload(): Promise<boolean> {
    if (!(await this.canOwnCamera())) return false;
    try {
      return await gravixEffects()!.GravixCamera.preload();
    } catch (e) {
      log(`preload failed: ${String(e)}`);
      return false;
    }
  }

  async canOwnCamera(): Promise<boolean> {
    return GravixBeautyEffect.isAvailable();
  }

  async openCamera(
    options: GravixCameraOpenOptions
  ): Promise<MediaStreamTrack> {
    await this.close();
    const m = gravixEffects();
    if (!m)
      throw new Error(
        'gravix-beauty: react-native-gravix-effects-webrtc is not installed'
      );
    if (!this._licensed) {
      const status = await m.GravixCamera.setLicense(this.licenseToken);
      log(`license ${status}`);
      this._licensed = true;
    }
    if (!(await m.GravixCamera.requestPermission())) {
      throw new Error('gravix-beauty: camera permission denied');
    }
    const cam = await m.GravixCamera.start({
      lens: options.position,
      fps: options.fps || this.fps,
      streamResolution: options.shortSide,
    });
    try {
      const out = await m.GravixWebRtc.attach(cam, {
        textureFrames: this.textureFrames,
      });
      this._camera = cam;
      this._output = out;
      log(
        `camera open: lens=${options.position} fps=${options.fps} stream=${cam.streamSize.width}x${cam.streamSize.height}`
      );
      return out.videoTrack;
    } catch (e) {
      await cam.stop();
      throw e;
    }
  }

  async attach(target: GravixVideoEffectTarget): Promise<boolean> {
    const t = this._output?.videoTrack;
    return !!t && target.track.mediaStreamTrack?.id === t.id;
  }

  detach(): Promise<void> {
    return this.close();
  }

  async switchCamera(): Promise<GravixCameraPosition> {
    const cam = this._camera;
    if (!cam) throw new Error('gravix-beauty: the camera is not open');
    return cam.switchCamera();
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await this._camera?.setEnabled(enabled);
  }

  /**
   * Applies `look` / `lookBytes` (base64 .gfx), then the adjustment groups
   * `tone` / `region` / `reshape` (values absolute, null removes one), then
   * `lut` (built-in name) / `lutBytes` (base64 PNG; null for either resets the
   * LUT). That is the replay order a new camera session needs. Each step runs
   * even if an earlier one fails; the first error is rethrown at the end.
   */
  async setParams(params: Record<string, unknown>): Promise<void> {
    const cam = this._camera;
    if (!cam) return;
    let first: unknown;
    const step = async (f: () => Promise<unknown>) => {
      try {
        await f();
      } catch (e) {
        first ??= e;
      }
    };
    const look = params.look;
    if (typeof look === 'string') await step(() => cam.setBuiltinLook(look));
    const bytes = params.lookBytes;
    if (typeof bytes === 'string') await step(() => cam.setLookBytes(bytes));
    const adj = (v: unknown): Record<string, number | null> | undefined => {
      if (!v || typeof v !== 'object') return undefined;
      const out: Record<string, number | null> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (typeof x === 'number' || x === null) out[k] = x;
        else log(`adjustment "${k}" skipped: not a number`);
      }
      return out;
    };
    const tone = adj(params.tone);
    const region = adj(params.region);
    const reshape = adj(params.reshape);
    if (tone || region || reshape) {
      await step(async () => {
        const warnings = await cam.setAdjustments({ tone, region, reshape });
        if (warnings.length) log(`adjustments: ${warnings.join(', ')}`);
      });
    }
    if ('lut' in params || 'lutBytes' in params) {
      const name = params.lut;
      const png = params.lutBytes;
      if (typeof name === 'string' && cam.setLut)
        await step(() => cam.setLut!(name));
      else if (typeof png === 'string' && cam.setLutBytes)
        await step(() => cam.setLutBytes!(png));
      else if (name == null && png == null && cam.resetLut)
        await step(() => cam.resetLut!());
      else
        log('LUT param skipped: this effects package has no LUT call for it');
    }
    if (first !== undefined) throw first;
  }

  private async close(): Promise<void> {
    const cam = this._camera;
    const out = this._output;
    this._camera = null;
    this._output = null;
    if (cam) {
      try {
        await cam.stop(); // also detaches the WebRTC output (its stop hook)
        log('camera closed');
      } finally {
        await out?.detach().catch(() => undefined); // normally done by the stop hook
      }
    }
  }
}

const ADJUSTMENT_GROUPS = new Set(['tone', 'region', 'reshape']);

/** Merges effect params: later keys win; the adjustment groups merge name by name. @internal */
export function mergeEffectParams(
  prev: Readonly<Record<string, unknown>> | undefined,
  next: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(prev ?? {}) };
  for (const [k, v] of Object.entries(next)) {
    const old = out[k];
    if (
      ADJUSTMENT_GROUPS.has(k) &&
      v &&
      typeof v === 'object' &&
      old &&
      typeof old === 'object'
    ) {
      out[k] = { ...(old as object), ...(v as object) };
    } else if (ADJUSTMENT_GROUPS.has(k) && v && typeof v === 'object') {
      out[k] = { ...(v as object) }; // a copy: later changes by the app do not reach the replay
    } else {
      out[k] = v;
    }
  }
  // a new look replaces the other look source
  if ('look' in next && !('lookBytes' in next)) delete out.lookBytes;
  if ('lookBytes' in next && !('look' in next)) delete out.look;
  if ('lut' in next && !('lutBytes' in next)) delete out.lutBytes;
  if ('lutBytes' in next && !('lut' in next)) delete out.lut;
  return out;
}

// ── the lifecycle binding (Flutter GravixVideoEffectBinding) ──

/**
 * Drives a {@link GravixVideoEffect} from the camera lifecycle and remembers
 * the app's enabled / params so they are replayed after every attach.
 * @internal exported for tests.
 */
export class GravixVideoEffectBinding {
  readonly effect: GravixVideoEffect | undefined;
  private _active = false;
  private _enabled = true;
  private _params: Record<string, unknown> | undefined;
  private _target: GravixVideoEffectTarget | undefined;
  private _disposed = false;
  onActiveChanged?: (active: boolean) => void;

  /** Merge successive setParams maps for the replay (default true); false = Flutter's replace. */
  readonly mergeParams: boolean;

  constructor(
    effect?: GravixVideoEffect,
    options: { mergeParams?: boolean } = {}
  ) {
    this.effect = effect;
    this.mergeParams = options.mergeParams ?? true;
  }

  get active(): boolean {
    return this._active;
  }
  get enabled(): boolean {
    return this._enabled;
  }
  get params(): Readonly<Record<string, unknown>> | undefined {
    return this._params;
  }
  get target(): GravixVideoEffectTarget | undefined {
    return this._target;
  }
  get cameraOwner(): GravixCameraEffect | undefined {
    return isCameraEffect(this.effect) ? this.effect : undefined;
  }

  /** The capture frame rate: `base`, raised to the effect's minFps. */
  captureFps(base: number): number {
    const min = this.effect?.minFps;
    return min != null && min > base ? min : base;
  }

  private setActive(v: boolean): void {
    if (this._active === v) return;
    this._active = v;
    this.onActiveChanged?.(v);
  }

  /** The camera track is live (first start or after a flip). Never throws. */
  async onCameraTrack(target: GravixVideoEffectTarget): Promise<boolean> {
    const fx = this.effect;
    if (!fx || this._disposed) return false;
    this._target = target;
    let ok: boolean;
    try {
      ok = await fx.attach(target);
    } catch (e) {
      log(`effect "${fx.name}" attach failed: ${String(e)}`);
      ok = false;
    }
    if (this._disposed) return false;
    if (ok) {
      try {
        if (this._params) await fx.setParams(this._params);
      } catch (e) {
        log(`effect "${fx.name}" params replay failed: ${String(e)}`);
      }
      try {
        await fx.setEnabled(this._enabled);
      } catch (e) {
        log(`effect "${fx.name}" enable replay failed: ${String(e)}`);
      }
    } else {
      log(
        `effect "${fx.name}" is not processing the camera track (attach answered false)`
      );
    }
    this.setActive(ok);
    return ok;
  }

  /** The camera stopped / the room went away. Never throws. */
  async onCameraStopped(): Promise<void> {
    const fx = this.effect;
    const wasAttached = this._target !== undefined;
    this._target = undefined;
    if (!this._disposed) this.setActive(false);
    if (!fx || !wasAttached) return;
    try {
      await fx.detach();
    } catch (e) {
      log(`effect "${fx.name}" detach failed: ${String(e)}`);
    }
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this._enabled = enabled;
    if (!this.effect || !this._active) return;
    await this.effect.setEnabled(enabled);
  }

  /**
   * Remembers `params` for the replay after the next attach and applies them
   * now when the effect is active. With [mergeParams] (default) the replay map
   * is the MERGE of every call (top-level keys; the `tone` / `region` /
   * `reshape` groups name by name), so a look set by one call and sliders set
   * by a later one both come back after a camera off/on. Flutter 0.12.2
   * replaces the map instead (its baseline finding 3); `mergeParams: false`
   * restores that behaviour. Live, only this call's params are applied.
   */
  async setParams(params: Record<string, unknown>): Promise<void> {
    this._params = this.mergeParams
      ? mergeEffectParams(this._params, params)
      : { ...params };
    if (!this.effect || !this._active) return;
    await this.effect.setParams(this.mergeParams ? params : this._params);
  }

  async dispose(): Promise<void> {
    await this.onCameraStopped();
    this._disposed = true;
  }
}

/** owner.detach() that never rejects (callers promise true / false). */
async function safeDetach(owner: GravixCameraEffect): Promise<void> {
  try {
    await owner.detach();
  } catch (e) {
    log(`closing the "${owner.name}" camera failed: ${String(e)}`);
  }
}

// ── the room camera (the camera part of Flutter GravixRoomService) ──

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
export const gravixCameraFlip = { keepCaptureFormat: true };

type DeviceInfoLike = { kind?: unknown; deviceId?: unknown; facing?: unknown };

/**
 * The deviceId of a camera with [facing] ('front' | 'environment', react-native-webrtc's
 * enumerateDevices field). undefined = no usable list (the caller flips by facingMode);
 * null = the phone lists cameras with a facing but none with this one.
 */
async function cameraWithFacing(
  facing: 'front' | 'environment'
): Promise<string | null | undefined> {
  type Md = { enumerateDevices?: () => Promise<unknown> };
  const md =
    (globalThis as { navigator?: { mediaDevices?: Md } }).navigator
      ?.mediaDevices ?? undefined;
  if (typeof md?.enumerateDevices !== 'function') return undefined;
  let list: unknown;
  try {
    list = await md.enumerateDevices();
  } catch (e) {
    log(`camera list unavailable: ${String(e)}`);
    return undefined;
  }
  if (!Array.isArray(list)) return undefined;
  const cams = (list as DeviceInfoLike[]).filter(
    (d) =>
      d?.kind === 'videoinput' &&
      typeof d.deviceId === 'string' &&
      (d.facing === 'front' || d.facing === 'environment')
  );
  if (!cams.length) return undefined;
  const hit = cams.find((d) => d.facing === facing);
  return hit ? (hit.deviceId as string) : null;
}

export class GravixRoomCamera {
  readonly room: Room;
  private readonly binding: GravixVideoEffectBinding;
  private readonly baseFps: number;
  private readonly shortSide: number;
  private readonly openDuringConnect: boolean;
  private readonly publishOptions: CameraPublishOptions;
  private _cameraEnabled = false;
  private _position: GravixCameraPosition;
  private _ownedTrack: LocalVideoTrack | null = null;
  private _queue: Promise<unknown> = Promise.resolve();
  private _wanted: boolean | undefined;
  private _disposed = false;
  private readonly listeners = new Set<(s: GravixRoomCameraState) => void>();
  private readonly onDisconnected = () => {
    this.serial(() => this.closeAfterLeave()).catch(() => undefined);
  };
  /**
   * The room could not republish the camera after a full reconnect / region
   * move (Flutter LocalTrackRepublishFailedEvent): the camera is off. An
   * unpublish during the reconnect itself is not a loss (the same track is
   * republished), so only this event counts.
   */
  private readonly onRepublishFailed = (info: unknown) => {
    const i = info as { source?: unknown; track?: unknown } | undefined;
    const t = this._ownedTrack;
    if (t && i?.track === t) {
      log('the room could not republish the effect camera; closing the camera');
      this.serial(() => this.closeAfterLeave()).catch(() => undefined);
      return;
    }
    if (!t && i?.source === Track.Source.Camera && this._cameraEnabled) {
      log('the room could not republish the camera; camera off');
      this.serial(async () => {
        this._cameraEnabled = false;
        await this.binding.onCameraStopped();
        this.emit();
      }).catch(() => undefined);
    }
  };

  constructor(room: Room, options: GravixRoomCameraOptions = {}) {
    this.room = room;
    this.binding = new GravixVideoEffectBinding(options.videoEffect, {
      mergeParams: options.mergeEffectParams,
    });
    this.binding.onActiveChanged = () => this.emit();
    this.baseFps = options.captureFps ?? 24;
    this.shortSide = options.shortSide ?? 540;
    this._position = options.cameraPosition ?? 'front';
    this.openDuringConnect = options.openCameraDuringConnect ?? true;
    this.publishOptions =
      options.publishOptions ?? GRAVIX_CAMERA_PUBLISH_OPTIONS;
    room.on(RoomEvent.Disconnected, this.onDisconnected);
    room.on(RoomEvent.LocalTrackRepublishFailed, this.onRepublishFailed);
  }

  get videoEffect(): GravixVideoEffect | undefined {
    return this.binding.effect;
  }
  /** True while the effect reports it processes the live camera track. */
  get videoEffectActive(): boolean {
    return this.binding.active;
  }
  get isCameraEnabled(): boolean {
    return this._cameraEnabled;
  }
  get cameraPosition(): GravixCameraPosition {
    return this._position;
  }
  /** The published camera track (effect-owned or normal), if any. */
  get localVideoTrack(): LocalVideoTrack | undefined {
    const t = this.room.localParticipant?.getTrackPublication(
      Track.Source.Camera
    )?.track;
    return t instanceof LocalVideoTrack ? t : undefined;
  }
  get state(): GravixRoomCameraState {
    return {
      cameraEnabled: this._cameraEnabled,
      videoEffectActive: this.binding.active,
      cameraPosition: this._position,
    };
  }

  /** Subscribe to state changes; returns the unsubscribe function. */
  addListener(listener: (s: GravixRoomCameraState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const s = this.state;
    for (const l of this.listeners) {
      try {
        l(s);
      } catch {
        /* a listener's error is its own */
      }
    }
  }

  /** Calls run one after another; each waits for the one before it. */
  private serial<T>(f: () => Promise<T>): Promise<T> {
    const run = this._queue.then(f, f);
    this._queue = run.catch(() => undefined);
    return run;
  }

  /** Turn [videoEffect] on/off (a bypass; the camera keeps running). Remembered across camera off/on. */
  setVideoEffectEnabled(enabled: boolean): Promise<void> {
    return this.binding.setEnabled(enabled);
  }

  /** Effect parameters; remembered and replayed after every camera open. */
  setVideoEffectParams(params: Record<string, unknown>): Promise<void> {
    return this.binding.setParams(params);
  }

  /**
   * Camera on/off. Resolves true when the camera ended up as asked. The newest
   * call decides: a call overtaken by a later one returns without touching the camera.
   */
  setCameraEnabled(enabled: boolean): Promise<boolean> {
    this._wanted = enabled;
    return this.serial(async () => {
      if (this._disposed) return false;
      if (this._wanted !== enabled) return this._cameraEnabled === enabled; // overtaken
      const ok = await this.applyCamera(enabled);
      this.emit();
      return ok;
    });
  }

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
  connect(
    url: string | undefined,
    token: string,
    options?: RoomConnectOptions
  ): Promise<boolean>;
  async connect(
    urlOrToken: string | undefined,
    tokenOrOptions?: string | RoomConnectOptions,
    maybeOptions?: RoomConnectOptions
  ): Promise<boolean> {
    // the core's own rule (Room.connect): a string second argument is the token
    const urlForm = typeof tokenOrOptions === 'string';
    // an empty url (a token server that stopped sending one) is url-free too
    const url = urlForm && urlOrToken ? urlOrToken : undefined;
    const token = (urlForm ? tokenOrOptions : urlOrToken) as string;
    const options =
      (urlForm ? maybeOptions : (tokenOrOptions as RoomConnectOptions)) ?? {};
    this._wanted = true; // before any await: a later setCameraEnabled(false) wins
    const opts: RoomConnectOptions = { media: 'video', ...options };
    const dial = () =>
      url === undefined
        ? this.room.connect(token, opts)
        : this.room.connect(url, token, opts);
    const owner = this.binding.cameraOwner;
    if (!this.openDuringConnect || !owner || !(await owner.canOwnCamera())) {
      await dial();
      if (this._wanted !== true || this._disposed) return this._cameraEnabled; // a newer off wins
      return this.setCameraEnabled(true);
    }
    const connected = dial();
    const camera = this.serial(async () => {
      if (this._disposed || this._cameraEnabled) {
        await connected.catch(() => undefined);
        return this._cameraEnabled;
      }
      if (this._wanted !== true) {
        await connected.catch(() => undefined);
        return this._cameraEnabled; // turned off before the camera opened
      }
      const opened = this.openOwnedTrack(owner);
      const [up, track] = await Promise.all([
        connected.then(
          () => true,
          () => false
        ),
        opened,
      ]);
      if (!track) return false; // as setCameraEnabled: no fallback to the normal camera
      if (!up || this._wanted !== true || this._disposed) {
        track.stop();
        await safeDetach(owner);
        gravixMarkEffectCamera(this, this.room, false);
        return false;
      }
      const ok = await this.publishOwned(owner, track);
      this.emit();
      return ok;
    });
    // settle both: a failed connect rejects only after the camera job closed its camera
    const [c, cam] = await Promise.allSettled([connected, camera]);
    if (c.status === 'rejected') throw c.reason;
    return cam.status === 'fulfilled' ? cam.value : false;
  }

  private async applyCamera(enabled: boolean): Promise<boolean> {
    const lp = this.room.localParticipant;
    if (!lp) return false;
    const owner = this.binding.cameraOwner;
    if (enabled) {
      // the room dropped the effect track (e.g. republish disabled): reopen, Flutter's
      // ownsTrack check. Only while connected: a reconnect republishes the same track.
      if (
        this._ownedTrack &&
        String(this.room.state) === 'connected' &&
        this.localVideoTrack !== this._ownedTrack
      ) {
        await this.closeAfterLeave();
      }
      if (this._cameraEnabled) return true;
      if (owner && (await owner.canOwnCamera())) {
        return this.openOwned(owner);
      }
      return this.openNormal();
    }
    if (!this._cameraEnabled && !this._ownedTrack) return true;
    if (this._ownedTrack) {
      await this.closeOwned();
    } else {
      try {
        await lp.setCameraEnabled(false);
      } catch (e) {
        log(`camera off failed: ${String(e)}`);
        return false;
      }
      await this.binding.onCameraStopped();
    }
    this._cameraEnabled = false;
    return true;
  }

  private async openOwned(owner: GravixCameraEffect): Promise<boolean> {
    const track = await this.openOwnedTrack(owner);
    return track ? this.publishOwned(owner, track) : false;
  }

  /** Opens the effect's camera; null when it could not. */
  private async openOwnedTrack(
    owner: GravixCameraEffect
  ): Promise<LocalVideoTrack | null> {
    // marked before the open: a second camera request during the open would evict it too
    gravixMarkEffectCamera(this, this.room, true);
    try {
      const mst: MediaStreamTrack = await owner.openCamera({
        position: this._position,
        fps: this.binding.captureFps(this.baseFps),
        shortSide: this.shortSide,
      });
      const track = new LocalVideoTrack(
        mst as unknown as CoreMediaStreamTrack,
        undefined,
        true
      );
      // The core's restartTrack / setDeviceId stop the track and reopen a plain camera
      // with getUserMedia: on the effect track that would kill the live video (the camera
      // guard rejects the reopen). The effect owns the camera; switchCamera() flips it.
      const t = track as unknown as {
        restartTrack: (o?: unknown) => Promise<void>;
        setDeviceId: (id: unknown) => Promise<boolean>;
      };
      t.restartTrack = async () => {
        log(
          'restartTrack on the effect camera track ignored (use switchCamera)'
        );
      };
      t.setDeviceId = async () => {
        log(
          'setDeviceId on the effect camera track ignored (use switchCamera)'
        );
        return false;
      };
      return track;
    } catch (e) {
      log(`"${owner.name}" could not open the camera: ${String(e)}`);
      await safeDetach(owner);
      gravixMarkEffectCamera(this, this.room, false);
      return null;
    }
  }

  private async publishOwned(
    owner: GravixCameraEffect,
    track: LocalVideoTrack
  ): Promise<boolean> {
    try {
      await this.room.localParticipant.publishTrack(track, {
        ...this.publishOptions,
        source: Track.Source.Camera,
      });
    } catch (e) {
      log(`publishing the "${owner.name}" camera failed: ${String(e)}`);
      await safeDetach(owner);
      gravixMarkEffectCamera(this, this.room, false);
      return false;
    }
    this._ownedTrack = track;
    this._cameraEnabled = true;
    await this.binding.onCameraTrack({ track });
    return true;
  }

  private async closeOwned(): Promise<void> {
    const track = this._ownedTrack;
    this._ownedTrack = null;
    this._cameraEnabled = false;
    if (track) {
      try {
        await this.room.localParticipant?.unpublishTrack(track, true);
      } catch (e) {
        log(`unpublishing the effect camera failed: ${String(e)}`);
      }
    }
    // onCameraStopped detaches the effect, which closes the effect's camera.
    const owner = this.binding.cameraOwner;
    const hadTarget = this.binding.target !== undefined;
    await this.binding.onCameraStopped();
    if (owner && !hadTarget) await safeDetach(owner); // attach had answered false: still close it
    gravixMarkEffectCamera(this, this.room, false);
  }

  private async openNormal(): Promise<boolean> {
    const lp = this.room.localParticipant;
    try {
      const pub = await lp.setCameraEnabled(
        true,
        {
          facingMode: this._position === 'front' ? 'user' : 'environment',
          resolution: this.captureResolution(),
        },
        this.publishOptions
      );
      if (!pub) return false;
    } catch (e) {
      log(`camera on failed: ${String(e)}`);
      return false;
    }
    this._cameraEnabled = true;
    const t = this.localVideoTrack;
    if (t && this.binding.effect)
      await this.binding.onCameraTrack({ track: t });
    return true;
  }

  /** The capture size + fps of the normal camera (open and flip use the same). */
  private captureResolution(): {
    width: number;
    height: number;
    frameRate: number;
  } {
    const s = this.shortSide;
    return {
      width: Math.round((s * 16) / 9),
      height: s,
      frameRate: this.binding.captureFps(this.baseFps),
    };
  }

  /** Front <-> back. With the effect owning the camera it flips its own lens (same track, no republish). */
  switchCamera(): Promise<void> {
    return this.serial(async () => {
      const owner = this.binding.cameraOwner;
      if (owner && this._ownedTrack && this.binding.active) {
        this._position = await owner.switchCamera();
        this.emit();
        return;
      }
      // an effect track the effect is not processing: restarting it as a normal camera
      // would stop it under the open Gravix camera
      if (this._ownedTrack) return;
      const t = this.localVideoTrack;
      if (!t) return;
      const next: GravixCameraPosition =
        this._position === 'front' ? 'back' : 'front';
      const facingMode = next === 'front' ? 'user' : 'environment';
      if (!gravixCameraFlip.keepCaptureFormat) {
        await t.restartTrack({ facingMode });
      } else {
        const deviceId = await cameraWithFacing(
          next === 'front' ? 'front' : 'environment'
        );
        if (deviceId === null) {
          // e.g. the Infinix test phone lists one (front) camera: a restart would reopen the
          // same lens and only interrupt the live video
          log(
            `flip: this phone lists no ${next} camera; the camera stays ${this._position}`
          );
          return;
        }
        await t.restartTrack({
          facingMode,
          ...(deviceId !== undefined ? { deviceId } : {}),
          resolution: this.captureResolution(),
        });
        log(
          `flip: ${next} camera${deviceId !== undefined ? ` ${deviceId}` : ''}, ${this.shortSide}p kept`
        );
      }
      this._position = next;
      if (this.binding.effect) await this.binding.onCameraTrack({ track: t });
      this.emit();
    });
  }

  private async closeAfterLeave(): Promise<void> {
    const track = this._ownedTrack;
    this._ownedTrack = null;
    const wasEnabled = this._cameraEnabled;
    this._cameraEnabled = false;
    track?.stop();
    const owner = this.binding.cameraOwner;
    const hadTarget = this.binding.target !== undefined;
    await this.binding.onCameraStopped();
    if (owner && track && !hadTarget) await safeDetach(owner);
    gravixMarkEffectCamera(this, this.room, false);
    if (wasEnabled) this.emit();
  }

  /** Closes the camera (effect or normal) and stops listening to the room. Call when the screen goes away. */
  async dispose(): Promise<void> {
    this.room.off(RoomEvent.Disconnected, this.onDisconnected);
    this.room.off(RoomEvent.LocalTrackRepublishFailed, this.onRepublishFailed);
    this._wanted = false;
    await this.serial(async () => {
      try {
        if (this._ownedTrack) await this.closeOwned();
        else if (this._cameraEnabled)
          await this.room.localParticipant?.setCameraEnabled(false);
      } catch (e) {
        log(`closing the camera on dispose failed: ${String(e)}`);
      }
      await this.binding.dispose();
      gravixMarkEffectCamera(this, this.room, false);
      this._disposed = true;
      this._cameraEnabled = false;
    });
    this.listeners.clear();
  }
}
