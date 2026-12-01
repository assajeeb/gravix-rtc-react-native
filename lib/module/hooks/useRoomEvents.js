"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { useEffect, useReducer } from 'react';

/**
 * Re-renders when `room` emits any of `events`. The hooks derive their values
 * from the room on each render, so there is no copied state to go stale.
 * @internal
 */
/** @internal */

export function useRoomEvents(room, events) {
  const [version, bump] = useReducer(n => n + 1, 0);
  const key = events.join('|');
  useEffect(() => {
    const handler = () => bump();
    const emitter = room;
    for (const e of events) emitter.on(e, handler);
    // The room may have changed state between render and this effect.
    bump();
    return () => {
      for (const e of events) emitter.off(e, handler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, key]);
  return version;
}
//# sourceMappingURL=useRoomEvents.js.map