"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Android microphone processing constraints that libwebrtc actually reads.
 *
 * react-native-webrtc 155 hands the `audio` constraints to
 * `PeerConnectionFactory.createAudioSource(MediaConstraints)` key by key, as
 * they come. libwebrtc's legacy constraint parser (org.jitsi:webrtc 155.0.1)
 * only knows the `goog*` names (`googEchoCancellation`, `googAutoGainControl`,
 * `googNoiseSuppression`, `googHighpassFilter`): the W3C names
 * `autoGainControl` / `noiseSuppression` / `echoCancellation` do not exist in
 * that binary and are dropped. So until 0.2.1 every Android capture ran WebRTC's
 * software AGC and NS even when the SDK asked for them off
 * (`webrtcProcessingFor` while Gravix NS runs), unlike Flutter, whose plugin
 * sends the `goog*` names. Measured effect (Redmi, speakerphone, far end loud
 * on the same desk): the AGC raises the acoustic loop to -6 dBFS and above.
 *
 * This copies each W3C processing constraint to its `goog*` twin. A `goog*`
 * key the caller already set is kept. Values: a boolean, or `{ exact }` /
 * `{ ideal }` holding one (other shapes are left alone).
 */
const W3C_TO_GOOG = [['echoCancellation', 'googEchoCancellation'], ['autoGainControl', 'googAutoGainControl'], ['noiseSuppression', 'googNoiseSuppression']];
function boolOf(v) {
  if (typeof v === 'boolean') return v;
  if (v && typeof v === 'object') {
    const o = v;
    if (typeof o.exact === 'boolean') return o.exact;
    if (typeof o.ideal === 'boolean') return o.ideal;
  }
  return undefined;
}
const DEFAULT_POLICY = {
  webrtcAgc: true
};

/** [audio] with [over] applied: an override may turn processing off, never back on. */
export function withProcessingOverride(audio, over) {
  const keys = Object.entries(over).filter(([, v]) => v === false);
  if (!keys.length || !audio) return audio;
  const out = typeof audio === 'object' ? {
    ...audio
  } : {};
  for (const [k] of keys) {
    out[k] = false;
    delete out[k === 'noiseSuppression' ? 'googNoiseSuppression' : 'googAutoGainControl'];
  }
  return out;
}

/** The audio constraints with the `goog*` twins added (a copy; the input is not changed). */
export function withLibwebrtcAudioKeys(audio, policy = DEFAULT_POLICY) {
  const out = {
    ...audio
  };
  for (const [w3c, goog] of W3C_TO_GOOG) {
    if (goog in out) continue;
    const b = boolOf(out[w3c]);
    if (b !== undefined) out[goog] = b;
  }
  if (!policy.webrtcAgc && !('googAutoGainControl' in audio)) out.googAutoGainControl = false;
  return out;
}

/**
 * getUserMedia constraints with the audio part mapped (video untouched;
 * `audio: true` becomes an object only when the policy forces AGC off).
 */
export function mapGetUserMediaConstraints(constraints, policy = DEFAULT_POLICY) {
  if (!constraints || typeof constraints !== 'object') return constraints;
  const c = constraints;
  if (!c.audio) return constraints;
  if (c.audio === true && policy.webrtcAgc) return constraints;
  const audio = typeof c.audio === 'object' ? c.audio : {};
  return {
    ...constraints,
    audio: withLibwebrtcAudioKeys(audio, policy)
  };
}
const WRAPPED = '__gravixGoogAudioKeys';

/**
 * Wraps `navigator.mediaDevices.getUserMedia` (installed by react-native-webrtc's
 * registerGlobals) so every capture, also the core's own re-acquire on unmute,
 * gets the mapped constraints. Idempotent. Returns whether it is installed.
 */
export function installAndroidCaptureConstraints(policy = DEFAULT_POLICY) {
  const nav = globalThis.navigator;
  const md = nav?.mediaDevices;
  const original = md?.getUserMedia;
  if (!md || typeof original !== 'function') return false;
  if (original[WRAPPED]) return true;
  const wrapped = Object.assign(async c => {
    let next = c;
    const audio = c?.audio;
    if (audio && policy.beforeAudioCapture) {
      const over = await policy.beforeAudioCapture().catch(() => ({}));
      next = {
        ...c,
        audio: withProcessingOverride(audio, over)
      };
    }
    return original.call(md, mapGetUserMediaConstraints(next, policy));
  }, {
    [WRAPPED]: true
  });
  md.getUserMedia = wrapped;
  return true;
}
//# sourceMappingURL=captureConstraints.js.map