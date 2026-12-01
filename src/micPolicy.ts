// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { androidAudioFor } from './android/bindings';
import { gravixMicMute, type GravixMicMute } from './android/micMute';
import {
  iosFeature,
  iosMuteStopsMicTrack,
  iosReleaseCaptureClose,
  iosSetCaptureClosed,
} from './ios/iosAudio';

/**
 * Mute releases the microphone, as the room default (Flutter 0.12.1+
 * `GravixRoomService(muteReleasesMic: true)`), wired into EVERY gravix-rtc
 * Room (also the ones GravixJoin creates) by {@link installRoomMicHooks}, which
 * `registerGlobals()` runs. One-flag rollback:
 * `registerGlobals({ muteReleasesMic: false })` (or
 * `GravixMicRelease.setMuteReleasesMic(false)` at run time).
 *
 * - iOS (only with the Gravix audio device, Info.plist `GravixAudioDevice`;
 *   with WebRTC's built-in device `muteReleasesMic` is unsupported and the
 *   policy does nothing): every local mic mute closes the mic input of the
 *   Gravix audio device (`setCaptureClosed`), so the OS mic indicator goes
 *   off; an unmute reopens it at once. This is the ONLY mute path: the track
 *   is not also stopped (`stopOnMute`; react-native-webrtc 155's WebRTC keeps
 *   recording under a track stop, which only disables the track, and the
 *   unmute then paid a getUserMedia). Rollback: Info.plist
 *   `GravixMuteStopsMicTrack` = YES (`iosStopTrackOnMute` on the policy is an
 *   internal / test override). The close survives WebRTC's recording stop / start, so a muted
 *   mic republished after a reconnect never opens the input; it ends with an
 *   unmute, a fresh unmuted publish, or when the muted publication ends for
 *   good (final unpublish of a stopped track, room left: `releaseCaptureClose`,
 *   applied once WebRTC stops recording).
 * - Android: every local mic mute closes the hardware recorder and every
 *   unmute reopens it (`GravixMicMute.setCaptureClosed`, the native capture
 *   seam; react-native-webrtc 155's WebRTC keeps recording under a plain
 *   mute). A mic published while already muted (also a reconnect republish)
 *   gets its recorder closed (`GravixMicMute.closeMutedCapture`). A core mute during a voice-only music mute
 *   hands the mute to the core; leaving the room gives the engine mute back.
 */
export type MicPolicyPlatform = 'android' | 'ios' | null;

type PubLike = {
  source?: string;
  isMuted?: boolean;
  track?: MicTrack;
};
type MicTrack = {
  isMuted: boolean;
  isUserProvided?: boolean;
  stopOnMute?: boolean;
  mediaStreamTrack: { enabled: boolean; readyState?: string; stop?(): void };
  mute(): Promise<unknown>;
  unmute(): Promise<unknown>;
};
type RoomLike = {
  /** gravix-rtc `ConnectionState` ('reconnecting' while a full reconnect republishes). */
  state?: string;
  localParticipant?: {
    audioTrackPublications?: Map<string, PubLike>;
  };
};

const MIC = 'microphone';
const RECONNECTING = new Set(['reconnecting', 'signalReconnecting']);

function defaultPlatform(): MicPolicyPlatform {
  if (androidAudioFor('muteReleasesMic')) return 'android';
  if (iosFeature('muteReleasesMic')) return 'ios';
  return null;
}

export class GravixRoomMicPolicy {
  constructor(
    private readonly platform: () => MicPolicyPlatform = defaultPlatform,
    private readonly mic: GravixMicMute = gravixMicMute,
    private readonly iosCapture: (
      closed: boolean
    ) => Promise<unknown> = iosSetCaptureClosed,
    private readonly iosRelease: () => Promise<unknown> = iosReleaseCaptureClose,
    private readonly iosStopsTrackDefault: () => boolean = iosMuteStopsMicTrack
  ) {}

  /**
   * iOS rollback: also stop the mic track on mute (`stopOnMute`, the 0.2.0
   * beta double path). null (default) = Info.plist `GravixMuteStopsMicTrack`.
   */
  iosStopTrackOnMute: boolean | null = null;

