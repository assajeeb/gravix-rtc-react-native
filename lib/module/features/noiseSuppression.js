"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { noiseSuppressionOptions, nsBenchmarkKey, resolveNs } from 'gravix-rtc';
import { androidAudioFor } from "../android/bindings.js";
import { androidNoiseSuppressionStats, configureAndroidNoiseSuppression } from "../android/noiseSuppression.js";
import { unsupportedAsync } from "../unsupported.js";
import { iosAttach, iosCall, onIosAudioEvent, iosFeature } from "../ios/iosAudio.js";
import { currentAudioScenario } from "./audioScenario.js";
import { GRAVIX_RTC_RN_VERSION } from "../version.js";

/**
 * On-device noise suppression of the published mic (RNNoise "standard",
 * DFN3 "studio"; Flutter `GravixNoiseController`). The mode and option types
 * are gravix-rtc's own, so policy/report logic stays shared. Native-only:
 * until the platform implements it, every call throws `GravixUnsupportedError`.
 * WebRTC's built-in noise suppression keeps working regardless.
 */

/** iOS: the native facts (`nsDeviceFacts`) plus what the resolver reads. */

function engineName(v) {
  return v === 'rnnoise' || v === 'dfn3' ? v : 'off';
}
export class GravixNoiseSuppression {
  static instance = new GravixNoiseSuppression();
  last = null;
  mode = 'off';
  options = noiseSuppressionOptions();
  facts = null;
  /** Studio benchmark of this process (the native side keeps no cache). */
  bench = null;
  benchRunning = false;
  resolvedReason = 'mode_off';
  /** setMode was called (by the app or the join default). */
  configured = false;

  /**
   * Android: the mode a mic capture starts with when the app has not chosen
   * one (Flutter `GravixRoomService.noiseSuppression` default:
   * `GravixNoiseSuppressionOptions()` = auto). The capture then goes out with
   * WebRTC's AGC off while our engine runs ({@link webrtcProcessingFor}), as in
   * Flutter. Before 0.3.1 an RN mic ran WebRTC's AGC1 (+9 dB) without our NS and
   * was louder from the first open (Redmi 2026-12-03). Set by `registerGlobals`
   * (`noiseSuppressionOnJoin`); null = the 0.3.0 behaviour (rollback).
   */
  joinDefaultMode = null;
  constructor() {}

  /**
   * @internal The capture hook: applies {@link joinDefaultMode} once when the app
   * has not configured NS, then answers the WebRTC processing for the engine
   * that runs. Never throws (an NS failure keeps the capture as asked).
   */
  async processingForCapture() {
    try {
      if (!this.configured && this.joinDefaultMode) {
        await this.setMode(this.joinDefaultMode);
      }
      return this.webrtcProcessingFor(this.last?.engine ?? 'off');
    } catch {
      return {};
    }
  }

  /**
   * Android: resolved like Flutter / web (`resolveNs`, background studio
   * benchmark for `auto`), then run natively on WebRTC's capture
   * post-processing slot. Capture the mic with WebRTC's own
   * `noiseSuppression` / `autoGainControl` off while the engine is ours.
   *
   * iOS: resolves the engine with gravix-rtc's `resolveNs` (device facts from
   * native, the studio benchmark run natively when `auto` needs it) and
   * configures the native chain. WebRTC's own software NS / AGC are NOT
   * switched off here: publish the mic with `noiseSuppression: false,
   * autoGainControl: false` while ours runs (see {@link webrtcProcessingFor}).
   */
  async setMode(mode, options) {
    this.configured = true;
    if (androidAudioFor('noiseSuppression')) return this.setModeAndroid(mode, options);
    if (!iosFeature('noiseSuppression')) return unsupportedAsync('noiseSuppression', 'setMode');
    await iosAttach();
    this.mode = mode;
    this.options = noiseSuppressionOptions({
      ...options,
      mode
    });
    if (!this.facts) {
      this.facts = {
        ...(await iosCall('nsDeviceFacts')),
        platform: 'ios'
      };
    }
    return this.apply();
  }
  async getState() {
    if (androidAudioFor('noiseSuppression')) return this.getStateAndroid();
    if (!iosFeature('noiseSuppression')) return unsupportedAsync('noiseSuppression', 'getState');
    const m = await iosCall('nsGetState');
    return this.stateFrom(m);
  }

