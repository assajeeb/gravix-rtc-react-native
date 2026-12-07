"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useEnsureRoom } from "../hooks/context.js";
import { gravixPingLevel, gravixPingMonitor } from "../features/ping.js";

/**
 * The room's network ping in ms (Flutter `GravixRoomService.ping`):
 * undefined while not connected or before the first measurement. Measures
 * only while some component uses it, every 2 s.
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
export function useGravixPing(room) {
  const r = useEnsureRoom(room);
  const [ms, setMs] = useState(() => gravixPingMonitor(r).value);
  useEffect(() => {
    const m = gravixPingMonitor(r);
    setMs(m.value);
    return m.subscribe(setMs);
  }, [r]);
  return ms;
}
const DEFAULT_COLORS = {
  good: '#2ECC71',
  fair: '#F1C40F',
  poor: '#E74C3C',
  unknown: '#9E9E9E'
};

/** A small "● 42 ms" chip for the room's network ping (Flutter `GravixPingChip`). */
export function GravixPingChip(props) {
  const ms = useGravixPing(props.room);
  const level = ms === undefined ? undefined : gravixPingLevel(ms, props.thresholds);
  if (props.render) return props.render(ms, level);
  const colors = {
    ...DEFAULT_COLORS,
    ...props.colors
  };
  return /*#__PURE__*/_jsxs(View, {
    style: [styles.chip, props.style],
    children: [/*#__PURE__*/_jsx(View, {
      style: [styles.dot, {
        backgroundColor: colors[level ?? 'unknown']
      }]
    }), /*#__PURE__*/_jsx(Text, {
      style: [styles.text, props.textStyle],
      children: ms === undefined ? props.placeholder ?? '-- ms' : `${ms} ms`
    })]
  });
}
const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.53)'
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6
  },
  text: {
    color: '#FFFFFF',
    fontSize: 12
  }
});
//# sourceMappingURL=GravixPingChip.js.map