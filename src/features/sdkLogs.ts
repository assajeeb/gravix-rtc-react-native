// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * The SDK's log level (2026-12-07). One setting for everything the SDK prints:
 * the core's logger (it names the server it connects to, the room and the
 * participant), its step lines ([GravixJoin] / [GravixPub] / [GravixRegion]),
 * react-native-webrtc's debug logger, and this package's own lines
 * ([gravix-beauty], publish stall recovery, diagnostics).
 *
 * Default: `off` in a release build (`__DEV__` false), so a release app prints
 * nothing from the SDK; `info` in a debug build. Change it with
 * `registerGlobals({ logLevel })` or {@link gravixSetLogLevel} (e.g. `debug`
 * for a field test of a release build).
 */

import { GravixRegionLog, LogLevel, setLogLevel } from 'gravix-rtc';

/** off < error < warn < info < debug. */
export type GravixLogLevel = 'off' | 'error' | 'warn' | 'info' | 'debug';

const ORDER: Record<GravixLogLevel, number> = {
  off: 0,
  error: 1,
  warn: 2,
  info: 3,
  debug: 4,
};

/** true in a debug (Metro / `__DEV__`) build; false in a release build. */
export function gravixIsDebugBuild(): boolean {
  return typeof __DEV__ !== 'undefined' && __DEV__ === true;
}

type RnWebrtcLogger = { enable(ns: string): void; ROOT_PREFIX?: string };

function rnWebrtcLogger(): RnWebrtcLogger | undefined {
  try {
    // Load the package index first: it switches its logger on when it is
    // evaluated, which with Metro's inline requires can come after this call.
    require('react-native-webrtc');
    // The same module react-native-webrtc's index uses (Metro resolves its src).
    const m = require('react-native-webrtc/src/Logger');
    return (m?.default ?? m) as RnWebrtcLogger;
  } catch {
    return undefined;
  }
}

let current: GravixLogLevel | undefined;

/** The SDK's log level now. */
export function gravixLogLevel(): GravixLogLevel {
  return current ?? (gravixIsDebugBuild() ? 'info' : 'off');
}

/** Whether a line at `at` is printed at the current level. */
export function gravixLogAllows(at: Exclude<GravixLogLevel, 'off'>): boolean {
  return ORDER[gravixLogLevel()] >= ORDER[at];
}

/** Prints one SDK line at `at` (console.log / warn / error) if the level allows it. */
export function gravixLog(
  at: Exclude<GravixLogLevel, 'off'>,
  message: string
): void {
  if (!gravixLogAllows(at)) return;
  if (at === 'error') console.error(message);
  else if (at === 'warn') console.warn(message);
  else console.log(message);
}

/**
 * Sets the SDK's log level: `off` (nothing), `error`, `warn`, `info` (the
 * SDK's step lines) or `debug` (also react-native-webrtc's own debug lines).
 */
export function gravixSetLogLevel(level: GravixLogLevel): void {
  current = level;
  const core: Record<GravixLogLevel, LogLevel> = {
    off: LogLevel.silent,
    error: LogLevel.error,
    warn: LogLevel.warn,
    info: LogLevel.info,
    debug: LogLevel.debug,
  };
  try {
    setLogLevel(core[level]);
  } catch {
    // older core
  }
  try {
    (GravixRegionLog as { enabled?: boolean }).enabled =
      ORDER[level] >= ORDER.info;
  } catch {
    // older core
  }
  const l = rnWebrtcLogger();
  try {
    l?.enable(level === 'debug' ? `${l.ROOT_PREFIX ?? 'rn-webrtc'}:*` : '');
  } catch {
    // ignore
  }
}

/** Applies the level for this build unless the app set one. Called when the package loads. */
export function applyDefaultSdkLogs(): void {
  gravixSetLogLevel(gravixLogLevel());
}
