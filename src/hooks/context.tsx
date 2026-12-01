// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import type { Room } from 'gravix-rtc';
import { createContext, type ReactNode, useContext } from 'react';

const GravixRoomContext = createContext<Room | undefined>(undefined);

/** Makes `room` the default for every hook below it. */
export function GravixRoomProvider({
  room,
  children,
}: {
  room: Room;
  children?: ReactNode;
}) {
  return (
    <GravixRoomContext.Provider value={room}>
      {children}
    </GravixRoomContext.Provider>
  );
}

/** The room from `GravixRoomProvider`, or undefined. */
export function useRoomContext(): Room | undefined {
  return useContext(GravixRoomContext);
}

/** `room` if given, else the provider's; throws when there is neither. */
export function useEnsureRoom(room?: Room): Room {
  const ctx = useRoomContext();
  const r = room ?? ctx;
  if (!r) {
    throw new Error(
      'No Room: pass one to the hook or wrap the tree in <GravixRoomProvider room={room}>'
    );
  }
  return r;
}
