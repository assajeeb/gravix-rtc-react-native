"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { androidAudioFor } from "./android/bindings.js";
import { gravixMicMute } from "./android/micMute.js";
import { iosFeature, iosMuteStopsMicTrack, iosReleaseCaptureClose, iosSetCaptureClosed } from "./ios/iosAudio.js";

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

const MIC = 'microphone';
const RECONNECTING = new Set(['reconnecting', 'signalReconnecting']);
function defaultPlatform() {
  if (androidAudioFor('muteReleasesMic')) return 'android';
  if (iosFeature('muteReleasesMic')) return 'ios';
  return null;
}
export class GravixRoomMicPolicy {
  constructor(platform = defaultPlatform, mic = gravixMicMute, iosCapture = iosSetCaptureClosed, iosRelease = iosReleaseCaptureClose, iosStopsTrackDefault = iosMuteStopsMicTrack) {
    this.platform = platform;
    this.mic = mic;
    this.iosCapture = iosCapture;
    this.iosRelease = iosRelease;
    this.iosStopsTrackDefault = iosStopsTrackDefault;
  }

  /**
   * iOS rollback: also stop the mic track on mute (`stopOnMute`, the 0.2.0
   * beta double path). null (default) = Info.plist `GravixMuteStopsMicTrack`.
   */
  iosStopTrackOnMute = null;

  /** Whether an iOS mic gets `stopOnMute` (releasesMic AND the rollback flag). */
  iosStopsTrackOnMute() {
    if (!this.releasesMic) return false;
    if (this.iosStopTrackOnMute !== null) return this.iosStopTrackOnMute;
    try {
      return this.iosStopsTrackDefault();
    } catch {
      return false;
    }
  }

  /** Rooms whose muted mic holds the iOS device mic close (one device per process). */
  iosClosedBy = new Set();
  /** Rooms that unpublished a muted mic and kept it (it may be published again), with the track. */
  iosKeptMuted = new Map();

  /** iOS mic close / reopen; never throws. */
  iosClose(closed, room) {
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
  iosReleaseFor(room) {
    if (!this.iosClosedBy.delete(room) || this.iosClosedBy.size > 0) return;
    try {
      this.iosRelease()?.catch?.(() => {});
    } catch {
      // the policy must never break the room's event flow
    }
  }

  /** Mute releases the mic (default true). Mirrors the Android engine flag. */
  get releasesMic() {
    return this.mic.muteReleasesMic;
  }
  set releasesMic(on) {
    this.mic.muteReleasesMic = on;
  }

  /**
   * True while the local mic is muted: the core mute (`track.isMuted`) OR a
   * voice-only music mute (Android), which the core does not see.
   */
  isMicMuted(room) {
    if (this.mic.muteKind !== 'none') return true;
    let muted = false;
    room.localParticipant?.audioTrackPublications?.forEach(p => {
      if (p.source === MIC && (p.track?.isMuted ?? p.isMuted)) muted = true;
    });
    return muted;
  }

  /** Voice-only mute changes (the core's TrackMuted / TrackUnmuted cover the rest). */
  onMicMuteChanged(fn) {
    return this.mic.onChange(fn);
  }

  /** Room event tap (installed on `Room.prototype.emit`). Never throws into the core. */
  onRoomEvent(room, event, args) {
    const platform = this.platform();
    if (!platform) return;
    switch (event) {
      case 'localTrackPublished':
        {
          const pub = args[0];
          if (pub?.source !== MIC || !pub.track) return;
          // a fresh unmuted mic must never inherit a mute close of an earlier publication
          if (platform === 'android' && !pub.track.isMuted) this.mic.setCaptureClosed?.(false)?.catch(() => {});
          if (platform === 'ios') this.iosKeptMuted.delete(room);
          if (platform === 'ios' && !pub.track.isMuted) this.iosClose(false);
          // (iOS, muted: a reconnect republish; the device close held through
          // WebRTC's recording restart, the mic never opened)
          if (!this.releasesMic) return;
          this.onMicPublished(platform, pub.track, room);
          return;
        }
      case 'localTrackUnpublished':
        {
          const pub = args[0];
          // unpublished while muted (seat leave): the mute close ends with the publication
          if (platform === 'android' && pub?.source === MIC) this.mic.setCaptureClosed?.(false)?.catch(() => {});
          // iOS: a full reconnect unpublishes and republishes the same live
          // track (state 'reconnecting', track not stopped): the close stays, so
          // the muted republish never opens the mic. A final unpublish stops
          // the track (seat leave, room.disconnect()): release. A live muted
          // track that is kept (reconnect, disconnect(false), unpublishTrack(t,
          // false)) may be published again: the close stays until an unmute or
          // an unmuted publish.
          if (platform === 'ios' && pub?.source === MIC) {
            const ended = !pub.track || pub.track.mediaStreamTrack?.readyState === 'ended';
            if (ended && !RECONNECTING.has(room.state ?? '')) this.iosReleaseFor(room);else if (pub.track?.isMuted) this.iosKeptMuted.set(room, pub.track);
          }
          return;
        }
      case 'trackMuted':
        {
          const pub = args[0];
          if (platform === 'ios') {
            if (this.releasesMic && pub?.source === MIC && args[1] === room.localParticipant) this.iosClose(true, room);
            return;
          }
          if (platform !== 'android' || pub?.source !== MIC || !pub.track || args[1] !== room.localParticipant) return;
          this.mic.coreMuted(pub.track).catch(() => {});
          if (this.releasesMic) this.mic.setCaptureClosed?.(true)?.catch(() => {});
          return;
        }
      case 'trackUnmuted':
        {
          const pub = args[0];
          if (pub?.source !== MIC || args[1] !== room.localParticipant) return;
          if (platform === 'ios') this.iosClose(false);else this.mic.setCaptureClosed?.(false)?.catch(() => {});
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
          const keptEnded = kept && t?.mediaStreamTrack?.readyState === 'ended' && !this.iosStopsTrackOnMute();
          if (kept && !keptEnded) this.iosClosedBy.delete(room);else this.iosReleaseFor(room);
        }
        return;
    }
  }
  onMicPublished(platform, track, room) {
    if (platform === 'ios') {
      if (this.iosStopsTrackOnMute()) {
        // rollback (GravixMuteStopsMicTrack): the track stop as a second path
        track.stopOnMute = true;
        const mst = track.mediaStreamTrack;
        if (track.isMuted && !track.isUserProvided && mst.readyState !== 'ended') mst.stop?.();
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
export function installRoomMicHooks(RoomClass, handler = (r, e, a) => gravixRoomMicPolicy.onRoomEvent(r, e, a)) {
  const proto = RoomClass?.prototype;
  if (!proto || typeof proto.emit !== 'function' || proto[PATCHED]) {
    return false;
  }
  const original = proto.emit;
  proto.emit = function (event, ...args) {
    const r = original.call(this, event, ...args);
    try {
      handler(this, event, args);
    } catch {
      // the policy must never break the room's event flow
    }
    return r;
  };
  Object.defineProperty(proto, PATCHED, {
    value: true
  });
  return true;
}
//# sourceMappingURL=micPolicy.js.map