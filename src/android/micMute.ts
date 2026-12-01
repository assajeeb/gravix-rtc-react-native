// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { asMap, gravixAndroidAudioBridge } from './nativeAudio';

/**
 * Mute that releases the OS microphone (Flutter SDK 0.12.1 / 0.12.2, Android).
 *
 * In React Native a plain mute of a published mic (`LocalAudioTrack.mute()`
 * of the gravix-rtc core = `MediaStreamTrack.enabled = false`) does not stop
 * the AudioRecord of react-native-webrtc 155's WebRTC build. The Gravix
 * capture seam closes it instead: {@link GravixMicMute.setCaptureClosed}
 * (the room mic policy calls it on every local mic mute / unmute) stops the
 * hardware recorder while WebRTC's record thread keeps clocking silence, so
 * the OS mic indicator goes off (0.12.1 behaviour). Two cases need more,
 * ported here over the native primitives (`setMicrophoneMute`,
 * `setRecorderReleased`, `recorderNativeState`, `setCaptureClosed`):
 *
 * 1. Room music under a mute ({@link GravixMicMute.muteForMusic}, 0.12.2,
 *    `continueWhileMicReleased`): the voice is zeroed in the module, then the
 *    hardware recorder is released while WebRTC's record thread keeps
 *    delivering frames (silence + the music, clocked by the mixer). The track
 *    stays enabled and published (no mute signal): the room keeps hearing the
 *    music, the OS mic indicator goes off.
 * 2. A mic published while ALREADY muted ({@link GravixMicMute.closeMutedCapture}):
 *    WebRTC starts the recorder when the send stream is added, muted or not.
 *    With the capture seam the recorder is simply closed; without it (a
 *    native side that lacks `setCaptureClosed`) the stream is unmuted and
 *    muted again once under the module mute, until the recorder is seen
 *    stopped (at most 3 rounds).
 */

/** The parts of a gravix-rtc `LocalAudioTrack` this needs. */
export interface GravixMicTrackLike {
  readonly isMuted: boolean;
  readonly mediaStreamTrack: { enabled: boolean };
  mute(): Promise<unknown>;
  unmute(): Promise<unknown>;
}

export interface GravixMicNative {
  setMicrophoneMute(mute: boolean): Promise<boolean>;
  setRecorderReleased(
    released: boolean,
    opts?: { waitOpen?: boolean; timeoutMs?: number }
  ): Promise<boolean>;
  recorderNativeState(): Promise<Record<string, boolean> | null>;
  /** Closes (true) or reopens the hardware recorder for a mute; null: not available. */
  setCaptureClosed?(closed: boolean): Promise<boolean | null>;
}

/** The native primitives through the Android bridge; no-ops (false / null) without it. */
export const bridgeMicNative: GravixMicNative = {
  async setMicrophoneMute(mute) {
    const b = gravixAndroidAudioBridge();
    if (!b) return false;
    return (await b.call('setMicrophoneMute', { mute })) === true;
  },
  async setRecorderReleased(released, opts = {}) {
    const b = gravixAndroidAudioBridge();
    if (!b) return false;
    return (
      (await b.call('setRecorderReleased', {
        released,
        waitOpen: opts.waitOpen ?? false,
        timeoutMs: opts.timeoutMs ?? 1500,
      })) === true
    );
  },
  async recorderNativeState() {
    const b = gravixAndroidAudioBridge();
    if (!b) return null;
    return asMap(await b.call('recorderNativeState')) as Record<
      string,
      boolean
    > | null;
  },
  async setCaptureClosed(closed) {
    const b = gravixAndroidAudioBridge();
    if (!b) return null;
    const r = asMap(await b.call('setCaptureClosed', { closed }));
    return r ? r.ok === true : null;
  },
};

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type GravixMicMuteKind = 'none' | 'voiceOnlyReleased' | 'voiceOnly';

/**
 * Engine-wide state (one audio device module per process), port of Dart
 * `GravixEngineMicMute` + the matching `LocalAudioTrack` flows.
 */
export class GravixMicMute {
  /**
   * `GravixMicRelease.setMuteReleasesMic`: a mute under room music may release
   * the recorder. Default true (Flutter 0.12.1+ `muteReleasesMic`); rollback:
   * `registerGlobals({ muteReleasesMic: false })`.
   */
  muteReleasesMic = true;
  private readonly listeners = new Set<() => void>();
  private engaged = false;
  private recorderReleased = false;
  private kind: GravixMicMuteKind = 'none';
  private owner: GravixMicTrackLike | null = null;

  constructor(
    private readonly native: GravixMicNative = bridgeMicNative,
    private readonly sleep: (ms: number) => Promise<void> = delay,
    private readonly log: (
      level: 'info' | 'warn' | 'error',
      msg: string
    ) => void = () => {}
  ) {}

