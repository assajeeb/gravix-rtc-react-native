// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Developer diagnostics (Flutter `GravixRoomService.diagnostics`): one snapshot
 * every 2 s of what the call is really doing, plus plain-language warnings, so
 * a developer can see why video is soft, slow or frozen (camera / beauty
 * output fps, encoder hardware or software, CPU or bandwidth limit, packet
 * loss, round trip, what each viewer receives) and the recent errors.
 *
 * Off unless used: the stats are read only while {@link useGravixDiagnostics}
 * / GravixDiagnosticsOverlay is mounted (or a subscriber is attached) and the
 * room is connected. Nothing in a snapshot names a server address.
 */

import { ConnectionState, type Room, RoomEvent } from 'gravix-rtc';
import { gravixSelectedPairRttMs } from './ping';
import { gravixLog, gravixLogAllows } from './sdkLogs';
import { onGravixCameraGuardBlocked } from './cameraGuard';

type StatsRecord = Record<string, unknown>;

/** true in a debug (Metro / `__DEV__`) build; false in a release build. */
export { gravixIsDebugBuild } from './sdkLogs';

/**
 * Removes server addresses from a message before it is kept or shown: URLs,
 * IP addresses and host names become placeholders.
 */
export function gravixRedact(message: string): string {
  return message
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>)]+/gi, '<url>')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '<ip>')
    .replace(/\[?[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){2,7}\]?/gi, '<ip>')
    .replace(
      /\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|dev|app|cloud|co|xyz|in|bd|sg)\b(?::\d+)?/gi,
      '<host>'
    );
}
type StatsReport = { forEach(fn: (r: StatsRecord) => void): void };

export interface GravixOutboundVideoLayer {
  /** Simulcast layer id (q / h / f), or '' for a single layer. */
  rid: string;
  width?: number;
  height?: number;
  fps?: number;
  kbps?: number;
  /** 'none' | 'cpu' | 'bandwidth' | 'other' (why the encoder holds back). */
  qualityLimitation?: string;
  /** e.g. 'MediaCodec' / 'c2.unisoc.avc.encoder' (hardware) or 'libvpx' (software). */
  encoder?: string;
  /** true = a hardware encoder (when the platform reports it). */
  hardware?: boolean;
  /** Upload packet loss reported by the server for this layer, %. */
  lossPct?: number;
  nacks?: number;
  keyframeRequests?: number;
}

export interface GravixInboundVideo {
  /** The publisher's identity (from the track id map), when known. */
  participant?: string;
  width?: number;
  height?: number;
  fps?: number;
  kbps?: number;
  lossPct?: number;
  framesDropped?: number;
  freezes?: number;
  /** Freezes since the previous sample (2026-12-08); undefined on a track's first sample. */
  freezesNew?: number;
  /** % of frames dropped before display since the previous sample, when >= 30 frames arrived. */
  droppedPct?: number;
  decoder?: string;
}

export interface GravixInboundAudio {
  participant?: string;
  lossPct?: number;
  /** Share of played audio that was concealed (made up for lost packets), %. */
  concealedPct?: number;
  jitterMs?: number;
}

export interface GravixDiagnosticsSnapshot {
  at: number;
  /** Round trip to the Gravix server, ms. */
  rttMs?: number;
  /** 'udp' | 'tcp' | 'relay' (TURN) for the selected path. */
  transport?: string;
  /** The uplink estimate, kbps. */
  availableUplinkKbps?: number;
  /** The camera (or beauty effect output) as it reaches the encoder. */
  camera?: { width?: number; height?: number; fps?: number };
  /** 'video/H264', 'video/VP8', ... */
  videoCodec?: string;
  videoLayers: GravixOutboundVideoLayer[];
  /** Microphone upload loss %, and its bitrate. */
  audioOut?: { kbps?: number; lossPct?: number };
  inboundVideo: GravixInboundVideo[];
  inboundAudio: GravixInboundAudio[];
  /** Plain-language findings, worst first. */
  warnings: string[];
  /** Recent errors and disconnects (newest last), at most 20. */
  errors: Array<{ at: number; message: string }>;
}

