import type { Room } from 'gravix-rtc';
import { type ReactElement } from 'react';
import { type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { type GravixPingLevel, type GravixPingThresholds } from '../features/ping.js';
/**
 * The room's network ping in ms (Flutter `GravixRoomService.ping`):
 * undefined while not connected or before the first measurement. Measures
 * only while some component uses it, every 2 s.
 */
export declare function useGravixPing(room?: Room): number | undefined;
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
    render?: (ms: number | undefined, level: GravixPingLevel | undefined) => ReactElement;
}
/** A small "● 42 ms" chip for the room's network ping (Flutter `GravixPingChip`). */
export declare function GravixPingChip(props: GravixPingChipProps): ReactElement;
//# sourceMappingURL=GravixPingChip.d.ts.map