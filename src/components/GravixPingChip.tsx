// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import type { Room } from 'gravix-rtc';
import { type ReactElement, useEffect, useState } from 'react';
import {
  type StyleProp,
  StyleSheet,
  Text,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import { useEnsureRoom } from '../hooks/context';
import {
  type GravixPingLevel,
  type GravixPingThresholds,
  gravixPingLevel,
  gravixPingMonitor,
} from '../features/ping';

/**
 * The room's network ping in ms (Flutter `GravixRoomService.ping`):
 * undefined while not connected or before the first measurement. Measures
 * only while some component uses it, every 2 s.
 */
export function useGravixPing(room?: Room): number | undefined {
  const r = useEnsureRoom(room);
  const [ms, setMs] = useState<number | undefined>(
    () => gravixPingMonitor(r).value
  );
  useEffect(() => {
    const m = gravixPingMonitor(r);
    setMs(m.value);
    return m.subscribe(setMs);
  }, [r]);
  return ms;
}

export interface GravixPingChipProps {
  /** Defaults to the GravixRoomProvider's room. */
  room?: Room;
  thresholds?: GravixPingThresholds;
  colors?: Partial<Record<GravixPingLevel | 'unknown', string>>;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  /** Shown before the first measurement and while not connected. Default '-- ms'. */
  placeholder?: string;
  /** Replaces the default look. */
  render?: (
    ms: number | undefined,
    level: GravixPingLevel | undefined
  ) => ReactElement;
}

const DEFAULT_COLORS = {
  good: '#2ECC71',
  fair: '#F1C40F',
  poor: '#E74C3C',
  unknown: '#9E9E9E',
};

/** A small "● 42 ms" chip for the room's network ping (Flutter `GravixPingChip`). */
export function GravixPingChip(props: GravixPingChipProps): ReactElement {
  const ms = useGravixPing(props.room);
  const level =
    ms === undefined ? undefined : gravixPingLevel(ms, props.thresholds);
  if (props.render) return props.render(ms, level);
  const colors = { ...DEFAULT_COLORS, ...props.colors };
  return (
    <View style={[styles.chip, props.style]}>
      <View
        style={[styles.dot, { backgroundColor: colors[level ?? 'unknown'] }]}
      />
      <Text style={[styles.text, props.textStyle]}>
        {ms === undefined ? (props.placeholder ?? '-- ms') : `${ms} ms`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.53)',
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
  text: { color: '#FFFFFF', fontSize: 12 },
});
