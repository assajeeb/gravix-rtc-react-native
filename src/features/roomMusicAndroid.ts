// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { Track, type Room } from 'gravix-rtc';
import { androidAudioFor } from '../android/bindings';
import { gravixMicMute, type GravixMicTrackLike } from '../android/micMute';
import { androidNoiseSuppressionStats } from '../android/noiseSuppression';
import { GravixAndroidRoomMusic } from '../android/roomMusic';
import { unsupported } from '../unsupported';
import {
  DEFAULT_MUSIC_OPTIONS,
  type GravixMusicSource,
  type GravixMusicOptions,
  type GravixMusicState,
  type GravixMusicStartOptions,
} from './roomMusicTypes';

/**
 * Android: the song is decoded natively and mixed into the published mic
 * (one stream, `MusicMixerEngine`), with monitor, mic volume, ducking, loop,
 * seek and the 0.12.2 mute rules. Not ported yet on React Native:
 * `asset` sources (copy the file out and use `file`), the lyric-sync
 * `gx.music` messages (`syncPosition`, `remotePositionNow` stays undefined),
 * `musicMaxBitrate` / `disableDtxWhileMusic` (use the core's publish options).
 */
/**
 * Flutter `_waitForCapture` parity: right after the mic is published the record
 * thread may not have delivered a frame yet, and the native start then fails
 * with CAPTURE_NOT_READY (Redmi 2026-12-03: start 0.4 s after
 * setMicrophoneEnabled). Waits up to `timeoutMs` for `captureLive`; on a
 * timeout, or when the state cannot be read, the start goes ahead and the
 * native error stays the answer.
 */
