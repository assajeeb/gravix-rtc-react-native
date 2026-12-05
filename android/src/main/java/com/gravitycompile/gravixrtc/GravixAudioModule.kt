// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap

/**
 * `GravixAudio` TurboModule (Android only): forwards to [GravixNativeAudio]
 * (the Flutter SDK's method names and argument maps) and sends its events as
 * the device event `GravixAudioEvent` = `{ name, payload }`.
 */
class GravixAudioModule(reactContext: ReactApplicationContext) : NativeGravixAudioSpec(reactContext) {

  private val sink: (String, Map<String, Any?>?) -> Unit = { name, payload ->
      val ctx = reactApplicationContext
      if (ctx.hasActiveReactInstance()) {
        val m = Arguments.createMap()
        m.putString("name", name)
        if (payload != null) m.putMap("payload", Arguments.makeNativeMap(normalize(payload))) else m.putNull("payload")
        ctx.emitDeviceEvent(EVENT, m)
      }
    }

  init {
    GravixNativeAudio.eventSink = sink
  }

  override fun getName(): String = NAME

  override fun call(method: String, args: ReadableMap, promise: Promise) {
    if (method == "setAudioProcessingOptions") return setAudioProcessingOptions(args.toHashMap(), promise)
    if (method == "reseedSendBitrate") {
      // publish stall recovery after an ICE restart (src/features/publishStallRecovery.ts)
      val pcId = (args.toHashMap()["pcId"] as? Number)?.toInt() ?: return promise.reject("INVALID_ARGUMENT", "pcId is required")
      val start = (args.toHashMap()["startBps"] as? Number)?.toInt() ?: 0
      return promise.resolve(wrap(GxSendBitrate.reseed(reactApplicationContext, pcId, start)))
    }
    GravixNativeAudio.call(
      method,
      args.toHashMap(),
      { value -> promise.resolve(wrap(value)) },
      { code, message -> promise.reject(code, message) },
    )
  }

  /**
   * WebRTC's own processing (AEC / NS / AGC / HPF) on a live local mic track (Flutter
   * setAudioProcessingOptions). react-native-webrtc 155's WebRTC build (org.jitsi:webrtc
   * 155.0.1) has no runtime per-track processing options: the call validates the track and
   * answers `{result: false, code: "rejectedPlatformUnavailable"}`; WebRTC keeps the
   * processing chosen when the track was captured. Callers treat it as best effort.
   */
  private fun setAudioProcessingOptions(args: Map<String, Any?>, promise: Promise) {
    args["trackId"] as? String ?: return promise.reject("INVALID_ARGUMENT", "trackId is required")
    promise.resolve(
      wrap(
        mapOf(
          "result" to false,
          "code" to "rejectedPlatformUnavailable",
          "message" to "runtime audio processing options are not available in this WebRTC build",
        )
      )
    )
  }

  override fun addListener(eventName: String) = Unit

  override fun removeListeners(count: Double) = Unit

  override fun invalidate() {
    // a reload may construct the new module before the old one is invalidated
    if (GravixNativeAudio.eventSink === sink) GravixNativeAudio.eventSink = null
    super.invalidate()
  }

  companion object {
    const val NAME = "GravixAudio"
    const val EVENT = "GravixAudioEvent"

    /** `{ value }`: a promise result must be a map for the generic spec. */
    internal fun wrap(value: Any?): WritableMap {
      val m = Arguments.createMap()
      when (value) {
        null, Unit -> m.putNull("value")
        is Boolean -> m.putBoolean("value", value)
        is Int -> m.putInt("value", value)
        is Long -> m.putDouble("value", value.toDouble())
        is Number -> m.putDouble("value", value.toDouble())
        is String -> m.putString("value", value)
        is Map<*, *> -> m.putMap("value", Arguments.makeNativeMap(normalize(value)))
        else -> m.putString("value", value.toString())
      }
      return m
    }

    /** makeNativeMap takes String keys and JSON-able values; Longs become doubles. */
    internal fun normalize(map: Map<*, *>): Map<String, Any?> = map.entries.associate { (k, v) ->
      k.toString() to when (v) {
        is Long -> v.toDouble()
        is Float -> v.toDouble()
        is Map<*, *> -> normalize(v)
        is Unit -> null
        else -> v
      }
    }
  }
}
