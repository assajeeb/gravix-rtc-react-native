// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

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

import { ConnectionState, type Room, RoomEvent } from 'gravix-rtc';

type StatsRecord = Record<string, unknown>;
type StatsReport = { forEach(fn: (r: StatsRecord) => void): void };
interface StatsSource {
  getStats?(): Promise<StatsReport>;
}

/** How good a ping is, by {@link GravixPingThresholds}. */
export type GravixPingLevel = 'good' | 'fair' | 'poor';

export interface GravixPingThresholds {
  /** Below this the ping is `good`. Default 100. */
  goodBelowMs?: number;
  /** Below this (at or above goodBelowMs) it is `fair`, else `poor`. Default 250. */
  fairBelowMs?: number;
}

export function gravixPingLevel(
  ms: number,
  t: GravixPingThresholds = {}
): GravixPingLevel {
  const good = t.goodBelowMs ?? 100;
  const fair = t.fairBelowMs ?? 250;
  return ms < good ? 'good' : ms < fair ? 'fair' : 'poor';
}

/**
 * Round trip of the selected ICE candidate pair in ms, or undefined when
 * nothing is measured yet (never 0). The pair named by the transport's
 * `selectedCandidatePairId`, else one marked `selected`, else a nominated +
 * succeeded one (same order as Flutter `gravixSelectedPairRttMs`).
 */
export function gravixSelectedPairRttMs(
  report: StatsReport | undefined
): number | undefined {
  if (!report) return undefined;
  let selectedId: string | undefined;
  const pairs = new Map<string, StatsRecord>();
  report.forEach((r) => {
    if (r.type === 'transport') {
      const id = r.selectedCandidatePairId;
      if (typeof id === 'string' && id) selectedId = id;
    } else if (r.type === 'candidate-pair') {
      pairs.set(String(r.id), r);
    }
  });
  const yes = (v: unknown) => v === true || v === 'true';
  const rtt = (p?: StatsRecord) => {
    const d = Number(p?.currentRoundTripTime);
    return Number.isFinite(d) && d > 0 ? d * 1000 : undefined;
  };
  const byId = selectedId ? rtt(pairs.get(selectedId)) : undefined;
  if (byId !== undefined) return byId;
  for (const p of pairs.values()) {
    const r = yes(p.selected) ? rtt(p) : undefined;
    if (r !== undefined) return r;
  }
  for (const p of pairs.values()) {
    const r = yes(p.nominated) && p.state === 'succeeded' ? rtt(p) : undefined;
    if (r !== undefined) return r;
  }
  return undefined;
}

/** gravix-rtc internals read here (typed loosely: peer range >=0.10). */
interface RoomInternals {
  engine?: {
    pcManager?: { publisher?: StatsSource; subscriber?: StatsSource };
  };
}

/** One ping measurement for a room, ms. Never throws. */
export async function readGravixPingMs(
  room: Room
): Promise<number | undefined> {
  const pcm = (room as unknown as RoomInternals).engine?.pcManager;
  const sources: Array<StatsSource | undefined> = [
    pcm?.subscriber,
    pcm?.publisher,
  ];
  for (const s of sources) {
    if (!s?.getStats) continue;
    try {
      const ms = gravixSelectedPairRttMs(await s.getStats());
      if (ms !== undefined) return ms;
    } catch {
      // a closed transport: try the next one
    }
  }
  // Fallback for a core without pcManager: any local or remote track's report.
  const pubs = [
    ...room.localParticipant.trackPublications.values(),
    ...[...room.remoteParticipants.values()].flatMap((p) => [
      ...p.trackPublications.values(),
    ]),
  ];
  for (const pub of pubs) {
    const track = pub.track as
      { getRTCStatsReport?(): Promise<StatsReport | undefined> } | undefined;
    if (!track?.getRTCStatsReport) continue;
    try {
      const ms = gravixSelectedPairRttMs(await track.getRTCStatsReport());
      if (ms !== undefined) return ms;
    } catch {
      // ignore
    }
  }
  return undefined;
}

type Listener = (ms: number | undefined) => void;

/**
 * Polls a room's ping while it has listeners and the room is connected.
 * Use {@link gravixPingMonitor} to get the room's shared instance.
 */
export class GravixPingMonitor {
  private readonly listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private reading = false;
  private _value: number | undefined;
  private watching = false;

  constructor(
    readonly room: Room,
    readonly intervalMs = 2000,
    private readonly read: (
      room: Room
    ) => Promise<number | undefined> = readGravixPingMs
  ) {}

  /** The last ping in ms; undefined while not connected or not measured yet. */
  get value(): number | undefined {
    return this._value;
  }

  /** Starts measuring (if connected); returns the unsubscribe. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    if (!this.watching) {
      this.watching = true;
      this.room.on(RoomEvent.ConnectionStateChanged, this.sync);
    }
    this.sync();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        if (this.watching) {
          this.watching = false;
          this.room.off(RoomEvent.ConnectionStateChanged, this.sync);
        }
        this.sync();
      }
    };
  }

  private connected(): boolean {
    return this.room.state === ConnectionState.Connected;
  }

  private readonly sync = () => {
    const on = this.listeners.size > 0 && this.connected();
    if (on && this.timer === undefined) {
      this.timer = setInterval(() => {
        this.tick().catch(() => {});
      }, this.intervalMs);
      this.tick().catch(() => {});
    } else if (!on && this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (!this.connected()) this.set(undefined);
  };

  private set(v: number | undefined) {
    if (v === this._value) return;
    this._value = v;
    for (const l of [...this.listeners]) l(v);
  }

  private async tick() {
    if (this.reading) return;
    this.reading = true;
    try {
      const ms = await this.read(this.room);
      // finished after a disconnect or the last listener left: no stale number
      if (this.timer === undefined || !this.connected()) return;
      if (ms !== undefined && Number.isFinite(ms) && ms >= 0)
        this.set(Math.round(ms));
    } catch {
      // a missed sample is harmless
    } finally {
      this.reading = false;
    }
  }
}

const monitors = new WeakMap<Room, GravixPingMonitor>();

/** The room's shared ping monitor. */
export function gravixPingMonitor(room: Room): GravixPingMonitor {
  let m = monitors.get(room);
  if (!m) {
    m = new GravixPingMonitor(room);
    monitors.set(room, m);
  }
  return m;
}
