import type { Room } from 'gravix-rtc';
import { type ReactNode } from 'react';
/** Makes `room` the default for every hook below it. */
export declare function GravixRoomProvider({ room, children, }: {
    room: Room;
    children?: ReactNode;
}): import("react").JSX.Element;
/** The room from `GravixRoomProvider`, or undefined. */
export declare function useRoomContext(): Room | undefined;
/** `room` if given, else the provider's; throws when there is neither. */
export declare function useEnsureRoom(room?: Room): Room;
//# sourceMappingURL=context.d.ts.map