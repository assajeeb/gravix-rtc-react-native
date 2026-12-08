// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { Platform } from 'react-native';
import { nativeModuleOrNull } from '../native/module';

/**
 * Android playout profile of the recordable-room-audio mode:
 * - `media`: listener. Remote audio plays as USAGE_MEDIA with
 *   ALLOW_CAPTURE_BY_ALL, audio mode NORMAL, media routing (speaker, wired or
 *   Bluetooth A2DP; the system picks, no earpiece).
 * - `communication`: on the mic. The default voice-call profile
 *   (USAGE_VOICE_COMMUNICATION, MODE_IN_COMMUNICATION), which the platform
 *   echo canceller needs.
 */
export type GravixPlayoutProfile = 'media' | 'communication';

/** What the native side runs after a request. */
export type GravixPlayoutProfileResult = {
  profile: GravixPlayoutProfile;
  /** The device's real audio mode afterwards (`inCommunication`, `normal`, ...), when known. */
  audioMode?: string;
};

/**
 * Sends one profile request. `forceMode` (with `communication`): set
 * MODE_IN_COMMUNICATION even when the app started no audio session (a mic
 * user needs it for the platform echo canceller); false = the voice profile
 * at rest (no live room), which gives a mode the SDK set back.
 */
export type GravixPlayoutProfileApplier = (
  profile: GravixPlayoutProfile,
  options: { forceMode: boolean }
) => Promise<GravixPlayoutProfileResult>;

/** Internal request: a profile, or the voice profile at rest (no live room). */
type Want = GravixPlayoutProfile | 'rest';

type PubLike = { source?: string; track?: unknown };
type RoomLike = {
  state?: string;
  localParticipant?: { audioTrackPublications?: Map<string, PubLike> };
};

const MIC = 'microphone';
const RECONNECTING = new Set(['reconnecting', 'signalReconnecting']);

/** A native answer later than this counts as "still on voice" (the safe side). */
export const PLAYOUT_PROFILE_TIMEOUT_MS = 1500;

function isProfile(v: unknown): v is GravixPlayoutProfile {
  return v === 'media' || v === 'communication';
}

/**
 * The native switch: resolves with the profile the native side reports
 * (`{ playoutProfile }`), the requested one from an older binary that answers
 * nothing (it ignored the key: nothing changed, nothing to undo), and
 * `communication` after {@link PLAYOUT_PROFILE_TIMEOUT_MS} or on an error.
 */
export function nativePlayoutProfileApplier(
  timeoutMs = PLAYOUT_PROFILE_TIMEOUT_MS
): GravixPlayoutProfileApplier {
  return (profile, { forceMode }) => {
    const m = nativeModuleOrNull();
    if (!m) return Promise.resolve({ profile });
    return new Promise<GravixPlayoutProfileResult>((resolve) => {
      let settled = false;
      const finish = (r: GravixPlayoutProfileResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(r);
      };
      const timer = setTimeout(
        () => finish({ profile: 'communication' }),
        timeoutMs
      );
      Promise.resolve()
        .then(() =>
          m.configureAudio({ android: { playoutProfile: profile, forceMode } })
        )
        .then(
          (r: unknown) => {
            const a = r as {
              playoutProfile?: unknown;
              audioMode?: unknown;
            } | null;
            const audioMode =
              typeof a?.audioMode === 'string' ? a.audioMode : undefined;
            finish({
              profile: isProfile(a?.playoutProfile)
                ? a.playoutProfile
                : r == null
                  ? profile
                  : 'communication',
              audioMode,
            });
          },
          () => finish({ profile: 'communication' })
        );
    });
  };
}

