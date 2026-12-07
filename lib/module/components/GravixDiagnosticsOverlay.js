"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useEnsureRoom } from "../hooks/context.js";
import { gravixDiagnostics, gravixIsDebugBuild } from "../features/diagnostics.js";

/**
 * The room's diagnostics snapshot, every 2 s while mounted and connected
 * (Flutter `GravixRoomService.diagnostics`). For developers: wire it to a
 * debug screen, or use {@link GravixDiagnosticsOverlay}.
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
export function useGravixDiagnostics(room, options) {
  const r = useEnsureRoom(room);
  const log = options?.log;
  const [snap, setSnap] = useState(() => gravixDiagnostics(r).value);
  useEffect(() => {
    const m = gravixDiagnostics(r, log === undefined ? undefined : {
      log
    });
    setSnap(m.value);
    return m.subscribe(setSnap);
  }, [r, log]);
  return snap;
}
const f = (v, unit = '') => v === undefined ? '?' : `${v}${unit}`;

/**
 * A developer overlay with the live diagnostics and warnings. Not for end
 * users: it renders nothing in a release build unless `enabledInRelease`.
 */
export function GravixDiagnosticsOverlay(props) {
  if (!props.enabledInRelease && !gravixIsDebugBuild()) return null;
  return /*#__PURE__*/_jsx(DiagnosticsBox, {
    ...props
  });
}
function DiagnosticsBox(props) {
  const s = useGravixDiagnostics(props.room, {
    log: props.log
  });
  const lines = [];
  if (!s) {
    lines.push('diagnostics: waiting for the room…');
  } else {
    lines.push(`rtt ${f(s.rttMs, ' ms')}  path ${s.transport ?? '?'}  uplink ${f(s.availableUplinkKbps, ' kbps')}`);
    if (s.camera) lines.push(`camera/beauty ${f(s.camera.width)}x${f(s.camera.height)} @ ${f(s.camera.fps)} fps`);
    for (const l of s.videoLayers) lines.push(`send ${l.rid || 'video'} ${s.videoCodec ?? ''} ${f(l.width)}x${f(l.height)} @ ${f(l.fps)} fps ${f(l.kbps, ' kbps')} ${l.hardware === undefined ? '' : l.hardware ? 'HW' : 'SW'} ${l.encoder ?? ''} limit ${l.qualityLimitation ?? '?'} loss ${f(l.lossPct, '%')}`);
    if (s.audioOut) lines.push(`mic ${f(s.audioOut.kbps, ' kbps')} loss ${f(s.audioOut.lossPct, '%')}`);
    for (const v of s.inboundVideo) lines.push(`recv video ${v.participant ?? '?'} ${f(v.width)}x${f(v.height)} @ ${f(v.fps)} fps loss ${f(v.lossPct, '%')} dropped ${f(v.framesDropped)} freezes ${f(v.freezes)}`);
    for (const a of s.inboundAudio) lines.push(`recv audio ${a.participant ?? '?'} loss ${f(a.lossPct, '%')} concealed ${f(a.concealedPct, '%')} jitter ${f(a.jitterMs, ' ms')}`);
  }
  return /*#__PURE__*/_jsx(View, {
    style: [styles.box, props.style],
    pointerEvents: "box-none",
    children: /*#__PURE__*/_jsxs(ScrollView, {
      children: [lines.map((l, i) => /*#__PURE__*/_jsx(Text, {
        style: styles.text,
        children: l
      }, `l${i}`)), s?.warnings.map((w, i) => /*#__PURE__*/_jsxs(Text, {
        style: [styles.text, styles.warn],
        children: ["\u26A0 ", w]
      }, `w${i}`)), s?.errors.slice(-5).map((e, i) => /*#__PURE__*/_jsxs(Text, {
        style: [styles.text, styles.err],
        children: ["\u2716 ", e.message]
      }, `e${i}`))]
    })
  });
}
const styles = StyleSheet.create({
  box: {
    maxHeight: 260,
    padding: 6,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.7)'
  },
  text: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: 'monospace'
  },
  warn: {
    color: '#F1C40F'
  },
  err: {
    color: '#FF6B6B'
  }
});
//# sourceMappingURL=GravixDiagnosticsOverlay.js.map