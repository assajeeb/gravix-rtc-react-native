"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { createContext, useContext } from 'react';
import { jsx as _jsx } from "react/jsx-runtime";
const GravixRoomContext = /*#__PURE__*/createContext(undefined);

/** Makes `room` the default for every hook below it. */
export function GravixRoomProvider({
  room,
  children
}) {
  return /*#__PURE__*/_jsx(GravixRoomContext.Provider, {
    value: room,
    children: children
  });
}

/** The room from `GravixRoomProvider`, or undefined. */
export function useRoomContext() {
  return useContext(GravixRoomContext);
}

/** `room` if given, else the provider's; throws when there is neither. */
export function useEnsureRoom(room) {
  const ctx = useRoomContext();
  const r = room ?? ctx;
  if (!r) {
    throw new Error('No Room: pass one to the hook or wrap the tree in <GravixRoomProvider room={room}>');
  }
  return r;
}
//# sourceMappingURL=context.js.map