export async function waitForCapture(
  m: Pick<GravixAndroidRoomMusic, 'getState'>,
  timeoutMs = 3000,
  stepMs = 50
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let live: boolean;
    try {
      live = (await m.getState())?.captureLive === true;
    } catch {
      return false;
    }
    if (live) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

export class AndroidRoomMusic {
  readonly options: Readonly<Required<GravixMusicOptions>>;
  private room: Room | null = null;
  private native: GravixAndroidRoomMusic | null = null;
  private current: GravixMusicState = { status: 'idle', positionMs: 0 };
  private stampAt = 0;
  private unlisten: Array<() => void> = [];

  constructor(options: GravixMusicOptions = {}) {
    this.options = Object.freeze({ ...DEFAULT_MUSIC_OPTIONS, ...options });
  }

  get state(): GravixMusicState {
    return this.current;
  }

  private android(op: string): GravixAndroidRoomMusic {
    if (!androidAudioFor('roomMusic')) unsupported('roomMusic', op);
    if (!this.native) {
      const o = this.options;
      this.native = new GravixAndroidRoomMusic({
        musicVolume: o.musicVolume,
        micVolume: o.micVolume,
        ducking: o.ducking,
        duckLevel: o.duckLevel,
        loop: o.loop,
        monitor: o.monitor,
        continueWhileMicMuted: o.continueWhileMicMuted,
        continueWhileMicReleased: o.continueWhileMicReleased,
        pauseOnInterruption: o.pauseOnInterruption,
      });
      this.unlisten.push(
        this.native.onCompleted(() => {
          this.set({ status: 'idle', positionMs: 0 });
          this.micAfterMusic().catch(() => {});
        }),
        this.native.onError((p) =>
          this.set({
            status: 'error',
            error: String(p?.message ?? p?.code ?? 'error'),
          })
        ),
        this.native.onInterruption((p) => {
          if (p?.active === true)
            this.set({ status: 'paused', positionMs: this.positionNow() });
          else if (p?.resumed === true) this.set({ status: 'playing' });
        })
      );
    }
    return this.native;
  }

  private set(patch: Partial<GravixMusicState>): void {
    this.current = { ...this.current, ...patch };
    this.stampAt = Date.now();
  }

  private async run(
    op: string,
    fn: (m: GravixAndroidRoomMusic) => Promise<unknown>
  ): Promise<void> {
    await fn(this.android(op));
  }

  /** The published mic track (null before it is published). */
  private micTrack():
    (GravixMicTrackLike & { mediaStreamTrack?: { id?: string } }) | null {
    const pub = this.room?.localParticipant.getTrackPublication(
      Track.Source.Microphone
    );
    return (
      (pub?.track as unknown as GravixMicTrackLike & {
        mediaStreamTrack?: { id?: string };
      }) ?? null
    );
  }

  private relaxed = false;

  /**
   * WebRTC NS / AGC / HPF relaxed while the song plays (Flutter relaxVoiceProcessing).
   * Given back to WebRTC's defaults only while neither Gravix NS nor the singer
   * capture is on (both want WebRTC's NS / AGC off).
   */
  private async relax(on: boolean): Promise<void> {
    if (!this.options.relaxVoiceProcessing || this.relaxed === on) return;
    this.relaxed = on;
    if (!on && !(await webrtcProcessingWanted())) return;
    const id = this.micTrack()?.mediaStreamTrack?.id;
    const b = androidAudioFor('roomMusic');
    if (!id || !b) return;
    try {
      await b.call('setAudioProcessingOptions', {
        trackId: id,
        echoCancellation: true,
        noiseSuppression: !on,
        autoGainControl: !on,
        highPassFilter: !on,
      });
    } catch {
      // best effort: the song still plays through WebRTC's processing
    }
  }

  private async micAfterMusic(): Promise<void> {
    const t = this.micTrack();
    if (t && gravixMicMute.muteKind !== 'none')
      await gravixMicMute.musicEnded(t);
    await this.relax(false);
  }

  /** Binds the controller to a connected room (the published mic carries the mix). */
  attach(room: Room): void {
    this.android('attach');
    this.room = room;
    // A core mute (setMicrophoneEnabled(false)) during a voice-only mute takes the mute
    // over: give back the module mute / recorder, or a later core unmute stays silent.
    const lp = room.localParticipant as unknown as {
      on(
        e: string,
        l: (pub: { source?: string; track?: unknown }) => void
      ): void;
      off(
        e: string,
        l: (pub: { source?: string; track?: unknown }) => void
      ): void;
    };
    const onMuted = (pub: { source?: string; track?: unknown }) => {
      if (pub?.source !== Track.Source.Microphone || !pub.track) return;
      gravixMicMute.coreMuted(pub.track as GravixMicTrackLike).catch(() => {});
    };
    lp.on('trackMuted', onMuted);
    this.unlisten.push(() => lp.off('trackMuted', onMuted));
  }
  /** Checks the source; the native decoder opens it on `start`. */
  async prepare(source: GravixMusicSource): Promise<void> {
    this.android('prepare');
    sourcePath(source);
  }
  /** Bumped by every start, stop and dispose: a start whose capture wait outlived a stop gives up. */
  private startGen = 0;
  async start(
    source: GravixMusicSource,
    options: GravixMusicStartOptions = {}
  ): Promise<void> {
    const m = this.android('start');
    const gen = ++this.startGen;
    // A disabled mic has no record thread: nothing would clock the mixer and the room
    // would hear nothing (Flutter re-opens the capture for the song; not ported yet).
    if (this.micTrack()?.isMuted) {
      throw new Error(
        'roomMusic.start: the microphone is muted; unmute it first (mute during the song with setMicMuted(true))'
      );
    }
    this.set({
      status: 'loading',
      source,
      title: options.title,
      positionMs: 0,
      error: undefined,
    });
    try {
      await waitForCapture(m);
      // stop() or dispose() during the capture wait (Fable review 2026-12-05): no song
      if (gen !== this.startGen) return;
      const durationMs = await m.start(sourcePath(source), {
        loop: options.loop ?? this.options.loop,
        musicVolume: options.volume ?? m.currentOptions.musicVolume,
      });
      this.set({
        status: 'playing',
        durationMs: durationMs >= 0 ? durationMs : undefined,
      });
      await this.relax(true);
    } catch (e) {
      this.set({ status: 'error', error: String(e) });
      throw e;
    }
  }
  pause(): Promise<void> {
    return this.run('pause', async (m) => {
      await m.pause();
      this.set({ status: 'paused', positionMs: this.positionNow() });
    });
  }
  resume(): Promise<void> {
    return this.run('resume', async (m) => {
      await m.resume();
      this.set({ status: 'playing' });
    });
  }
  stop(): Promise<void> {
    this.startGen++;
    return this.run('stop', async (m) => {
      await m.stop();
      this.set({ status: 'idle', positionMs: 0, durationMs: undefined });
      await this.micAfterMusic();
    });
  }
  seek(positionMs: number): Promise<void> {
    return this.run('seek', async (m) => {
      await m.seek(positionMs);
      this.set({ positionMs });
    });
  }
  setMusicVolume(volume: number): Promise<void> {
    return this.run('setMusicVolume', (m) => m.setMusicVolume(volume));
  }
  setMicVolume(volume: number): Promise<void> {
    return this.run('setMicVolume', (m) => m.setMicVolume(volume));
  }
  setDucking(on: boolean): Promise<void> {
    return this.run('setDucking', (m) => m.setDucking(on));
  }
  setLoop(on: boolean): Promise<void> {
    return this.run('setLoop', (m) => m.setLoop(on));
  }
  /**
   * Android: mutes / unmutes the mic while the song plays with the 0.12.2
   * rules: `continueWhileMicMuted` keeps the song going out (voice zeroed,
   * the publication stays live); with `GravixMicRelease.setMuteReleasesMic(true)`
   * and `continueWhileMicReleased` the recorder is released too (OS mic
   * indicator off). Without music, or with those off, it is a plain track mute.
   */
  async setMicMuted(muted: boolean): Promise<void> {
    this.android('setMicMuted');
    const t = this.micTrack();
    if (!t) throw new Error('roomMusic.setMicMuted: no published microphone');
    const playing =
      this.current.status === 'playing' || this.current.status === 'paused';
    if (muted) {
      if (!playing || !this.options.continueWhileMicMuted) {
        await t.mute();
        return;
      }
      await gravixMicMute.muteForMusic(
        t,
        gravixMicMute.muteReleasesMic && this.options.continueWhileMicReleased
      );
      return;
    }
    if (!(await gravixMicMute.unmuteFromMusic(t))) await t.unmute();
  }
  /** The singer's song position now, extrapolated from the last native stamp. */
  positionNow(): number {
    this.android('positionNow');
    const c = this.current;
    if (c.status !== 'playing') return c.positionMs;
    const p = c.positionMs + (Date.now() - this.stampAt);
    const d = c.durationMs;
    if (d === undefined) return p;
    // a looping song starts over at the end (it stuck at the duration before, Redmi 2026-12-03)
    return this.native?.currentOptions.loop && d > 0 ? p % d : Math.min(p, d);
  }
  /** A listener's view of a singer's position (lyric sync over `gx.music`; not on React Native yet). */
  remotePositionNow(_participantIdentity: string): number | undefined {
    this.android('remotePositionNow');
    return undefined;
  }
  async dispose(): Promise<void> {
    this.startGen++;
    for (const u of this.unlisten.splice(0)) u();
    if (this.native && this.current.status !== 'idle') {
      await this.native.stop().catch(() => {});
      await this.micAfterMusic().catch(() => {});
    }
    this.native = null;
    this.room = null;
    this.current = { status: 'idle', positionMs: 0 };
  }
}

/** False while Gravix NS runs or the native singer half is on (WebRTC's NS / AGC stay off). */
async function webrtcProcessingWanted(): Promise<boolean> {
  try {
    const s = await androidNoiseSuppressionStats();
    if (!s) return true;
    const ours = s.eng === 'rnnoise' || s.eng === 'dfn3';
    return !ours && s.singerMode !== true;
  } catch {
    return true;
  }
}

/** The native source string: a file path or a content:// uri. */
function sourcePath(source: GravixMusicSource): string {
  switch (source.kind) {
    case 'file':
      return source.path;
    case 'contentUri':
      return source.uri;
    default:
      throw new Error(
        'roomMusic: asset sources are not supported on React Native Android yet; copy the asset to a file and use GravixMusicSource.file'
      );
  }
}