/**
 * What {@link gravixDiagnosticsFrom} keeps between samples: byte counters,
 * and (key `inv:<track>`, 2026-12-08) the freeze / dropped / received frame
 * counters of each received video track for per-sample deltas.
 */
export type GravixDiagnosticsMemory = Map<
  string,
  {
    bytes: number;
    at: number;
    freezes?: number;
    dropped?: number;
    received?: number;
  }
>;

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};
const round = (v: number | undefined, d = 0) =>
  v === undefined ? undefined : Math.round(v * 10 ** d) / 10 ** d;

function kbpsOf(
  r: StatsRecord,
  field: 'bytesSent' | 'bytesReceived',
  mem: GravixDiagnosticsMemory,
  now: number
): number | undefined {
  const bytes = num(r[field]);
  const id = `${field}:${String(r.id)}`;
  if (bytes === undefined) return undefined;
  const prev = mem.get(id);
  mem.set(id, { bytes, at: now });
  if (!prev || now <= prev.at || bytes < prev.bytes) return undefined;
  return round(((bytes - prev.bytes) * 8) / (now - prev.at));
}

function lossPct(lost?: number, received?: number): number | undefined {
  if (lost === undefined || received === undefined) return undefined;
  const total = lost + received;
  return total > 0 ? round((Math.max(0, lost) / total) * 100, 1) : undefined;
}

function isHardwareEncoder(name: string | undefined, power: unknown) {
  if (power === true || power === 'true') return true;
  if (power === false || power === 'false') {
    return false;
  }
  if (!name) return undefined;
  const n = name.toLowerCase();
  if (n.includes('libvpx') || n.includes('openh264') || n.includes('libaom'))
    return false;
  if (
    n.includes('mediacodec') ||
    n.includes('videotoolbox') ||
    /^(c2|omx)\./.test(n)
  )
    return true;
  return undefined;
}

/**
 * Builds a snapshot from the publisher and subscriber peer connections'
 * stats. Pure (except the byte counters it keeps in `mem`), so it is unit
 * tested with recorded stats.
 */
