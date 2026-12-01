import type { Room, RoomEvent } from 'gravix-rtc';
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
export declare function useRoomEvents(room: Room, events: readonly RoomEvent[]): number;
//# sourceMappingURL=useRoomEvents.d.ts.map