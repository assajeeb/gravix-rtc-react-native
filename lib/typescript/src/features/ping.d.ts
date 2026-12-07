/**
 * The network ping of a room (Flutter `GravixRoomService.ping`): the round
 * trip, in ms, of the live media path between this device and the Gravix
 * server the room is on, read from the peer connection's selected ICE
 * candidate pair. The app never needs (or sees) the server's address.
 *
 * Cost: one monitor per Room, shared by every {@link useGravixPing} /
 * GravixPingChip; getStats() is polled only while one of them is mounted AND
 * the room is connected, every 2 s. An app that never shows the ping pays
 * nothing.
 */
import { type Room } from 'gravix-rtc';
type StatsRecord = Record<string, unknown>;
type StatsReport = {
    forEach(fn: (r: StatsRecord) => void): void;
};
/** How good a ping is, by {@link GravixPingThresholds}. */
export type GravixPingLevel = 'good' | 'fair' | 'poor';
export interface GravixPingThresholds {
    /** Below this the ping is `good`. Default 100. */
    goodBelowMs?: number;
    /** Below this (at or above goodBelowMs) it is `fair`, else `poor`. Default 250. */
    fairBelowMs?: number;
}
export declare function gravixPingLevel(ms: number, t?: GravixPingThresholds): GravixPingLevel;
/**
 * Round trip of the selected ICE candidate pair in ms, or undefined when
 * nothing is measured yet (never 0). The pair named by the transport's
 * `selectedCandidatePairId`, else one marked `selected`, else a nominated +
 * succeeded one (same order as Flutter `gravixSelectedPairRttMs`).
 */
export declare function gravixSelectedPairRttMs(report: StatsReport | undefined): number | undefined;
/** One ping measurement for a room, ms. Never throws. */
export declare function readGravixPingMs(room: Room): Promise<number | undefined>;
type Listener = (ms: number | undefined) => void;
/**
 * Polls a room's ping while it has listeners and the room is connected.
 * Use {@link gravixPingMonitor} to get the room's shared instance.
 */
export declare class GravixPingMonitor {
    readonly room: Room;
    readonly intervalMs: number;
    private readonly read;
    private readonly listeners;
    private timer;
    private reading;
    private _value;
    private watching;
    constructor(room: Room, intervalMs?: number, read?: (room: Room) => Promise<number | undefined>);
    /** The last ping in ms; undefined while not connected or not measured yet. */
    get value(): number | undefined;
    /** Starts measuring (if connected); returns the unsubscribe. */
    subscribe(listener: Listener): () => void;
    private connected;
    private readonly sync;
    private set;
    private tick;
}
/** The room's shared ping monitor. */
export declare function gravixPingMonitor(room: Room): GravixPingMonitor;
export {};
//# sourceMappingURL=ping.d.ts.map