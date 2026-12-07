// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import type { Room } from 'gravix-rtc';
import { type ReactElement, useEffect, useState } from 'react';
import {
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { useEnsureRoom } from '../hooks/context';
import {
  type GravixDiagnosticsOptions,
  type GravixDiagnosticsSnapshot,
  gravixDiagnostics,
  gravixIsDebugBuild,
} from '../features/diagnostics';

/**
 * The room's diagnostics snapshot, every 2 s while mounted and connected
 * (Flutter `GravixRoomService.diagnostics`). For developers: wire it to a
 * debug screen, or use {@link GravixDiagnosticsOverlay}.
 */
export function useGravixDiagnostics(
  room?: Room,
  options?: GravixDiagnosticsOptions
): GravixDiagnosticsSnapshot | undefined {
  const r = useEnsureRoom(room);
  const log = options?.log;
  const [snap, setSnap] = useState<GravixDiagnosticsSnapshot | undefined>(
    () => gravixDiagnostics(r).value
  );
  useEffect(() => {
    const m = gravixDiagnostics(r, log === undefined ? undefined : { log });
    setSnap(m.value);
    return m.subscribe(setSnap);
  }, [r, log]);
  return snap;
}

const f = (v: number | undefined, unit = '') =>
  v === undefined ? '?' : `${v}${unit}`;

/**
 * A developer overlay with the live diagnostics and warnings. Not for end
 * users: it renders nothing in a release build unless `enabledInRelease`.
 */
export function GravixDiagnosticsOverlay(props: {
  room?: Room;
  /** Show it in a release build too (default false: debug builds only). */
  enabledInRelease?: boolean;
  /** Also log one line per sample to the console. */
  log?: boolean;
  style?: StyleProp<ViewStyle>;
}): ReactElement | null {
  if (!props.enabledInRelease && !gravixIsDebugBuild()) return null;
  return <DiagnosticsBox {...props} />;
}

function DiagnosticsBox(props: {
  room?: Room;
  log?: boolean;
  style?: StyleProp<ViewStyle>;
}): ReactElement {
  const s = useGravixDiagnostics(props.room, { log: props.log });
  const lines: string[] = [];
  if (!s) {
    lines.push('diagnostics: waiting for the room…');
  } else {
    lines.push(
      `rtt ${f(s.rttMs, ' ms')}  path ${s.transport ?? '?'}  uplink ${f(s.availableUplinkKbps, ' kbps')}`
    );
    if (s.camera)
      lines.push(
        `camera/beauty ${f(s.camera.width)}x${f(s.camera.height)} @ ${f(s.camera.fps)} fps`
      );
    for (const l of s.videoLayers)
      lines.push(
        `send ${l.rid || 'video'} ${s.videoCodec ?? ''} ${f(l.width)}x${f(l.height)} @ ${f(l.fps)} fps ${f(l.kbps, ' kbps')} ${l.hardware === undefined ? '' : l.hardware ? 'HW' : 'SW'} ${l.encoder ?? ''} limit ${l.qualityLimitation ?? '?'} loss ${f(l.lossPct, '%')}`
      );
    if (s.audioOut)
      lines.push(
        `mic ${f(s.audioOut.kbps, ' kbps')} loss ${f(s.audioOut.lossPct, '%')}`
      );
    for (const v of s.inboundVideo)
      lines.push(
        `recv video ${v.participant ?? '?'} ${f(v.width)}x${f(v.height)} @ ${f(v.fps)} fps loss ${f(v.lossPct, '%')} dropped ${f(v.framesDropped)} freezes ${f(v.freezes)}`
      );
    for (const a of s.inboundAudio)
      lines.push(
        `recv audio ${a.participant ?? '?'} loss ${f(a.lossPct, '%')} concealed ${f(a.concealedPct, '%')} jitter ${f(a.jitterMs, ' ms')}`
      );
  }
  return (
    <View style={[styles.box, props.style]} pointerEvents="box-none">
      <ScrollView>
        {lines.map((l, i) => (
          <Text key={`l${i}`} style={styles.text}>
            {l}
          </Text>
        ))}
        {s?.warnings.map((w, i) => (
          <Text key={`w${i}`} style={[styles.text, styles.warn]}>
            ⚠ {w}
          </Text>
        ))}
        {s?.errors.slice(-5).map((e, i) => (
          <Text key={`e${i}`} style={[styles.text, styles.err]}>
            ✖ {e.message}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    maxHeight: 260,
    padding: 6,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  text: { color: '#FFFFFF', fontSize: 10, fontFamily: 'monospace' },
  warn: { color: '#F1C40F' },
  err: { color: '#FF6B6B' },
});