export function gravixDiagnosticsFrom(
  publisher: StatsReport | undefined,
  subscriber: StatsReport | undefined,
  mem: GravixDiagnosticsMemory,
  now: number,
  trackOwners: Map<string, string> = new Map(),
  errors: Array<{ at: number; message: string }> = []
): GravixDiagnosticsSnapshot {
  const snap: GravixDiagnosticsSnapshot = {
    at: now,
    videoLayers: [],
    inboundVideo: [],
    inboundAudio: [],
    warnings: [],
    errors: [...errors],
  };

  const pub = new Map<string, StatsRecord>();
  publisher?.forEach((r) => pub.set(String(r.id), r));
  const sub = new Map<string, StatsRecord>();
  subscriber?.forEach((r) => sub.set(String(r.id), r));

  // ── path: round trip, transport, uplink estimate ──
  const pathOf = (all: Map<string, StatsRecord>) => {
    const report: StatsReport = { forEach: (fn) => all.forEach((r) => fn(r)) };
    const rtt = gravixSelectedPairRttMs(report);
    let pair: StatsRecord | undefined;
    for (const r of all.values()) {
      if (
        r.type === 'transport' &&
        typeof r.selectedCandidatePairId === 'string'
      )
        pair = all.get(r.selectedCandidatePairId);
    }
    if (!pair) {
      for (const r of all.values()) {
        if (
          r.type === 'candidate-pair' &&
          (r.nominated === true || r.nominated === 'true') &&
          r.state === 'succeeded'
        )
          pair = r;
      }
    }
    const local = pair ? all.get(String(pair.localCandidateId)) : undefined;
    const transport = local
      ? local.candidateType === 'relay'
        ? 'relay'
        : String(local.protocol ?? '') || undefined
      : undefined;
    return { rtt, pair, transport };
  };
  const p = pathOf(pub);
  const s = pathOf(sub);
  snap.rttMs = round(p.rtt ?? s.rtt);
  snap.transport = p.transport ?? s.transport;
  const avail = num(p.pair?.availableOutgoingBitrate);
  if (avail !== undefined) snap.availableUplinkKbps = round(avail / 1000);

  // ── publish ──
  const remoteInbound = new Map<string, StatsRecord>();
  for (const r of pub.values())
    if (r.type === 'remote-inbound-rtp')
      remoteInbound.set(String(r.localId), r);

  for (const r of pub.values()) {
    if (r.type === 'media-source' && r.kind === 'video') {
      snap.camera = {
        width: num(r.width),
        height: num(r.height),
        fps: round(num(r.framesPerSecond)),
      };
    } else if (r.type === 'outbound-rtp' && r.kind === 'video') {
      const ri = remoteInbound.get(String(r.id));
      const codec = r.codecId ? pub.get(String(r.codecId)) : undefined;
      if (codec?.mimeType && r.active !== false && !snap.videoCodec)
        snap.videoCodec = String(codec.mimeType);
      const encoder =
        typeof r.encoderImplementation === 'string'
          ? r.encoderImplementation
          : undefined;
      const fl = num(ri?.fractionLost);
      snap.videoLayers.push({
        rid: typeof r.rid === 'string' ? r.rid : '',
        width: num(r.frameWidth),
        height: num(r.frameHeight),
        fps: round(num(r.framesPerSecond)),
        kbps: kbpsOf(r, 'bytesSent', mem, now),
        qualityLimitation:
          typeof r.qualityLimitationReason === 'string'
            ? r.qualityLimitationReason
            : undefined,
        encoder,
        hardware: isHardwareEncoder(encoder, r.powerEfficientEncoder),
        lossPct: fl === undefined ? undefined : round(fl * 100, 1),
        nacks: num(r.nackCount),
        keyframeRequests: num(r.pliCount),
      });
    } else if (r.type === 'outbound-rtp' && r.kind === 'audio') {
      const fl = num(remoteInbound.get(String(r.id))?.fractionLost);
      snap.audioOut = {
        kbps: kbpsOf(r, 'bytesSent', mem, now),
        lossPct: fl === undefined ? undefined : round(fl * 100, 1),
      };
    }
  }
  snap.videoLayers.sort((a, b) => (b.width ?? 0) - (a.width ?? 0));

  // ── subscribe ──
  // Received media is on the subscriber connection, or on the one connection
  // of a single-peer-connection session (the core's default): read both.
  const inbound = new Map<string, StatsRecord>();
  for (const [id, r] of [...pub, ...sub])
    if (r.type === 'inbound-rtp') inbound.set(id, r);
  for (const r of inbound.values()) {
    const owner =
      typeof r.trackIdentifier === 'string'
        ? trackOwners.get(r.trackIdentifier)
        : undefined;
    const loss = lossPct(num(r.packetsLost), num(r.packetsReceived));
    if (r.kind === 'video') {
      // 2026-12-08: cumulative counters mean nothing for a warning; use the
      // change since the previous sample of this track (none on the first).
      const freezes = num(r.freezeCount);
      const dropped = num(r.framesDropped);
      const decoded = num(r.framesDecoded);
      const received =
        num(r.framesReceived) ??
        (decoded !== undefined && dropped !== undefined
          ? decoded + dropped
          : undefined);
      const key = `inv:${typeof r.trackIdentifier === 'string' ? r.trackIdentifier : String(r.id)}`;
      const prev = mem.get(key);
      mem.set(key, { bytes: 0, at: now, freezes, dropped, received });
      let freezesNew: number | undefined;
      let droppedPct: number | undefined;
      if (prev && now > prev.at) {
        // a counter reset (new decoder / track) gives no value, as in Flutter
        if (
          freezes !== undefined &&
          prev.freezes !== undefined &&
          freezes >= prev.freezes
        )
          freezesNew = freezes - prev.freezes;
        if (
          dropped !== undefined &&
          received !== undefined &&
          prev.dropped !== undefined &&
          prev.received !== undefined
        ) {
          const dRecv = received - prev.received;
          if (dRecv >= 30 && dropped >= prev.dropped)
            droppedPct = round((100 * (dropped - prev.dropped)) / dRecv);
        }
      }
      snap.inboundVideo.push({
        participant: owner,
        width: num(r.frameWidth),
        height: num(r.frameHeight),
        fps: round(num(r.framesPerSecond)),
        kbps: kbpsOf(r, 'bytesReceived', mem, now),
        lossPct: loss,
        framesDropped: dropped,
        freezes,
        freezesNew,
        droppedPct,
        decoder:
          typeof r.decoderImplementation === 'string'
            ? r.decoderImplementation
            : undefined,
      });
    } else if (r.kind === 'audio') {
      const concealed = num(r.concealedSamples);
      const total = num(r.totalSamplesReceived);
      const jitter = num(r.jitter);
      snap.inboundAudio.push({
        participant: owner,
        lossPct: loss,
        concealedPct:
          concealed !== undefined && total
            ? round((concealed / total) * 100, 1)
            : undefined,
        jitterMs: jitter === undefined ? undefined : round(jitter * 1000),
      });
    }
  }

  snap.warnings = gravixDiagnosticWarnings(snap);
  return snap;
}

