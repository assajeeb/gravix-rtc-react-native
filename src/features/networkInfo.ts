// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Feeds the network type and network-change events to the gravix-rtc core's
 * region measurement (`setGravixRegionOptions({ measurement })`), so Wi-Fi and
 * cellular keep separate cached answers and a switch re-measures. React Native
 * has neither `navigator.connection` nor `window` events.
 *
 * The app passes a NetInfo-like source (`@react-native-community/netinfo`'s
 * default export fits as it is); this package depends on none. A core without
 * `setGravixRegionOptions` (gravix-rtc <= 0.11) makes it a no-op.
 */

/** The part of a NetInfo state this package reads. */
export interface GravixNetInfoState {
  /** 'wifi' | 'cellular' | 'ethernet' | 'none' | 'unknown' | ... */
  type?: string | null;
}

/** `@react-native-community/netinfo`-shaped; `fetch` is optional. */
export interface GravixNetInfoSource {
  fetch?(): Promise<GravixNetInfoState>;
  addEventListener(
    listener: (state: GravixNetInfoState) => void
  ): (() => void) | void;
}

type Listener = () => void;

/** Returns true when the options were handed to the core. */
export function installNetworkInfo(
  core: unknown,
  source: GravixNetInfoSource | null | undefined
): boolean {
  const setOptions = (
    core as {
      setGravixRegionOptions?: (o: { measurement: object }) => void;
    } | null
  )?.setGravixRegionOptions;
  if (
    typeof setOptions !== 'function' ||
    !source ||
    typeof source.addEventListener !== 'function'
  )
    return false;

  let type: string | undefined;
  const online = new Set<Listener>();
  const note = (state: GravixNetInfoState | null | undefined) => {
    const next = typeof state?.type === 'string' ? state.type : undefined;
    const changed = next !== type;
    type = next;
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
    void source.fetch?.().then(
      (s) => {
        if (type === undefined && typeof s?.type === 'string') type = s.type;
      },
      () => {}
    );
    source.addEventListener((s) => note(s));
  } catch {
    return false;
  }
  setOptions({
    measurement: {
      networkType: () => type,
      networkKey: () => type,
      networkEvents: {
        addEventListener: (name: string, fn: Listener) => {
          if (name === 'online') online.add(fn);
        },
        removeEventListener: (name: string, fn: Listener) => {
          if (name === 'online') online.delete(fn);
        },
      },
    },
  });
  return true;
}
