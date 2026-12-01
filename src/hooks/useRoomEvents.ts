// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import type { Room, RoomEvent } from 'gravix-rtc';
import { useEffect, useReducer } from 'react';

/**
 * Re-renders when `room` emits any of `events`. The hooks derive their values
 * from the room on each render, so there is no copied state to go stale.
 * @internal
 */
/** @internal */
export type Emitter = {
  on(event: string, handler: () => void): unknown;
  off(event: string, handler: () => void): unknown;
};

export function useRoomEvents(
  room: Room,
  events: readonly RoomEvent[]
): number {
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  const key = events.join('|');
  useEffect(() => {
    const handler = () => bump();
    const emitter = room as unknown as Emitter;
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