/** The plain-language checks (exported for tests and custom overlays). */
export function gravixDiagnosticWarnings(
  s: GravixDiagnosticsSnapshot
): string[] {
  const w: string[] = [];
  const top = s.videoLayers[0];
  const sending = s.videoLayers.filter((l) => (l.fps ?? 0) > 0);
  if (top?.qualityLimitation === 'cpu')
    w.push(
      'Video is CPU-limited: the phone cannot encode (or run the beauty filter) fast enough. Try H.264 (hardware), a lower resolution or fps, or a lighter beauty look.'
    );
  if (
    top &&
    top.hardware === false &&
    s.videoCodec?.toUpperCase().includes('VP8')
  )
    w.push(
      `The video encoder is software (${top.encoder ?? 'VP8'}). On low-end phones this limits resolution and fps; videoCodec 'h264' uses the hardware encoder.`
    );
  if (top?.qualityLimitation === 'bandwidth')
    w.push(
      'Video is bandwidth-limited: the uplink cannot carry the target bitrate.'
    );
  const camFps = s.camera?.fps;
  if (camFps !== undefined && camFps > 0 && camFps < 15)
    w.push(
      `The camera / beauty output runs at only ${camFps} fps (before the encoder). A heavy beauty look or a dark scene (long exposure) does this.`
    );
  const topFps = sending[0]?.fps;
  if (camFps && topFps !== undefined && topFps < camFps * 0.6)
    w.push(
      `The encoder sends ${topFps} fps of the ${camFps} fps it gets: frames are dropped before sending (CPU or bandwidth).`
    );
  const vLoss = Math.max(0, ...s.videoLayers.map((l) => l.lossPct ?? 0));
  if (vLoss >= 5) w.push(`Upload packet loss is high: ${vLoss}% (video).`);
  if ((s.audioOut?.lossPct ?? 0) >= 5)
    w.push(`Upload packet loss is high: ${s.audioOut!.lossPct}% (audio).`);
  if (s.rttMs !== undefined && s.rttMs >= 300)
    w.push(
      `High round trip to the server: ${s.rttMs} ms (weak or congested network).`
    );
  if (s.transport === 'tcp' || s.transport === 'relay')
    w.push(
      `Media runs over ${s.transport === 'tcp' ? 'TCP' : 'TURN relay'} (UDP blocked or failing): expect more delay.`
    );
  for (const v of s.inboundVideo) {
    const who = v.participant ? ` from ${v.participant}` : '';
    if ((v.lossPct ?? 0) >= 5)
      w.push(`Download packet loss${who}: ${v.lossPct}% (video).`);
    if (v.fps !== undefined && v.fps > 0 && v.fps < 12)
      w.push(`Received video${who} plays at ${v.fps} fps.`);
    const n = v.freezesNew ?? 0;
    if (n >= 1)
      w.push(
        `Received video${who} froze ${n} time${n === 1 ? '' : 's'} since the last check (lost packets or a slow decoder).`
      );
    const pd = v.droppedPct ?? 0;
    if (pd >= 10)
      w.push(
        `Received video${who}: ${pd}% of frames were dropped before display (the decoder or rendering is too slow).`
      );
  }
  for (const a of s.inboundAudio) {
    const who = a.participant ? ` from ${a.participant}` : '';
    if ((a.concealedPct ?? 0) >= 5)
      w.push(
        `Received audio${who}: ${a.concealedPct}% was concealed (lost or late packets).`
      );
  }
  return w;
}

