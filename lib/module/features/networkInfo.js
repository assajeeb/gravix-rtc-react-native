"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Feeds the network type and network-change events to the gravix-rtc core's
 * region measurement (`setGravixRegionOptions({ measurement })`), so Wi-Fi and
 * cellular keep separate cached answers and a switch re-measures. React Native
 * has neither `navigator.connection` nor `window` events.
 *
 * The source is NetInfo-like (`@react-native-community/netinfo`'s default
 * export fits as it is); this package depends on none. 0.8.0: without one from
 * the app, `registerGlobals` uses the `GravixRtc` native module's
 * (`createNativeNetworkSource`, src/features/autoRegion.ts). A core without
 * `setGravixRegionOptions` (gravix-rtc <= 0.11) makes it a no-op.
 */

/** The part of a NetInfo state this package reads. */

/** `@react-native-community/netinfo`-shaped; `fetch` is optional. */

/** Returns true when the options were handed to the core. */
export function installNetworkInfo(core, source) {
  const setOptions = core?.setGravixRegionOptions;
  if (typeof setOptions !== 'function' || !source || typeof source.addEventListener !== 'function') return false;
  let type;
  let key;
  const online = new Set();
  const note = state => {
    const next = typeof state?.type === 'string' ? state.type : undefined;
    const nextKey = typeof state?.key === 'string' ? state.key : next;
    const changed = next !== type || nextKey !== key;
    type = next;
    key = nextKey;
    // a change to 'none' is not an 'online' event: the next change back is
    if (changed && next !== 'none') {
      for (const fn of [...online]) {
        try {
          fn();
        } catch {
          // a listener must not break the feed
        }
      }
    }
  };
  try {
    // the first event is the current state (NetInfo does this); a source
    // without it can give `fetch`. Neither fires the listeners: `type` is unset.
    void source.fetch?.().then(s => {
      if (type === undefined && typeof s?.type === 'string') {
        type = s.type;
        key = typeof s.key === 'string' ? s.key : s.type;
      }
    }, () => {});
    source.addEventListener(s => note(s));
  } catch {
    return false;
  }
  installNavigatorConnection(() => type, online);
  setOptions({
    measurement: {
      networkType: () => type,
      networkKey: () => key,
      networkEvents: {
        addEventListener: (name, fn) => {
          if (name === 'online') online.add(fn);
        },
        removeEventListener: (name, fn) => {
          if (name === 'online') online.delete(fn);
        }
      }
    }
  });
  return true;
}

/**
 * 0.8.0: React Native has no `navigator.connection`, so the core's join request
 * (`network=`) and join report said "unknown". A minimal stand-in with `type`
 * and 'change' events, only where there is none. The core's RTCEngine reads it
 * on web only (isWeb()), so a React Native session does not reconnect on it.
 */
function installNavigatorConnection(type, online) {
  const g = globalThis;
  if (!g.navigator || g.navigator.connection !== undefined) return;
  try {
    Object.defineProperty(g.navigator, 'connection', {
      configurable: true,
      enumerable: true,
      value: {
        get type() {
          return type();
        },
        // fired with the measurement's 'online' (a change to a usable network)
        addEventListener(name, fn) {
          if (name === 'change') online.add(fn);
        },
        removeEventListener(name, fn) {
          if (name === 'change') online.delete(fn);
        }
      }
    });
  } catch {
    // a frozen navigator: the join report keeps "unknown"
  }
}
//# sourceMappingURL=networkInfo.js.map