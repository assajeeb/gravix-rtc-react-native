// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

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
import { VideoPreset } from 'gravix-rtc';
import { Platform } from 'react-native';
import { nativeModuleOrNull } from '../native/module';
import { gravixLog } from './sdkLogs';

type CameraPublishOptions = NonNullable<
  Parameters<Room['localParticipant']['publishTrack']>[1]
>;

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

const UNISOC = /unisoc|spreadtrum/i;

/** Android thermal status SEVERE (PowerManager.THERMAL_STATUS_SEVERE). */
const ANDROID_THERMAL_SEVERE = 3;
/** iOS NSProcessInfoThermalStateSerious. */
const IOS_THERMAL_SERIOUS = 2;

/**
 * The tier rules:
 * - low: low-RAM device or under 3000 MB RAM;
 * - high: Android with >= 7000 MB, >= 8 cores, a hardware 720p30 H.264
 *   encoder and no Unisoc / Spreadtrum SoC; iOS with >= 3500 MB;
 * - standard: everything else.
 * A hot device (Android severe or worse, iOS serious or worse) drops one tier.
 */
export function gravixTierFor(info: GravixDeviceInfo): GravixDeviceTier {
  let tier: GravixDeviceTier;
  if (info.isLowRamDevice || info.totalRamMb < 3000) {
    tier = 'low';
  } else if (info.platform === 'ios') {
    tier = info.totalRamMb >= 3500 ? 'high' : 'standard';
  } else {
    const unisoc =
      UNISOC.test(info.socManufacturer ?? '') ||
      UNISOC.test(info.socModel ?? '') ||
      UNISOC.test(info.hardware ?? '');
    tier =
      info.totalRamMb >= 7000 &&
      info.cpuCores >= 8 &&
      info.hwAvcMax720p30 &&
      !unisoc
        ? 'high'
        : 'standard';
  }
  const hot =
    info.platform === 'ios'
      ? info.thermalStatus >= IOS_THERMAL_SERIOUS
      : info.thermalStatus >= ANDROID_THERMAL_SEVERE;
  if (hot) tier = tier === 'high' ? 'standard' : 'low';
  return tier;
}

let infoPromise: Promise<GravixDeviceInfo | null> | undefined;

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function normalise(raw: unknown): GravixDeviceInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const platform =
    r.platform === 'ios' || r.platform === 'android'
      ? r.platform
      : Platform.OS === 'ios'
        ? 'ios'
        : 'android';
  return {
    platform,
    totalRamMb: Math.round(num(r.totalRamMb, 0)),
    isLowRamDevice: r.isLowRamDevice === true,
    cpuCores: num(r.cpuCores, 0),
    socManufacturer: str(r.socManufacturer),
    socModel: str(r.socModel),
    hardware: str(r.hardware),
    sdkInt: num(r.sdkInt, 0),
    hwAvcMax720p30: r.hwAvcMax720p30 === true,
    thermalStatus: num(r.thermalStatus, -1),
  };
}

async function readInfo(): Promise<GravixDeviceInfo | null> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    gravixLog(
      'info',
      `[gravix-video] device tier: platform ${Platform.OS} has no device check; using standard`
    );
    return null;
  }
  const native = nativeModuleOrNull();
  if (!native || typeof native.getDeviceInfo !== 'function') {
    gravixLog(
      'info',
      '[gravix-video] device tier: native getDeviceInfo is missing (module not linked or older build); using standard'
    );
    return null;
  }
  try {
    const info = normalise(await native.getDeviceInfo());
    if (!info) {
      gravixLog(
        'warn',
        '[gravix-video] device tier: getDeviceInfo gave no facts; using standard'
      );
    }
    return info;
  } catch (e) {
    gravixLog(
      'warn',
      `[gravix-video] device tier: getDeviceInfo failed (${String(e)}); using standard`
    );
    return null;
  }
}

/**
 * The device facts (read once, cached), or null when they cannot be read
 * (web, native module missing or an older native build).
 */
export function getGravixDeviceInfo(): Promise<GravixDeviceInfo | null> {
  if (!infoPromise) {
    infoPromise = readInfo().then((info) => {
      if (info) {
        gravixLog(
          'info',
          `[gravix-video] device ${info.platform} ram=${info.totalRamMb}MB lowRam=${info.isLowRamDevice} cores=${info.cpuCores} soc=${info.socManufacturer}/${info.socModel} hw=${info.hardware} sdk=${info.sdkInt} hwAvc720p30=${info.hwAvcMax720p30} thermal=${info.thermalStatus} -> tier ${gravixTierFor(info)}`
        );
      }
      return info;
    });
  }
  return infoPromise;
}

/**
 * This device's video tier ('standard' when it cannot be read). The facts are
 * cached, the thermal status included: it is the one read at the first call.
 */
export async function getGravixDeviceTier(): Promise<GravixDeviceTier> {
  const info = await getGravixDeviceInfo();
  return info ? gravixTierFor(info) : 'standard';
}

/**
 * Camera capture + publish settings per tier (pure, no device read). Every layer
 * runs at the top layer's frame rate: with mixed layer frame rates a relay bug
 * kept cross-region viewers on the lowest layer (Pakhi Live device_tier note).
 */
export function gravixVideoProfileFor(
  tier: GravixDeviceTier,
  codec?: 'h264' | 'vp8'
): GravixVideoProfile {
  let shortSide: number;
  let captureFps: number;
  let maxBitrate: number;
  let layers: VideoPreset[];
  // 0.7.1: the defaults match the Flutter SDK (gravix_rtc 0.14.0
  // GravixRoomService / GravixPublishPresets): 540p @24 fps, top 800 kbps, one
  // 180p rung at 160 kbps on the same frame rate. A lower top target also
  // ramps sooner on long-RTT paths.
  switch (tier) {
    case 'high':
      shortSide = 720;
      captureFps = 30;
      maxBitrate = 1_500_000;
      layers = [new VideoPreset(320, 180, 160_000, 30)];
      break;
    case 'low':
      shortSide = 540;
      captureFps = 24;
      maxBitrate = 600_000;
      layers = [new VideoPreset(320, 180, 160_000, 24)];
      break;
    default:
      shortSide = 540;
      captureFps = 24;
      maxBitrate = 800_000;
      layers = [new VideoPreset(320, 180, 160_000, 24)];
  }
  const publishOptions: CameraPublishOptions = {
    simulcast: true,
    videoEncoding: { maxBitrate, maxFramerate: captureFps },
    degradationPreference: 'balanced',
    videoSimulcastLayers: layers,
  };
  if (codec) publishOptions.videoCodec = codec;
  return { tier, shortSide, captureFps, publishOptions };
}

/**
 * Camera settings for this device (or for `options.tier`), ready for
 * `new GravixRoomCamera(room, { shortSide, captureFps, publishOptions })`.
 */
export async function getGravixVideoProfile(
  options: GravixVideoProfileOptions = {}
): Promise<GravixVideoProfile> {
  const tier = options.tier ?? (await getGravixDeviceTier());
  return gravixVideoProfileFor(tier, options.codec);
}

/** Tests only: forget the cached device facts. */
export function __resetGravixDeviceInfoForTests(): void {
  infoPromise = undefined;
}