/** One line for logs (no server address). */
export function gravixDiagnosticsLine(s: GravixDiagnosticsSnapshot): string {
  const top = s.videoLayers[0];
  const parts = [
    `rtt=${s.rttMs ?? '?'}ms`,
    `path=${s.transport ?? '?'}`,
    s.camera ? `cam=${s.camera.width}x${s.camera.height}@${s.camera.fps}` : '',
    top
      ? `send=${s.videoCodec ?? '?'} ${top.width}x${top.height}@${top.fps} ${top.kbps ?? '?'}kbps enc=${top.encoder ?? '?'}${top.hardware === undefined ? '' : top.hardware ? '(hw)' : '(sw)'} limit=${top.qualityLimitation ?? '?'} loss=${top.lossPct ?? '?'}%`
      : '',
    s.audioOut
      ? `mic=${s.audioOut.kbps ?? '?'}kbps loss=${s.audioOut.lossPct ?? '?'}%`
      : '',
    ...s.inboundVideo.map(
      (v) =>
        `recv[${v.participant ?? '?'}]=${v.width}x${v.height}@${v.fps} loss=${v.lossPct ?? '?'}%${v.freezesNew ? ` freeze+${v.freezesNew}` : ''}${v.droppedPct !== undefined ? ` drop=${v.droppedPct}%` : ''}`
    ),
  ];
  return `[GravixDiag] ${parts.filter(Boolean).join(' ')}${s.warnings.length ? ` | ${s.warnings.length} warning(s)` : ''}`;
}

interface RoomInternals {
  engine?: {
    pcManager?: {
      publisher?: { getStats?(): Promise<StatsReport> };
      subscriber?: { getStats?(): Promise<StatsReport> };
    };
  };
}

export interface GravixDiagnosticsOptions {
  /** Sample interval, ms. Default 2000. */
  intervalMs?: number;
  /**
   * Also print {@link gravixDiagnosticsLine} (and new warnings) to the console.
   * Printed only when the SDK log level allows `info` (off in a release build
   * unless the app raised it with gravixSetLogLevel).
   */
  log?: boolean;
}

type Listener = (s: GravixDiagnosticsSnapshot | undefined) => void;

/**
 * Samples a room's diagnostics while it has subscribers and is connected.
 * Errors and disconnect reasons are collected from the moment it is created.
 */
export class GravixDiagnosticsMonitor {
  private readonly listeners = new Set<Listener>();
  private readonly mem: GravixDiagnosticsMemory = new Map();
  private readonly errors: Array<{ at: number; message: string }> = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private reading = false;
  private watching = false;
  private lastWarnings = new Set<string>();
  private _value: GravixDiagnosticsSnapshot | undefined;
  readonly intervalMs: number;
  log: boolean;

  constructor(
    readonly room: Room,
    options: GravixDiagnosticsOptions = {}
  ) {
    this.intervalMs = options.intervalMs ?? 2000;
    this.log = options.log ?? false;
    room.on(RoomEvent.Disconnected, this.onDisconnected);
    room.on(RoomEvent.MediaDevicesError, this.onDeviceError);
    room.on(RoomEvent.ConnectionStateChanged, this.sync);
  }

  /** Console output only in a debug build, never in a release build. */
  private logging(): boolean {
    return this.log && gravixLogAllows('info');
  }

  get value(): GravixDiagnosticsSnapshot | undefined {
    return this._value;
  }

