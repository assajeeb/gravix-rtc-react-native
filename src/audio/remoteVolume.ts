// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Default volume of remote audio tracks (`AudioSession.setDefaultRemoteAudioTrackVolume`).
 *
 * react-native-webrtc 155 has no native default track volume, so the value is
 * applied in JS: every remote audio track a gravix-rtc Room subscribes to after
 * the call gets `MediaStreamTrack._setVolume(volume)` (react-native-webrtc's
 * per-track playout gain). 1 = unchanged (nothing is called).
 */
let defaultVolume = 1;

type TrackLike = {
  kind?: string;
  mediaStreamTrack?: { kind?: string; _setVolume?: (v: number) => void };
};

/** Sets the volume (0..10) for remote audio tracks subscribed after this call. */
export function setDefaultRemoteVolume(volume: number): void {
  if (!Number.isFinite(volume) || volume < 0) return;
  defaultVolume = Math.min(volume, 10);
}

export function getDefaultRemoteVolume(): number {
  return defaultVolume;
}

/** Applies the default volume to one subscribed track. Never throws. */
export function applyDefaultRemoteVolume(track: unknown): void {
  if (defaultVolume === 1) return;
  const t = track as TrackLike | undefined;
  const mst = t?.mediaStreamTrack;
  if (!mst || (t?.kind ?? mst.kind) !== 'audio') return;
  try {
    mst._setVolume?.(defaultVolume);
  } catch {
    // a track that went away meanwhile keeps its volume
  }
}

const PATCHED = '__gravixRemoteVolume';

/** Taps [RoomClass]'s `emit` for `trackSubscribed`. Idempotent; the original emit always runs. */
export function installRemoteVolumeHook(RoomClass: unknown): boolean {
  const proto = (RoomClass as { prototype?: Record<string, unknown> })
    ?.prototype;
  if (!proto || typeof proto.emit !== 'function' || proto[PATCHED]) {
    return false;
  }
  const original = proto.emit as (...a: unknown[]) => boolean;
  proto.emit = function (this: unknown, event: string, ...args: unknown[]) {
    const r = original.call(this, event, ...args);
    if (event === 'trackSubscribed') applyDefaultRemoteVolume(args[0]);
    return r;
  };
  Object.defineProperty(proto, PATCHED, { value: true });
  return true;
}
