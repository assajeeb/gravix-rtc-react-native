// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc.processing

import com.gravitycompile.gravixrtc.GxLog
import org.webrtc.audio.JavaAudioDeviceModule.AudioRecordErrorCallback
import org.webrtc.audio.JavaAudioDeviceModule.AudioRecordStartErrorCode

/**
 * Reports microphone failures (refused start, init failure, runtime error) to JS.
 *
 * Background: on webrtc-sdk 150 a refused start left a latch set and the next
 * start aborted the process (SIGABRT at jvm.cc:81, 2026-11-02). The stock
 * WebRtcAudioRecord of org.jitsi:webrtc 155.0.1 has no such latch (startRecording
 * only asserts that no record thread runs, and a refused start leaves none), so
 * the guard is now only the error callback, set on the builder by
 * GravixAudioHooks (no reflection).
 */
internal object GxRecordStartGuard {
  private const val TAG = "GxRecordStartGuard"

  /**
   * Receives each recorder failure (`kind`, `code`, `message`) for JS. Called
   * with WebRTC's recorder locks held: it must only hand the event off.
   */
  @Volatile
  var eventSink: ((Map<String, Any?>) -> Unit)? = null

  /** The builder's error callback; [previous] (an app's own) is chained. */
  fun callback(previous: AudioRecordErrorCallback? = null): AudioRecordErrorCallback = Callback(previous)

  /**
   * Runs inside WebRTC's recorder start / init / record thread, on the
   * native call's stack: it must not block, and nothing may escape it, because
   * an exception here would reach native code and abort the process. The
   * parameters are nullable so Kotlin's generated null checks cannot throw.
   */
  private class Callback(
    private val previous: AudioRecordErrorCallback?,
  ) : AudioRecordErrorCallback {
    override fun onWebRtcAudioRecordStartError(code: AudioRecordStartErrorCode?, message: String?) {
      GxLog.w(TAG, "microphone start refused ($code): $message; the next start retries")
      report("start", code?.name, message)
      chain { it.onWebRtcAudioRecordStartError(code, message) }
    }

    override fun onWebRtcAudioRecordInitError(message: String?) {
      GxLog.w(TAG, "microphone init failed: $message")
      report("init", null, message)
      chain { it.onWebRtcAudioRecordInitError(message) }
    }

    override fun onWebRtcAudioRecordError(message: String?) {
      GxLog.w(TAG, "microphone error: $message")
      report("runtime", null, message)
      chain { it.onWebRtcAudioRecordError(message) }
    }

    private fun report(kind: String, code: String?, message: String?) {
      try {
        eventSink?.invoke(mapOf("kind" to kind, "code" to code, "message" to message))
      } catch (t: Throwable) {
        GxLog.w(TAG, "microphone failure event not sent: $t")
      }
    }

    private inline fun chain(call: (AudioRecordErrorCallback) -> Unit) {
      val next = previous ?: return
      try {
        call(next)
      } catch (t: Throwable) {
        GxLog.w(TAG, "previous error callback failed: $t")
      }
    }
  }
}
