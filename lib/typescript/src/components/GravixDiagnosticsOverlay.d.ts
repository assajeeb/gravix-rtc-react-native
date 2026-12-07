import type { Room } from 'gravix-rtc';
import { type ReactElement } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { type GravixDiagnosticsOptions, type GravixDiagnosticsSnapshot } from '../features/diagnostics.js';
/**
 * The room's diagnostics snapshot, every 2 s while mounted and connected
 * (Flutter `GravixRoomService.diagnostics`). For developers: wire it to a
 * debug screen, or use {@link GravixDiagnosticsOverlay}.
 */
export declare function useGravixDiagnostics(room?: Room, options?: GravixDiagnosticsOptions): GravixDiagnosticsSnapshot | undefined;
/**
 * A developer overlay with the live diagnostics and warnings. Not for end
 * users: it renders nothing in a release build unless `enabledInRelease`.
 */
export declare function GravixDiagnosticsOverlay(props: {
    room?: Room;
    /** Show it in a release build too (default false: debug builds only). */
    enabledInRelease?: boolean;
    /** Also log one line per sample to the console. */
    log?: boolean;
    style?: StyleProp<ViewStyle>;
}): ReactElement | null;
//# sourceMappingURL=GravixDiagnosticsOverlay.d.ts.map