  /**
   * The WebRTC capture processing to publish the mic with while Gravix NS
   * runs (Flutter `gravixNsProcessing`): software NS off when
   * `disableWebRtcNs`, AGC off unless `agcOrder: webrtcBeforeNs`.
   */
  webrtcProcessingFor(engine) {
    if (engine !== 'rnnoise' && engine !== 'dfn3') return {};
    return {
      ...(this.options.disableWebRtcNs ? {
        noiseSuppression: false
      } : {}),
      ...(this.options.agcOrder === 'webrtcBeforeNs' ? {} : {
        autoGainControl: false
      })
    };
  }
  stateFrom(m) {
    return {
      mode: this.mode,
      engine: engineName(m.active),
      reason: typeof m.reason === 'string' ? m.reason : this.resolvedReason
    };
  }
  benchKey() {
    const f = this.facts;
    if (!f?.studioSha) return null;
    return nsBenchmarkKey({
      sdkVersion: GRAVIX_RTC_RN_VERSION,
      modelSha256: f.studioSha,
      runtimeVersion: 'coreml',
      osBuild: f.osBuild ?? `${f.model ?? ''}/${f.osVersion ?? ''}`
    });
  }
  async apply() {
    const o = this.options;
    const key = this.benchKey();
    const r = resolveNs({
      mode: this.mode,
      facts: this.facts ?? {
        platform: 'ios'
      },
      policy: o.policy ?? null,
      benchmark: this.bench,
      benchmarkKey: key,
      studioAvailable: this.facts?.studioAvailable === true,
      benchmarkP95Us: o.benchmarkP95Us
    });
    this.resolvedReason = r.reason;
    // chatRoom runs without our AGC (Agora ChatRoom parity), as in Flutter
    const agcOff = currentAudioScenario() === 'chatRoom' && o.agcOrder === 'ownAfterNs';
    const engine = r.engine === 'rnnoise' || r.engine === 'dfn3' ? r.engine : 'off';
    const m = await iosCall('nsConfigure', {
      engine,
      agcOrder: o.agcOrder,
      ...(agcOff ? {
        agc: false
      } : {}),
      musicBypass: o.musicBypass,
      watchdogUs: Math.round(o.watchdogFrameMs * 1000),
      watchdogConsecutive: Math.round(o.watchdogConsecutive),
      thermalFallback: o.thermalFallback,
      batterySaverFallback: o.batterySaverFallback,
      benchmarkP95Us: Math.round(o.benchmarkP95Us),
      ...(this.bench && this.bench.key === key ? {
        benchmarkCachedP95Us: Math.round(this.bench.p95Us)
      } : {}),
      studioModel: 'std',
      studioDownload: o.studioDownload,
      studioAttenLimitDb: o.studioAttenLimitDb,
      studioP95BudgetUs: Math.round(o.studioP95BudgetUs),
      studioP95WindowMs: Math.round(o.studioP95WindowMs)
    });
    if (r.needsBenchmark && key) this.runBenchmark(key).catch(() => {});
    return this.stateFrom(m);
  }

  /** auto: the studio benchmark off the audio path, then re-resolve. */
  async runBenchmark(key) {
    if (this.benchRunning) return;
    this.benchRunning = true;
    try {
      const b = await iosCall('nsBenchmark');
      if (b.ok === true && typeof b.p95Us === 'number') {
        this.bench = {
          key,
          p95Us: b.p95Us,
          outputOk: b.outputOk !== false
        };
        if (this.mode === 'auto' || this.mode === 'studio') await this.apply();
      }
    } catch {
      // RNNoise stays; the next setMode retries
    } finally {
      this.benchRunning = false;
    }
  }

  /**
   * iOS native events (`engineChanged`, `benchmark`, `routeReset`,
   * `musicBypass`, `musicDetected`, `singerMode`, `download`), the Flutter
   * `onNsEvent` maps. Returns the unsubscribe function.
   */
  onNativeEvent(fn) {
    if (!iosFeature('noiseSuppression')) return () => {};
    return onIosAudioEvent('onNsEvent', fn);
  }
  async setModeAndroid(mode, options) {
    const r = await configureAndroidNoiseSuppression({
      ...options,
      mode
    });
    this.options = noiseSuppressionOptions({
      ...options,
      mode
    });
    const state = {
      mode,
      // 'browser' (WebRTC's own) is 'webrtc' here
      engine: r.engine === 'browser' ? 'webrtc' : r.engine,
      reason: r.reason
    };
    this.last = state;
    return state;
  }
  async getStateAndroid() {
    const s = await androidNoiseSuppressionStats();
    const mode = this.last?.mode ?? 'off';
    if (!s) return this.last ?? {
      mode,
      engine: 'off'
    };
    const eng = s.eng === 'rnnoise' || s.eng === 'dfn3' ? s.eng : 'off';
    return {
      mode,
      engine: eng,
      reason: typeof s.reason === 'string' ? s.reason : undefined
    };
  }
}
//# sourceMappingURL=noiseSuppression.js.map