/**
 * Per-device video quality: strong phones publish 720p / 30 fps, weak ones a
 * lighter 540p profile. The generic, in-package version of the Pakhi Live
 * app's own `DeviceTier` + `_videoPublishOptions` (package-first rule).
 *
 * ```ts
 * const p = await getGravixVideoProfile({ codec: 'h264' });
 * const camera = new GravixRoomCamera(room, {
 *   shortSide: p.shortSide,
 *   captureFps: p.captureFps,
 *   publishOptions: p.publishOptions,
 * });
 * ```
 *
 * The native module only reads the device (`getDeviceInfo`); the rules are
 * {@link gravixTierFor}, a pure function.
 */
import type { Room } from 'gravix-rtc';
type CameraPublishOptions = NonNullable<Parameters<Room['localParticipant']['publishTrack']>[1]>;
export type GravixDeviceTier = 'high' | 'standard' | 'low';
/** Raw device facts read by the native module. */
export interface GravixDeviceInfo {
    platform: 'android' | 'ios';
    /** Total RAM in MB (Android `MemoryInfo.totalMem`, iOS `physicalMemory`). */
    totalRamMb: number;
    /** Android `ActivityManager.isLowRamDevice`; always false on iOS. */
    isLowRamDevice: boolean;
    cpuCores: number;
    /** Android 12+ `Build.SOC_MANUFACTURER`, else ''. iOS: 'apple'. */
    socManufacturer: string;
    /** Android 12+ `Build.SOC_MODEL`, else ''. */
    socModel: string;
    /** Android `Build.HARDWARE`; '' on iOS. */
    hardware: string;
    /** Android API level; 0 on iOS. */
    sdkInt: number;
    /** A hardware H.264 encoder takes 720x1280 at 30 fps. Always true on iOS. */
    hwAvcMax720p30: boolean;
    /**
     * Android: `PowerManager.currentThermalStatus` (0 none … 3 severe … 6
     * shutdown; -1 below API 29). iOS: `NSProcessInfoThermalState` (0 nominal,
     * 1 fair, 2 serious, 3 critical).
     */
    thermalStatus: number;
}
export interface GravixVideoProfile {
    tier: GravixDeviceTier;
    /** For {@link GravixRoomCameraOptions.shortSide}. */
    shortSide: number;
    /** For {@link GravixRoomCameraOptions.captureFps}. */
    captureFps: number;
    /** For {@link GravixRoomCameraOptions.publishOptions}. */
    publishOptions: CameraPublishOptions;
}
export interface GravixVideoProfileOptions {
    /** Skip the device check and use this tier. */
    tier?: GravixDeviceTier;
    /** Sets `publishOptions.videoCodec`; omitted = the room's publishDefaults codec. */
    codec?: 'h264' | 'vp8';
}
/**
 * The tier rules:
 * - low: low-RAM device or under 3000 MB RAM;
 * - high: Android with >= 7000 MB, >= 8 cores, a hardware 720p30 H.264
 *   encoder and no Unisoc / Spreadtrum SoC; iOS with >= 3500 MB;
 * - standard: everything else.
 * A hot device (Android severe or worse, iOS serious or worse) drops one tier.
 */
export declare function gravixTierFor(info: GravixDeviceInfo): GravixDeviceTier;
/**
 * The device facts (read once, cached), or null when they cannot be read
 * (web, native module missing or an older native build).
 */
export declare function getGravixDeviceInfo(): Promise<GravixDeviceInfo | null>;
/**
 * This device's video tier ('standard' when it cannot be read). The facts are
 * cached, the thermal status included: it is the one read at the first call.
 */
export declare function getGravixDeviceTier(): Promise<GravixDeviceTier>;
/**
 * Camera capture + publish settings per tier (pure, no device read). Every layer
 * runs at the top layer's frame rate: with mixed layer frame rates a relay bug
 * kept cross-region viewers on the lowest layer (Pakhi Live device_tier note).
 */
export declare function gravixVideoProfileFor(tier: GravixDeviceTier, codec?: 'h264' | 'vp8'): GravixVideoProfile;
/**
 * Camera settings for this device (or for `options.tier`), ready for
 * `new GravixRoomCamera(room, { shortSide, captureFps, publishOptions })`.
 */
export declare function getGravixVideoProfile(options?: GravixVideoProfileOptions): Promise<GravixVideoProfile>;
/** Tests only: forget the cached device facts. */
export declare function __resetGravixDeviceInfoForTests(): void;
export {};
//# sourceMappingURL=videoQuality.d.ts.map