  /** Whether an iOS mic gets `stopOnMute` (releasesMic AND the rollback flag). */
  iosStopsTrackOnMute(): boolean {
    if (!this.releasesMic) return false;
    if (this.iosStopTrackOnMute !== null) return this.iosStopTrackOnMute;
    try {
      return this.iosStopsTrackDefault();
    } catch {
      return false;
    }
  }

  /** Rooms whose muted mic holds the iOS device mic close (one device per process). */
  private readonly iosClosedBy = new Set<RoomLike>();
  /** Rooms that unpublished a muted mic and kept it (it may be published again), with the track. */
  private readonly iosKeptMuted = new Map<RoomLike, MicTrack | undefined>();

  /** iOS mic close / reopen; never throws. */
  private iosClose(closed: boolean, room?: RoomLike): void {
    if (closed) {
      if (room) this.iosClosedBy.add(room);
    } else {
      this.iosClosedBy.clear(); // the device mic is open for every room again
    }
    try {
      this.iosCapture(closed)?.catch?.(() => {});
    } catch {
      // the policy must never break the room's event flow
    }
  }

  /**
   * iOS: [room]'s muted publication ended for good. The device close ends once
   * WebRTC stops recording (no input opens before), unless another room's
   * muted mic still holds it. Never throws.
   */
  private iosReleaseFor(room: RoomLike): void {
    if (!this.iosClosedBy.delete(room) || this.iosClosedBy.size > 0) return;
    try {
      this.iosRelease()?.catch?.(() => {});
    } catch {
      // the policy must never break the room's event flow
    }
  }

  /** Mute releases the mic (default true). Mirrors the Android engine flag. */
  get releasesMic(): boolean {
    return this.mic.muteReleasesMic;
  }
  set releasesMic(on: boolean) {
    this.mic.muteReleasesMic = on;
  }

  /**
   * True while the local mic is muted: the core mute (`track.isMuted`) OR a
   * voice-only music mute (Android), which the core does not see.
   */
  isMicMuted(room: RoomLike): boolean {
    if (this.mic.muteKind !== 'none') return true;
    let muted = false;
    room.localParticipant?.audioTrackPublications?.forEach((p) => {
      if (p.source === MIC && (p.track?.isMuted ?? p.isMuted)) muted = true;
    });
    return muted;
  }

  /** Voice-only mute changes (the core's TrackMuted / TrackUnmuted cover the rest). */
  onMicMuteChanged(fn: () => void): () => void {
    return this.mic.onChange(fn);
  }