  get muteKind(): GravixMicMuteKind {
    return this.kind;
  }

  /** Called on every voice-only mute change ({@link muteKind}). Returns the unsubscribe. */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** @internal */
  setKind(kind: GravixMicMuteKind, owner: GravixMicTrackLike | null): void {
    const changed = kind !== this.kind;
    this.kind = kind;
    this.owner = owner;
    if (!changed) return;
    for (const fn of [...this.listeners]) {
      try {
        fn();
      } catch (e) {
        this.log('warn', `mic mute listener failed: ${e}`);
      }
    }
  }

  /**
   * Mute releases the mic (stock WebRTC keeps recording under a track mute):
   * closes / reopens the hardware recorder through the capture seam. Null when
   * the native side has no seam (then nothing changed). Off while
   * {@link muteReleasesMic} is false (the reopen always runs).
   */
  async setCaptureClosed(closed: boolean): Promise<boolean | null> {
    if (!this.native.setCaptureClosed) return null;
    if (closed && !this.muteReleasesMic) return false;
    try {
      return await this.native.setCaptureClosed(closed);
    } catch (e) {
      this.log(
        'warn',
        `mic mute: capture ${closed ? 'close' : 'reopen'} failed: ${e}`
      );
      return null;
    }
  }

  /** The room is gone: a voice-only mute and the module mute are given back. */
  async leave(): Promise<void> {
    await this.setCaptureClosed(false);
    if (this.kind !== 'none') this.setKind('none', null);
    if (this.recorderReleased) await this.restoreRecorder(false);
    await this.release();
  }
  get isEngaged(): boolean {
    return this.engaged;
  }
  get isRecorderReleased(): boolean {
    return this.recorderReleased;
  }

  /** The module mute (PCM zeroed, recorder running). False: not available (no setup / not Android). */
  async engage(): Promise<boolean> {
    let ok = false;
    try {
      ok = await this.native.setMicrophoneMute(true);
    } catch (e) {
      this.log('warn', `engine microphone mute failed: ${e}`);
    }
    this.engaged = ok;
    return ok;
  }

  async releaseRecorder(): Promise<boolean> {
    if (!this.engaged) return false;
    if (this.recorderReleased) return true;
    let ok = false;
    try {
      ok = await this.native.setRecorderReleased(true);
    } catch (e) {
      this.log('warn', `recorder release failed: ${e}`);
    }
    this.recorderReleased = ok;
    return ok;
  }

  async restoreRecorder(waitOpen: boolean): Promise<boolean> {
    if (!this.recorderReleased) return true;
    this.recorderReleased = false;
    try {
      return await this.native.setRecorderReleased(false, { waitOpen });
    } catch (e) {
      this.log('error', `recorder restore failed: ${e}`);
      return false;
    }
  }

  /** Gives back the module mute (a released recorder first). */
  async release(): Promise<void> {
    if (this.recorderReleased) await this.restoreRecorder(false);
    if (!this.engaged) return;
    this.engaged = false;
    try {
      if (!(await this.native.setMicrophoneMute(false)))
        this.log('error', 'engine microphone unmute refused');
    } catch (e) {
      this.log('error', `engine microphone unmute failed: ${e}`);
    }
  }

  /**
   * Mute while room music plays. [releaseMic] = `continueWhileMicReleased`.
   * Returns the kind of mute taken; `none` means the caller's plain
   * `track.mute()` ran instead (music silenced for the room: the 0.12.1 mute).
   */
  async muteForMusic(
    track: GravixMicTrackLike,
    releaseMic: boolean
  ): Promise<GravixMicMuteKind> {
    if (track.isMuted || this.kind !== 'none') return this.kind;
    if (await this.engage()) {
      if (releaseMic) {
        if (await this.releaseRecorder()) {
          this.setKind('voiceOnlyReleased', track);
          this.log(
            'info',
            'mic mute: voice-only with the recorder released (room music playing; the publication stays live)'
          );
          return this.kind;
        }
        this.log(
          'warn',
          'mic mute: recorder release refused; a mute that releases the mic (the music stops for the room)'
        );
      } else {
        this.setKind('voiceOnly', track);
        this.log(
          'info',
          'mic mute: voice-only (room music playing; the mic stays open)'
        );
        return this.kind;
      }
    }
    // plain mute: the module mute stays on until the track is disabled (no voice frame in between)
    await track.mute();
    await this.release();
    return 'none';
  }

