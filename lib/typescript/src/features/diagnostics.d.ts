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
import { type Room } from 'gravix-rtc';
type StatsRecord = Record<string, unknown>;
/** true in a debug (Metro / `__DEV__`) build; false in a release build. */
export { gravixIsDebugBuild } from './sdkLogs.js';
/**
 * Removes server addresses from a message before it is kept or shown: URLs,
 * IP addresses and host names become placeholders.
 */
export declare function gravixRedact(message: string): string;
type StatsReport = {
    forEach(fn: (r: StatsRecord) => void): void;
};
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
    camera?: {
        width?: number;
        height?: number;
        fps?: number;
    };
    /** 'video/H264', 'video/VP8', ... */
    videoCodec?: string;
    videoLayers: GravixOutboundVideoLayer[];
    /** Microphone upload loss %, and its bitrate. */
    audioOut?: {
        kbps?: number;
        lossPct?: number;
    };
    inboundVideo: GravixInboundVideo[];
    inboundAudio: GravixInboundAudio[];
    /** Plain-language findings, worst first. */
    warnings: string[];
    /** Recent errors and disconnects (newest last), at most 20. */
    errors: Array<{
        at: number;
        message: string;
    }>;
}
/**
 * What {@link gravixDiagnosticsFrom} keeps between samples: byte counters,
 * and (key `inv:<track>`, 2026-12-08) the freeze / dropped / received frame
 * counters of each received video track for per-sample deltas.
 */
export type GravixDiagnosticsMemory = Map<string, {
    bytes: number;
    at: number;
    freezes?: number;
    dropped?: number;
    received?: number;
}>;
/**
 * Builds a snapshot from the publisher and subscriber peer connections'
 * stats. Pure (except the byte counters it keeps in `mem`), so it is unit
 * tested with recorded stats.
 */
export declare function gravixDiagnosticsFrom(publisher: StatsReport | undefined, subscriber: StatsReport | undefined, mem: GravixDiagnosticsMemory, now: number, trackOwners?: Map<string, string>, errors?: Array<{
    at: number;
    message: string;
}>): GravixDiagnosticsSnapshot;
/** The plain-language checks (exported for tests and custom overlays). */
export declare function gravixDiagnosticWarnings(s: GravixDiagnosticsSnapshot): string[];
/** One line for logs (no server address). */
export declare function gravixDiagnosticsLine(s: GravixDiagnosticsSnapshot): string;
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
export declare class GravixDiagnosticsMonitor {
    readonly room: Room;
    private readonly listeners;
    private readonly mem;
    private readonly errors;
    private timer;
    private reading;
    private watching;
    private lastWarnings;
    private _value;
    readonly intervalMs: number;
    log: boolean;
    constructor(room: Room, options?: GravixDiagnosticsOptions);
    /** Console output only in a debug build, never in a release build. */
    private logging;
    get value(): GravixDiagnosticsSnapshot | undefined;
    /** Adds an app- or effect-side error (e.g. a beauty filter failure) to the snapshot. */
    reportError(message: string): void;
    private readonly onDisconnected;
    private readonly onDeviceError;
    subscribe(listener: Listener): () => void;
    private connected;
    private readonly sync;
    /** One snapshot now (also usable without subscribing). Never throws. */
    sample(): Promise<GravixDiagnosticsSnapshot | undefined>;
    /** Stops listening to the room (the shared monitor is disposed with the room). */
    dispose(): void;
}
/** The room's shared diagnostics monitor (created on first use). */
export declare function gravixDiagnostics(room: Room, options?: GravixDiagnosticsOptions): GravixDiagnosticsMonitor;
//# sourceMappingURL=diagnostics.d.ts.map