  /** Room event tap (installed on `Room.prototype.emit`). Never throws into the core. */
  onRoomEvent(room: RoomLike, event: string, args: unknown[]): void {
    const platform = this.platform();
    if (!platform) return;
    switch (event) {
      case 'localTrackPublished': {
        const pub = args[0] as PubLike | undefined;
        if (pub?.source !== MIC || !pub.track) return;
        // a fresh unmuted mic must never inherit a mute close of an earlier publication
        if (platform === 'android' && !pub.track.isMuted)
          this.mic.setCaptureClosed?.(false)?.catch(() => {});
        if (platform === 'ios') this.iosKeptMuted.delete(room);
        if (platform === 'ios' && !pub.track.isMuted) this.iosClose(false);
        // (iOS, muted: a reconnect republish; the device close held through
        // WebRTC's recording restart, the mic never opened)
        if (!this.releasesMic) return;
        this.onMicPublished(platform, pub.track, room);
        return;
      }
      case 'localTrackUnpublished': {
        const pub = args[0] as PubLike | undefined;
        // unpublished while muted (seat leave): the mute close ends with the publication
        if (platform === 'android' && pub?.source === MIC)
          this.mic.setCaptureClosed?.(false)?.catch(() => {});
        // iOS: a full reconnect unpublishes and republishes the same live
        // track (state 'reconnecting', track not stopped): the close stays, so
        // the muted republish never opens the mic. A final unpublish stops
        // the track (seat leave, room.disconnect()): release. A live muted
        // track that is kept (reconnect, disconnect(false), unpublishTrack(t,
        // false)) may be published again: the close stays until an unmute or
        // an unmuted publish.
        if (platform === 'ios' && pub?.source === MIC) {
          const ended =
            !pub.track || pub.track.mediaStreamTrack?.readyState === 'ended';
          if (ended && !RECONNECTING.has(room.state ?? ''))
            this.iosReleaseFor(room);
          else if (pub.track?.isMuted) this.iosKeptMuted.set(room, pub.track);
        }
        return;
      }
      case 'trackMuted': {
        const pub = args[0] as PubLike | undefined;
        if (platform === 'ios') {
          if (
            this.releasesMic &&
            pub?.source === MIC &&
            args[1] === room.localParticipant
          )
            this.iosClose(true, room);
          return;
        }
        if (
          platform !== 'android' ||
          pub?.source !== MIC ||
          !pub.track ||
          args[1] !== room.localParticipant
        )
          return;
        this.mic.coreMuted(pub.track).catch(() => {});
        if (this.releasesMic)
          this.mic.setCaptureClosed?.(true)?.catch(() => {});
        return;
      }
      case 'trackUnmuted': {
        const pub = args[0] as PubLike | undefined;
        if (pub?.source !== MIC || args[1] !== room.localParticipant) return;
        if (platform === 'ios') this.iosClose(false);
        else this.mic.setCaptureClosed?.(false)?.catch(() => {});
        return;
      }
      case 'disconnected':
        if (platform === 'android') this.mic.leave().catch(() => {});
        // iOS: the room left; its close ends once WebRTC stops recording
        // (not while another room's muted mic still holds it, and not when
        // the room kept its live muted mic: a connect() during a reconnect
        // runs disconnect(false) and the app may publish that mic again)
        // A failed reconnect unpublishes the mic while still 'reconnecting'
        // and stops it: the kept track has ended, so the close ends too
        // (2026-12-01 review; else the gate stayed closed with no room).
        if (platform === 'ios') {
          const kept = this.iosKeptMuted.has(room);
          const t = this.iosKeptMuted.get(room);
          this.iosKeptMuted.delete(room);
          const keptEnded =
            kept &&
            t?.mediaStreamTrack?.readyState === 'ended' &&
            !this.iosStopsTrackOnMute();
          if (kept && !keptEnded) this.iosClosedBy.delete(room);
          else this.iosReleaseFor(room);
        }
        return;
    }
  }

  private onMicPublished(
    platform: 'android' | 'ios',
    track: MicTrack,
    room: RoomLike
  ): void {
    if (platform === 'ios') {
      if (this.iosStopsTrackOnMute()) {
        // rollback (GravixMuteStopsMicTrack): the track stop as a second path
        track.stopOnMute = true;
        const mst = track.mediaStreamTrack;
        if (
          track.isMuted &&
          !track.isUserProvided &&
          mst.readyState !== 'ended'
        )
          mst.stop?.();
      }
      if (track.isMuted) this.iosClose(true, room);
      return;
    }
    if (track.isMuted) this.mic.closeMutedCapture(track).catch(() => {});
  }
}

/** Process-wide policy (one audio device module per process). */
export const gravixRoomMicPolicy = new GravixRoomMicPolicy();

const PATCHED = '__gravixMicHooks';

/**
 * Taps [RoomClass]'s `emit` so the policy sees every room's events, the Rooms
 * GravixJoin builds included. Idempotent; the original emit always runs.
 */
export function installRoomMicHooks(
  RoomClass: unknown,
  handler: (room: RoomLike, event: string, args: unknown[]) => void = (
    r,
    e,
    a
  ) => gravixRoomMicPolicy.onRoomEvent(r, e, a)
): boolean {
  const proto = (RoomClass as { prototype?: Record<string, unknown> })
    ?.prototype;
  if (!proto || typeof proto.emit !== 'function' || proto[PATCHED]) {
    return false;
  }
  const original = proto.emit as (...a: unknown[]) => boolean;
  proto.emit = function (this: RoomLike, event: string, ...args: unknown[]) {
    const r = original.call(this, event, ...args);
    try {
      handler(this, event, args);
    } catch {
      // the policy must never break the room's event flow
    }
    return r;
  };
  Object.defineProperty(proto, PATCHED, { value: true });
  return true;
}