/**
 * Recordable room audio (0.6.3, Android, opt-in): screen recordings include
 * the room.
 *
 * Android screen recorders capture "internal audio" through
 * AudioPlaybackCapture, which never captures voice-call playback
 * (USAGE_VOICE_COMMUNICATION), the SDK's default profile. With this mode on, a
 * listener (a room connecting / connected, no microphone published in any
 * room) plays the room as media (`media` profile), so a screen recording
 * includes it; while the local mic is published (muted or not) the session
 * runs on the default voice-call profile (`communication`), since echo
 * cancellation needs it. With no room connecting or connected (also after a
 * failed connect) the session goes back to the voice-call profile, so the
 * media profile never outlives the rooms; one room's leave does not change
 * the profile while another room is still live.
 *
 * The switch follows the local mic publish / unpublish of every Room; a
 * running playout moves to the new profile at once (the SDK swaps WebRTC's
 * playout AudioTrack, no reconnect; not yet verified on a device). The native
 * side takes `media` only when the playout really moved (and not while room
 * music runs); otherwise it stays on voice and says so, and the mode tries
 * again on the next room / mic event. A mic capture (`getUserMedia({ audio
 * })`) takes the voice profile before the mic opens, and a reconnect's
 * unpublish / republish keeps it.
 *
 * Turn on with `registerGlobals({ recordableAudio: true })`; off (default)
 * makes no native call. `setEnabled(false)` at run time is the rollback (back
 * to the voice-call profile). Notes:
 * - In the media profile the volume keys move the media volume, and the
 *   earpiece / `AudioSession.setSpeakerphoneOn(false)` are not available.
 * - The app's manifest `android:allowAudioPlaybackCapture="false"` still
 *   blocks capture (the default is true from targetSdk 29); capture needs
 *   Android 10+.
 * - An app calling `AudioSession.configureAudio` with `audioTypeOptions`
 *   (e.g. the communication preset before joining) is followed by the mode's
 *   profile again, so the mode wins while it is on.
 * - iOS: no effect (the session stays playAndRecord with voice
 *   processing).
 */
export class GravixRecordableAudio {
  constructor(
    private readonly isAndroid: () => boolean = () => Platform.OS === 'android',
    private readonly apply: GravixPlayoutProfileApplier = nativePlayoutProfileApplier()
  ) {}

  private on = false;
  private readonly rooms = new Set<RoomLike>();
  /** A mic capture started that has not reached a publication yet. */
  private captureHint = false;
  private desired: Want | null = null;
  /** What the native side reported last (null: nothing sent yet, the default voice). */
  private applied: Want | null = null;
  private mode: string | null = null;
  private running: Promise<void> | null = null;

  /** Whether the mode is on (and the platform is Android). */
  get enabled(): boolean {
    return this.on;
  }

  /** The profile the mode asks for, or null while off / before any room. */
  get profile(): GravixPlayoutProfile | null {
    if (!this.on || this.desired === null) return null;
    return this.desired === 'rest' ? 'communication' : this.desired;
  }

  /** The profile the native side last reported, or null when none was sent. */
  get appliedProfile(): GravixPlayoutProfile | null {
    return this.applied === 'rest' ? 'communication' : this.applied;
  }

  /** The device's audio mode the native side reported last (`inCommunication`, `normal`, ...). */
  get appliedAudioMode(): string | null {
    return this.mode;
  }

  /**
   * Turns the mode on (media while a room is live without a mic) or off (back
   * to the voice-call profile, only if the mode had changed it). No-op off
   * Android.
   */
  setEnabled(on: boolean): Promise<void> {
    if (!this.isAndroid()) return Promise.resolve();
    if (on === this.on) return this.whenSettled();
    this.on = on;
    if (on) {
      this.evaluate();
      return this.whenSettled();
    }
    this.desired = this.restProfile();
    this.schedule();
    return this.whenSettled().then(() => {
      if (this.on) return;
      this.applied = null;
      this.desired = null;
      this.rooms.clear();
      this.captureHint = false;
    });
  }

  /**
   * The app changed the session profile itself (`AudioSession.configureAudio`
   * with `audioTypeOptions`): send the mode's profile again over it.
   */
  reapply(): Promise<void> {
    if (!this.on) return Promise.resolve();
    if (this.applied !== null) this.applied = null;
    this.evaluate();
    return this.whenSettled();
  }

