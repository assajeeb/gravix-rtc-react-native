"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { noiseSuppressionOptions, nsBenchmarkKey, resolveNs } from 'gravix-rtc';
import { asMap, requireBridge } from "./nativeAudio.js";

/**
 * On-device noise suppression on Android (native gx_ns: RNNoise `standard`,
 * DeepFilterNet3 `studio` on arm64), the levels of the Flutter SDK:
 * `off` | `standard` | `studio` | `auto`. The engine is resolved in JS with
 * the shared resolver of the `gravix-rtc` core (same policy fixture as
 * Flutter / web), then configured natively (Flutter `nsConfigure`).
 *
 * WebRTC's own NS / AGC should be off on the microphone while ours runs: the
 * caller captures the mic with `noiseSuppression: false, autoGainControl:
 * false` (echo cancellation on) when {@link GravixAndroidNsState.engine} is
 * ours, exactly as the web SDK does (`disableWebRtcNs`).
 */

/** Flutter's engine names on the native side. */
function nativeEngineName(e) {
  switch (e) {
    case 'rnnoise':
      return 'rnnoise';
    case 'dfn3':
      return 'dfn3';
    default:
      return 'off';
  }
}
let cachedBenchmark = null;
let benchmarkRunning = null;

/** Static device facts from the native side (model, soc, abi, RAM, ...). */
export async function androidNsDeviceFacts() {
  const m = asMap(await requireBridge('noiseSuppression').call('nsDeviceFacts')) ?? {};
  return {
    platform: 'android',
    ...m
  };
}

/** The `nsConfigure` arguments for [o] resolved to [engine] (Flutter GravixNoiseController). */
export function androidNsConfigureArgs(o, engine, reason) {
  return {
    mode: o.mode,
    engine: nativeEngineName(engine),
    reason,
    agcOrder: o.agcOrder,
    musicBypass: o.musicBypass,
    autoMusic: o.autoMusic ?? true,
    hardwareNs: o.hardwareNs,
    headsetNs: o.headsetNs,
    watchdogFrameUs: Math.round(o.watchdogFrameMs * 1000),
    watchdogConsecutive: o.watchdogConsecutive,
    thermalFallback: o.thermalFallback,
    batterySaverFallback: o.batterySaverFallback,
    studioSource: o.studioSource,
    studioDownload: o.studioDownload,
    studioAttenLimitDb: o.studioAttenLimitDb,
    studioP95BudgetUs: o.studioP95BudgetUs,
    studioP95WindowMs: o.studioP95WindowMs,
    studioLowLatency: o.studioLowLatency
  };
}

/**
 * Resolves and applies the noise suppression level. `auto` without a cached
 * benchmark runs RNNoise first and benchmarks studio in the background; once
 * the benchmark is in, call this again (or pass `rerunAfterBenchmark`).
 */
export async function configureAndroidNoiseSuppression(options, opts = {}) {
  const b = requireBridge('noiseSuppression');
  const o = noiseSuppressionOptions(options);
  const facts = o.mode === 'off' ? {
    platform: 'android'
  } : await androidNsDeviceFacts();
  // the resolver reads the typed facts; the studio keys ride along
  const key = androidNsBenchmarkKey(facts);
  const r = resolveNs({
    mode: o.mode,
    facts,
    policy: o.policy ?? null,
    benchmark: cachedBenchmark,
    benchmarkKey: key,
    studioAvailable: facts.studioAvailable === true,
    benchmarkP95Us: o.benchmarkP95Us
  });
  if (r.needsBenchmark && key && !benchmarkRunning) {
    benchmarkRunning = runBenchmark(o.benchmarkP95Us, key).then(() => {
      benchmarkRunning = null;
      if (opts.rerunAfterBenchmark !== false && cachedBenchmark) {
        configureAndroidNoiseSuppression(options, {
          rerunAfterBenchmark: false
        }).catch(() => {});
      }
    });
  }
  let reply = null;
  try {
    reply = asMap(await b.call('nsConfigure', androidNsConfigureArgs(o, r.engine, r.reason)));
  } catch {
    reply = null;
  }
  let engine = r.engine;
  let reason = r.reason;
  const ours = engine === 'rnnoise' || engine === 'dfn3';
  if (ours && (reply == null || reply.ok !== true)) {
    engine = 'off';
    reason = typeof reply?.reason === 'string' ? reply.reason : 'native_unavailable';
  } else if (ours && typeof reply?.engine === 'string') {
    // the native side may have downgraded (thermal, saver, watchdog)
    if (reply.engine === 'rnnoise' || reply.engine === 'dfn3' || reply.engine === 'off') {
      engine = reply.engine;
    }
    if (typeof reply.reason === 'string') reason = reply.reason;
  }
  return {
    mode: o.mode,
    engine,
    reason,
    installed: reply?.installed === true,
    route: typeof reply?.route === 'string' ? reply.route : undefined,
    rate: typeof reply?.rate === 'number' ? reply.rate : undefined
  };
}

/** SDK version in the benchmark key: a new native build re-benchmarks. */
export const GRAVIX_RN_NS_SDK_VERSION = 'rn-android-0.1.0';

/** Same key shape as Flutter / web (`nsBenchmarkKey`); null without a studio model. */
export function androidNsBenchmarkKey(facts) {
  const sha = facts.studioSha;
  if (typeof sha !== 'string' || !sha) return null;
  return nsBenchmarkKey({
    sdkVersion: GRAVIX_RN_NS_SDK_VERSION,
    modelSha256: sha,
    runtimeVersion: String(facts.studioRuntime ?? ''),
    osBuild: String(facts.osBuild ?? '')
  });
}
async function runBenchmark(budgetUs, key) {
  try {
    const m = asMap(await requireBridge('noiseSuppression').call('nsBenchmark', {
      budgetUs
    }));
    if (m && m.ok === true && typeof m.p95Us === 'number') {
      cachedBenchmark = {
        key,
        p95Us: m.p95Us,
        outputOk: m.outputOk === true
      };
    }
  } catch {
    // no benchmark: auto stays on RNNoise
  }
}

/** The native state map (`nsStats`): engine, rate, route, stats. */
export async function androidNoiseSuppressionStats() {
  return asMap(await requireBridge('noiseSuppression').call('nsStats'));
}

/** Test seam. */
export function __resetAndroidNsForTests() {
  cachedBenchmark = null;
  benchmarkRunning = null;
}
//# sourceMappingURL=noiseSuppression.js.map