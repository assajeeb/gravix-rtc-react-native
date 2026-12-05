"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { androidAudioFor } from "../android/bindings.js";
import { gravixMicMute } from "../android/micMute.js";
import { gravixAndroidAudioBridge } from "../android/nativeAudio.js";
import { gravixRoomMicPolicy } from "../micPolicy.js";
import { unsupported, unsupportedAsync } from "../unsupported.js";
import { iosRecorderState, iosFeature } from "../ios/iosAudio.js";
/**
 * Mute releases the microphone (Flutter 0.12.1/0.12.2
 * `GravixRoomService(muteReleasesMic: true)`): muting stops and closes the
 * platform recorder so the OS mic indicator goes off, and an unmute reopens it.
 *
 * ON BY DEFAULT and applied to every Room automatically (`registerGlobals()`
 * installs the room hook, see src/micPolicy.ts): on iOS the Gravix audio
 * device closes the mic input (the track stays live; Info.plist
 * `GravixMuteStopsMicTrack` = YES also stops the track), Android mics published while muted get their recorder closed. Rollback:
 * `registerGlobals({ muteReleasesMic: false })`.
 *
 * Android: under room music a mute through `GravixRoomMusic.setMicMuted(true)`
 * is voice-only (no mute signal, the song keeps going out) and releases the
 * recorder; {@link GravixMicRelease.isMicMuted} reports it (`track.isMuted`
 * stays false). iOS: no voice-only mute; the song stops for listeners under a
 * mute. {@link GravixMicRelease.getRecorderState} reads WebRTC's audio engine.
 */
function micTracks(room) {
  const out = [];
  const lp = room.localParticipant;
  lp.audioTrackPublications?.forEach(pub => {
    if (pub.source === 'microphone' && pub.track) out.push(pub.track);
  });
  return out;
}
export const GravixMicRelease = {
  /**
   * Android: with this on, a mute through `GravixRoomMusic.setMicMuted(true)`
   * while music plays zeroes only the voice and releases the recorder
   * (`continueWhileMicReleased`), and the song keeps reaching the room. Off
   * gives a released recorder back. iOS: a mute closes the mic in the Gravix
   * audio device.
   */
  async setMuteReleasesMic(on) {
    if (androidAudioFor('muteReleasesMic')) {
      gravixRoomMicPolicy.releasesMic = on;
      if (!on) await gravixMicMute.unreleaseKeepingMute();
      return;
    }
    if (!iosFeature('muteReleasesMic')) return unsupportedAsync('muteReleasesMic', 'setMuteReleasesMic');
    gravixRoomMicPolicy.releasesMic = on;
  },
  /**
   * Android: while a mute holds the recorder closed (no song), WebRTC gets no audio
   * frames at all (its echo canceller / gain control pause, as when Flutter stops
   * the track) instead of clocked silence. Default true; false = 0.3.0 behaviour.
   * Resolves false where it does not apply (iOS, no native module).
   */
  async setHoldWhileMuted(on) {
    const b = androidAudioFor('muteReleasesMic') ? gravixAndroidAudioBridge() : null;
    if (!b) return false;
    return (await b.call('setMuteCloseHold', {
      on
    })) === on;
  },
  /** Whether a mute releases the mic (default true, as Flutter 0.12.1+). */
  get muteReleasesMic() {
    return gravixRoomMicPolicy.releasesMic;
  },
  /** The local mic is muted: the core mute or an Android voice-only music mute. */
  isMicMuted(room) {
    return gravixRoomMicPolicy.isMicMuted(room);
  },
  /** Voice-only mute changes (pair with the core's TrackMuted / TrackUnmuted). */
  onMicMuteChanged(fn) {
    return gravixRoomMicPolicy.onMicMuteChanged(fn);
  },
  /**
   * Applies the setting to the room's published microphone (`stopOnMute`) now.
   * Not needed for new publishes (the room hook does it); kept for a mic
   * published before `setMuteReleasesMic` changed. Returns the count.
   */
  attach(room) {
    if (androidAudioFor('muteReleasesMic')) {
      // Android: a plain mute already stops the recorder (engine path); no stopOnMute
      return 0;
    }
    if (!iosFeature('muteReleasesMic')) {
      unsupported('muteReleasesMic', 'attach');
    }
    const tracks = micTracks(room);
    // GxAudioDevice closes the mic natively; the track is stopped too only with the
    // Info.plist rollback GravixMuteStopsMicTrack = YES (2026-12-01)
    for (const t of tracks) t.stopOnMute = gravixRoomMicPolicy.iosStopsTrackOnMute();
    return tracks.length;
  },
  /** iOS: the recorder as WebRTC's audio engine sees it. */
  getRecorderState() {
    if (!iosFeature('muteReleasesMic')) return unsupportedAsync('muteReleasesMic', 'getRecorderState');
    return iosRecorderState();
  }
};
//# sourceMappingURL=micRelease.js.map