  /** Unmute of a {@link muteForMusic} mute (a plain mute: call `track.unmute()` yourself). */
  async unmuteFromMusic(track: GravixMicTrackLike): Promise<boolean> {
    if (this.kind === 'none' || this.owner !== track) return false;
    const wasReleased = this.kind === 'voiceOnlyReleased';
    this.setKind('none', null);
    if (
      wasReleased &&
      this.recorderReleased &&
      !(await this.restoreRecorder(true))
    ) {
      // the capture seam keeps retrying the recorder start (every 500 ms) while the
      // record thread delivers silence; nothing more to do from here
      this.log(
        'error',
        'mic unmute: the recorder could not be reopened yet (no microphone?); the capture seam keeps retrying'
      );
    }
    await this.release();
    track.mediaStreamTrack.enabled = true;
    return true;
  }

  /**
   * The music ended while {@link muteForMusic} held: becomes a plain mute
   * (wire signalled; the room mic policy closes the recorder through the
   * capture seam when mute releases the mic).
   */
  async musicEnded(track: GravixMicTrackLike): Promise<void> {
    if (this.kind === 'none' || this.owner !== track) return;
    this.setKind('none', null);
    // the core mute first (its trackMuted closes the recorder through the seam when mute
    // releases the mic); then the release flag back, then the module mute off
    await track.mute();
    if (this.recorderReleased) await this.restoreRecorder(false);
    await this.release();
  }

  /**
   * The app muted the track through the core (`setMicrophoneEnabled(false)`)
   * during a voice-only mute: the core now owns the mute. The recorder flag
   * and the module mute are given back so a later core unmute carries voice.
   */
  async coreMuted(track: GravixMicTrackLike): Promise<void> {
    if (this.kind === 'none' || this.owner !== track) return;
    this.setKind('none', null);
    if (this.recorderReleased) await this.restoreRecorder(false);
    await this.release();
  }

  /** `setMuteReleasesMic(false)` under a released mute: the recorder is back, the voice stays muted. */
  async unreleaseKeepingMute(): Promise<void> {
    if (this.kind !== 'voiceOnlyReleased') return;
    await this.restoreRecorder(true);
    this.setKind('voiceOnly', this.owner);
  }

  private async waitRecorder(
    ok: (s: Record<string, boolean>) => boolean,
    timeoutMs: number
  ): Promise<boolean | null> {
    let waited = 0;
    for (;;) {
      const s = await this.native.recorderNativeState();
      if (s == null) return null;
      if (ok(s)) return true;
      if (waited >= timeoutMs) return false;
      await this.sleep(20);
      waited += 20;
    }
  }

  /**
   * Closes the recorder of a mic published while already muted (device
   * 2026-11-28: WebRTC starts it ~300 ms after the publish returns; a toggle
   * before that changes nothing). Returns true when the recorder was seen
   * stopped (or the state is unreadable after one toggle).
   */
  async closeMutedCapture(track: GravixMicTrackLike): Promise<boolean> {
    if (!track.isMuted || this.kind !== 'none') return false;
    // capture seam: close the recorder directly (the toggle below needs an
    // audio device module that stops recording on a send-stream mute)
    const seam = await this.setCaptureClosed(true);
    if (seam !== null) {
      this.log(
        'info',
        `mic mute: recorder of the muted publish closed (seam ok=${seam})`
      );
      return true;
    }
    const engagedHere = !this.engaged && (await this.engage());
    if (!this.engaged) {
      this.log(
        'warn',
        'mic mute: no engine mute for the recorder close; the recorder may stay open'
      );
      return false;
    }
    try {
      for (let round = 1; round <= 3; round++) {
        const started = await this.waitRecorder(
          (s) => s.nativeStart === true,
          1500
        );
        // the user may have unmuted while we waited: leave the live mic alone
        if (!track.isMuted) {
          this.log(
            'info',
            'mic mute: unmuted during the recorder close; stopped'
          );
          return false;
        }
        track.mediaStreamTrack.enabled = true;
        track.mediaStreamTrack.enabled = false;
        if (started == null) {
          this.log(
            'info',
            'mic mute: recorder of the muted publish closed (toggle; state unreadable)'
          );
          return true;
        }
        const stopped = await this.waitRecorder(
          (s) => s.nativeStart === false,
          1000
        );
        await this.sleep(250);
        const still = await this.waitRecorder(
          (s) => s.nativeStart === false,
          0
        );
        if (!track.isMuted) {
          // unmuted mid-round: the core set enabled = true after our toggle; keep it
          track.mediaStreamTrack.enabled = true;
          return false;
        }
        if (stopped === true && still === true) {
          this.log(
            'info',
            `mic mute: recorder of the muted publish closed (round ${round})`
          );
          return true;
        }
        this.log(
          'warn',
          `mic mute: the engine still records after round ${round}; retrying`
        );
      }
      this.log(
        'error',
        'mic mute: the engine kept the recorder after 3 rounds'
      );
      return false;
    } finally {
      if (engagedHere) await this.release();
    }
  }
}

/** Process-wide instance (the audio device module is one per process). */
export const gravixMicMute = new GravixMicMute();
