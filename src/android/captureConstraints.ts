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
const W3C_TO_GOOG: ReadonlyArray<readonly [string, string]> = [
  ['echoCancellation', 'googEchoCancellation'],
  ['autoGainControl', 'googAutoGainControl'],
  ['noiseSuppression', 'googNoiseSuppression'],
];

function boolOf(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (v && typeof v === 'object') {
    const o = v as { exact?: unknown; ideal?: unknown };
    if (typeof o.exact === 'boolean') return o.exact;
    if (typeof o.ideal === 'boolean') return o.ideal;
  }
  return undefined;
}

export interface CaptureConstraintPolicy {
  /**
   * libwebrtc's own AGC on the Android mic (AGC1 FixedDigital: a fixed +9 dB
   * gain with a limiter, from the APM config log). true (default) = follow the
   * caller's `autoGainControl` (the core's default is on; `webrtcProcessingFor`
   * turns it off while Gravix NS + its own AGC run, as Flutter does). false =
   * always off. Measured 2026-12-01 (Redmi, 4+4 interleaved runs): forcing it
   * off without Gravix NS cut speech peaks by 10-15 dB and did not reduce the
   * speakerphone loop, so it is not the default.
   */
  webrtcAgc: boolean;
  /**
   * Called before each audio capture: WebRTC processing keys that override the
   * caller's (the noise suppression join default; see registerGlobals
   * `noiseSuppressionOnJoin`). An app's explicit `false` stays false.
   */
  beforeAudioCapture?: () => Promise<{
    noiseSuppression?: boolean;
    autoGainControl?: boolean;
  }>;
}

const DEFAULT_POLICY: CaptureConstraintPolicy = { webrtcAgc: true };

/** [audio] with [over] applied: an override may turn processing off, never back on. */
export function withProcessingOverride(
  audio: unknown,
  over: { noiseSuppression?: boolean; autoGainControl?: boolean }
): unknown {
  const keys = Object.entries(over).filter(([, v]) => v === false);
  if (!keys.length || !audio) return audio;
  const out: Record<string, unknown> =
    typeof audio === 'object' ? { ...(audio as Record<string, unknown>) } : {};
  for (const [k] of keys) {
    out[k] = false;
    delete out[
      k === 'noiseSuppression' ? 'googNoiseSuppression' : 'googAutoGainControl'
    ];
  }
  return out;
}

/** The audio constraints with the `goog*` twins added (a copy; the input is not changed). */
export function withLibwebrtcAudioKeys(
  audio: Record<string, unknown>,
  policy: CaptureConstraintPolicy = DEFAULT_POLICY
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...audio };
  for (const [w3c, goog] of W3C_TO_GOOG) {
    if (goog in out) continue;
    const b = boolOf(out[w3c]);
    if (b !== undefined) out[goog] = b;
  }
  if (!policy.webrtcAgc && !('googAutoGainControl' in audio))
    out.googAutoGainControl = false;
  return out;
}

/**
 * getUserMedia constraints with the audio part mapped (video untouched;
 * `audio: true` becomes an object only when the policy forces AGC off).
 */
export function mapGetUserMediaConstraints<T>(
  constraints: T,
  policy: CaptureConstraintPolicy = DEFAULT_POLICY
): T {
  if (!constraints || typeof constraints !== 'object') return constraints;
  const c = constraints as { audio?: unknown };
  if (!c.audio) return constraints;
  if (c.audio === true && policy.webrtcAgc) return constraints;
  const audio =
    typeof c.audio === 'object' ? (c.audio as Record<string, unknown>) : {};
  return {
    ...(constraints as object),
    audio: withLibwebrtcAudioKeys(audio, policy),
  } as T;
}

const WRAPPED = '__gravixGoogAudioKeys';

/**
 * Wraps `navigator.mediaDevices.getUserMedia` (installed by react-native-webrtc's
 * registerGlobals) so every capture, also the core's own re-acquire on unmute,
 * gets the mapped constraints. Idempotent. Returns whether it is installed.
 */
export function installAndroidCaptureConstraints(
  policy: CaptureConstraintPolicy = DEFAULT_POLICY
): boolean {
  const nav = (
    globalThis as {
      navigator?: {
        mediaDevices?: {
          getUserMedia?: ((c: unknown) => Promise<unknown>) & {
            [WRAPPED]?: true;
          };
        };
      };
    }
  ).navigator;
  const md = nav?.mediaDevices;
  const original = md?.getUserMedia;
  if (!md || typeof original !== 'function') return false;
  if (original[WRAPPED]) return true;
  const wrapped = Object.assign(
    async (c: unknown) => {
      let next = c;
      const audio = (c as { audio?: unknown } | null)?.audio;
      if (audio && policy.beforeAudioCapture) {
        const over = await policy.beforeAudioCapture().catch(() => ({}));
        next = {
          ...(c as object),
          audio: withProcessingOverride(audio, over),
        };
      }
      return original.call(md, mapGetUserMediaConstraints(next, policy));
    },
    { [WRAPPED]: true as const }
  );
  md.getUserMedia = wrapped;
  return true;
}