  /** Resolves once the native side has answered the latest request. */
  whenSettled(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  /** A mic capture is about to open (getUserMedia audio): take the voice profile first. */
  onMicCaptureStarting(): void {
    if (!this.on) return;
    this.captureHint = true;
    this.evaluate();
  }

  /** Room event tap (installed on `Room.prototype.emit`). Never throws. */
  onRoomEvent(room: RoomLike, event: string, args: unknown[]): void {
    if (!this.on) return;
    const pub = args[0] as PubLike | undefined;
    if (event !== 'disconnected' && !this.rooms.has(room)) {
      // a room met on any event (e.g. the mode turned on mid-call): count it now
      this.rooms.add(room);
      if (event !== 'localTrackPublished' && event !== 'localTrackUnpublished')
        this.evaluate();
    }
    switch (event) {
      case 'connectionStateChanged':
        // connecting: a listener's playout starts on media; disconnected
        // (also a failed connect): back to voice once no room is live
        if (room.state === 'disconnected' || args[0] === 'disconnected')
          this.rooms.delete(room);
        this.evaluate();
        return;
      case 'localTrackPublished':
        if (pub?.source !== MIC) return;
        this.captureHint = false;
        this.evaluate({ room, pub, present: true });
        return;
      case 'localTrackUnpublished':
        if (pub?.source !== MIC) return;
        this.captureHint = false;
        // a full reconnect unpublishes and republishes the mic: keep the voice profile
        if (RECONNECTING.has(room.state ?? '')) return;
        this.evaluate({ room, pub, present: false });
        return;
      case 'disconnected':
        this.rooms.delete(room);
        this.captureHint = false;
        this.evaluate();
        return;
    }
  }

  /** Test hook: forget rooms and state. @internal */
  reset(): void {
    this.on = false;
    this.rooms.clear();
    this.captureHint = false;
    this.desired = null;
    this.applied = null;
    this.mode = null;
    this.running = null;
  }

  /** With no live room: voice, sent only if the mode had sent anything. */
  private restProfile(): Want | null {
    return this.applied === null ? null : 'rest';
  }

  private static live(room: RoomLike): boolean {
    return room.state !== undefined && room.state !== 'disconnected';
  }

  private hasMic(
    room: RoomLike,
    change?: { room: RoomLike; pub: PubLike; present: boolean }
  ): boolean {
    let found = false;
    room.localParticipant?.audioTrackPublications?.forEach((p) => {
      if (p.source !== MIC) return;
      if (change && change.room === room && p === change.pub) return;
      found = true;
    });
    if (change && change.room === room && change.present) found = true;
    return found;
  }

  private evaluate(change?: {
    room: RoomLike;
    pub: PubLike;
    present: boolean;
  }): void {
    let anyLive = false;
    let mic = false;
    this.rooms.forEach((r) => {
      const published = change?.room === r && change.present;
      if (!GravixRecordableAudio.live(r) && !published) return;
      anyLive = true;
      if (!mic && this.hasMic(r, change)) mic = true;
    });
    if (!anyLive) this.desired = this.restProfile();
    else this.desired = mic || this.captureHint ? 'communication' : 'media';
    this.schedule();
  }

  /**
   * Applies [desired] serially; the latest wins, a repeat is not sent. A
   * refusal (native stayed on voice) ends the loop: the next room / mic
   * event tries again.
   */
  private schedule(): void {
    if (this.running) return; // the running loop picks up the latest [desired]
    // (the loop below always awaits once, so `running` is set before it clears it)
    if (this.desired === null || this.desired === this.applied) return;
    const loop = async (): Promise<void> => {
      while (this.desired !== null && this.desired !== this.applied) {
        const p = this.desired;
        const profile = p === 'rest' ? 'communication' : p;
        let r: GravixPlayoutProfileResult;
        try {
          r = await this.apply(profile, { forceMode: p === 'communication' });
        } catch {
          r = { profile: 'communication' };
        }
        this.mode = r.audioMode ?? null;
        // a voice answer to a rest request is the rest state
        const now: Want =
          p === 'rest' && r.profile === 'communication' ? 'rest' : r.profile;
        this.applied = now;
        if (now !== p) break;
      }
      this.running = null;
    };
    this.running = loop();
  }
}

/** Process-wide instance (one audio device module per process). */
export const gravixRecordableAudio = new GravixRecordableAudio();

const PATCHED = '__gravixRecordableAudio';

/**
 * Taps [RoomClass]'s `emit` so [handler] sees every room's events.
 * Idempotent; the original emit always runs.
 */
export function installRecordableAudioHook(
  RoomClass: unknown,
  handler: (room: RoomLike, event: string, args: unknown[]) => void = (
    r,
    e,
    a
  ) => gravixRecordableAudio.onRoomEvent(r, e, a)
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
      // never break the room's event flow
    }
    return r;
  };
  Object.defineProperty(proto, PATCHED, { value: true });
  return true;
}