  /** Adds an app- or effect-side error (e.g. a beauty filter failure) to the snapshot. */
  reportError(message: string) {
    message = gravixRedact(message);
    this.errors.push({ at: Date.now(), message });
    if (this.errors.length > 20) this.errors.shift();
    if (this.logging()) gravixLog('warn', `[GravixDiag] error: ${message}`);
  }

  private readonly onDisconnected = (reason?: unknown) =>
    this.reportError(`disconnected (reason ${String(reason ?? 'unknown')})`);
  private readonly onDeviceError = (e?: unknown) =>
    this.reportError(
      `camera/microphone: ${e instanceof Error ? e.message : String(e)}`
    );

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    this.watching = true;
    this.sync();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.watching = false;
      this.sync();
    };
  }

  private connected() {
    return this.room.state === ConnectionState.Connected;
  }

  private readonly sync = () => {
    const on = this.watching && this.listeners.size > 0 && this.connected();
    if (on && this.timer === undefined) {
      this.timer = setInterval(() => {
        this.sample().catch(() => {});
      }, this.intervalMs);
      this.sample().catch(() => {});
    } else if (!on && this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
      // the next sample after a pause must not count the whole gap as "since the last check"
      for (const k of [...this.mem.keys()])
        if (k.startsWith('inv:')) this.mem.delete(k);
    }
  };

  /** One snapshot now (also usable without subscribing). Never throws. */
  async sample(): Promise<GravixDiagnosticsSnapshot | undefined> {
    if (this.reading) return this._value;
    this.reading = true;
    try {
      const pcm = (this.room as unknown as RoomInternals).engine?.pcManager;
      const read = async (t?: { getStats?(): Promise<StatsReport> }) => {
        try {
          return t?.getStats ? await t.getStats() : undefined;
        } catch {
          return undefined;
        }
      };
      const [pubStats, subStats] = await Promise.all([
        read(pcm?.publisher),
        read(pcm?.subscriber),
      ]);
      const owners = new Map<string, string>();
      for (const p of this.room.remoteParticipants.values())
        for (const pub of p.trackPublications.values()) {
          const id = (
            pub.track?.mediaStreamTrack as { id?: string } | undefined
          )?.id;
          if (id) owners.set(id, p.identity);
        }
      const snap = gravixDiagnosticsFrom(
        pubStats,
        subStats,
        this.mem,
        Date.now(),
        owners,
        this.errors
      );
      this._value = snap;
      if (this.logging()) {
        gravixLog('info', gravixDiagnosticsLine(snap));
        for (const w of snap.warnings)
          if (!this.lastWarnings.has(w)) gravixLog('warn', `[GravixDiag] ${w}`);
      }
      this.lastWarnings = new Set(snap.warnings);
      for (const l of [...this.listeners]) l(snap);
      return snap;
    } catch {
      return this._value;
    } finally {
      this.reading = false;
    }
  }

  /** Stops listening to the room (the shared monitor is disposed with the room). */
  dispose() {
    this.listeners.clear();
    this.watching = false;
    this.sync();
    this.room.off(RoomEvent.Disconnected, this.onDisconnected);
    this.room.off(RoomEvent.MediaDevicesError, this.onDeviceError);
    this.room.off(RoomEvent.ConnectionStateChanged, this.sync);
  }
}

const monitors = new WeakMap<Room, GravixDiagnosticsMonitor>();

// camera guard blocks go to the room's monitor, if it has one (no strong ref to rooms)
onGravixCameraGuardBlocked((room) =>
  monitors
    .get(room as Room)
    ?.reportError(
      'blocked a second camera request (getUserMedia video) while the Gravix effect camera is live'
    )
);

/** The room's shared diagnostics monitor (created on first use). */
export function gravixDiagnostics(
  room: Room,
  options?: GravixDiagnosticsOptions
): GravixDiagnosticsMonitor {
  let m = monitors.get(room);
  if (!m) {
    m = new GravixDiagnosticsMonitor(room, options);
    monitors.set(room, m);
  } else if (options?.log !== undefined) {
    m.log = options.log;
  }
  return m;
}
