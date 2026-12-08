"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * The SDK's log level (2026-12-07). One setting for everything the SDK prints:
 * the core's logger (it names the server it connects to, the room and the
 * participant), its step lines ([GravixJoin] / [GravixPub] / [GravixRegion]),
 * react-native-webrtc's debug logger, this package's own lines
 * ([gravix-beauty], publish stall recovery, diagnostics) and, since 0.6.3,
 * this package's native lines (Android logcat, iOS NSLog: [GravixAudio],
 * [GravixNS], [GravixFX], [GravixMusic], ...) and the beauty-effects
 * package's native lines (react-native-gravix-effects 1.6.1+, when
 * installed). Native starts at `off` and follows the level once JS sets it.
 *
 * Default: `off` in a release build (`__DEV__` false), so a release app prints
 * nothing from the SDK; `info` in a debug build. Change it with
 * `registerGlobals({ logLevel })` or {@link gravixSetLogLevel} (e.g. `debug`
 * for a field test of a release build).
 */

import { GravixRegionLog, LogLevel, setLogLevel } from 'gravix-rtc';
import { nativeModuleOrNull } from "../native/module.js";

/** off < error < warn < info < debug. */

const ORDER = {
  off: 0,
  error: 1,
  warn: 2,
  info: 3,
  debug: 4
};

/** true in a debug (Metro / `__DEV__`) build; false in a release build. */
export function gravixIsDebugBuild() {
  return typeof __DEV__ !== 'undefined' && __DEV__ === true;
}
function rnWebrtcLogger() {
  try {
    // Load the package index first: it switches its logger on when it is
    // evaluated, which with Metro's inline requires can come after this call.
    require('react-native-webrtc');
    // The same module react-native-webrtc's index uses (Metro resolves its src).
    const m = require('react-native-webrtc/src/Logger');
    return m?.default ?? m;
  } catch {
    return undefined;
  }
}

/** Passes the level to this package's native code; a no-op when the module or method is missing. */
function setNativeLogLevel(level) {
  try {
    const native = nativeModuleOrNull();
    if (typeof native?.setNativeLogLevel === 'function') {
      native.setNativeLogLevel(level);
    }
  } catch {
    // not linked (jest, web) or an older native binary
  }
}

/** The optional effects package's log gate (react-native-gravix-effects 1.6.1+). */

let effectsOverride;
let effectsLoaded;
function effectsModule() {
  if (effectsOverride !== undefined) return effectsOverride;
  if (effectsLoaded !== undefined) return effectsLoaded;
  effectsLoaded = null;
  // Metro: a require inside try/catch is an optional dependency. The webrtc
  // package re-exports the core one; either has GravixEffects.
  try {
    effectsLoaded = require('react-native-gravix-effects');
  } catch {
    try {
      effectsLoaded = require('react-native-gravix-effects-webrtc');
    } catch {
      // not installed: nothing to gate
    }
  }
  return effectsLoaded;
}

/** Test seam: replaces the effects package (null = not installed; undefined = the real one). @internal */
export function setSdkLogsEffectsModuleForTesting(m) {
  effectsOverride = m;
  effectsLoaded = undefined;
}

/**
 * Passes the level to the effects package's native lines (1.6.1+:
 * `GravixEffects.setLogLevel`, off / error / warn / info; `debug` maps to
 * `info`). A no-op when the package is missing or older. The SDK never turns
 * on the package's `perfLog` (measurement builds only).
 */
function setEffectsLogLevel(level) {
  try {
    const fx = effectsModule()?.GravixEffects;
    if (typeof fx?.setLogLevel !== 'function') return;
    fx.setLogLevel(level === 'debug' ? 'info' : level)?.catch?.(() => {});
  } catch {
    // an effects build without the gate
  }
}
let current;

/** The SDK's log level now. */
export function gravixLogLevel() {
  return current ?? (gravixIsDebugBuild() ? 'info' : 'off');
}

/** Whether a line at `at` is printed at the current level. */
export function gravixLogAllows(at) {
  return ORDER[gravixLogLevel()] >= ORDER[at];
}

/** Prints one SDK line at `at` (console.log / warn / error) if the level allows it. */
export function gravixLog(at, message) {
  if (!gravixLogAllows(at)) return;
  if (at === 'error') console.error(message);else if (at === 'warn') console.warn(message);else console.log(message);
}

/**
 * Sets the SDK's log level: `off` (nothing), `error`, `warn`, `info` (the
 * SDK's step lines) or `debug` (also react-native-webrtc's own debug lines).
 */
export function gravixSetLogLevel(level) {
  current = level;
  const core = {
    off: LogLevel.silent,
    error: LogLevel.error,
    warn: LogLevel.warn,
    info: LogLevel.info,
    debug: LogLevel.debug
  };
  try {
    setLogLevel(core[level]);
  } catch {
    // older core
  }
  try {
    GravixRegionLog.enabled = ORDER[level] >= ORDER.info;
  } catch {
    // older core
  }
  const l = rnWebrtcLogger();
  try {
    l?.enable(level === 'debug' ? `${l.ROOT_PREFIX ?? 'rn-webrtc'}:*` : '');
  } catch {
    // ignore
  }
  setNativeLogLevel(level);
  setEffectsLogLevel(level);
}

/** Applies the level for this build unless the app set one. Called when the package loads. */
export function applyDefaultSdkLogs() {
  gravixSetLogLevel(gravixLogLevel());
}
//# sourceMappingURL=sdkLogs.js.map