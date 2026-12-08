// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc.processing

import com.gravitycompile.gravixrtc.GxLog
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AudioEffect
import android.media.audiofx.NoiseSuppressor
import android.os.Handler
import android.os.Looper
import org.webrtc.audio.JavaAudioDeviceModule
import java.util.concurrent.ExecutorService
import java.util.concurrent.RejectedExecutionException

/**
 * Applies the other-app capture action Dart decides (owner report 2026-10-10:
 * YouTube / a game on the phone is heard by the room). Every action is undone
 * by [OtherAppAudioPolicy.Action.NONE], which puts the capture back exactly as
 * WebRTC built it.
 *
 * - PLATFORM_EFFECTS: android.media.audiofx AcousticEchoCanceler +
 *   NoiseSuppressor attached to WebRTC's running AudioRecord session. With the
 *   media profile (bypassVoiceProcessing) WebRTC never enables them itself:
 *   its builder says "no hardware AEC/NS", and `isAcousticEchoCancelerSupported`
 *   is a final field set from that. Whether the platform AEC hears other
 *   apps' output (its reference) is per phone: measured, not assumed.
 * - VOICE_COMMUNICATION: the recorder re-opened with the VOICE_COMMUNICATION
 *   source (+ the effects above), the source a call app records from. The
 *   capture seam ([GxRecorderSeam]) owns the AudioRecord WebRTC reads, so the
 *   switch is a new AudioRecord on the new source, swapped in by the record
 *   thread between two reads. A refused open stays on the current source.
 * - MUTE: the engine's microphone mute, combined with the user's own mute
 *   ([OtherAppAudioPolicy.engineMute]) so neither undoes the other.
 * - singer mode ([setSingerSource], 2026-11-20): the recorder re-opened with
 *   the source singer mode asks for (MIC by default, see [GxSingerSource]),
 *   the same seam switch. It wins over the VOICE_COMMUNICATION and
 *   PLATFORM_EFFECTS actions (both would put the voice processing back that
 *   singer mode takes out); MUTE still applies. Off: back to the source the
 *   other-app action wants (the original one for NONE).
 *
 * All recorder work runs on [executor] (the plugin's audio device module
 * thread), never on the main thread.
 */
internal class GxCaptureSwitcher(
  private val adm: () -> JavaAudioDeviceModule?,
  private val executor: () -> ExecutorService?,
) {
  @Volatile
  var userMuted = false
    private set

  @Volatile
  private var autoMuted = false

  @Volatile
  private var action = OtherAppAudioPolicy.Action.NONE

  /** The capture source singer mode wants (null: singer mode off / "keep"). */
  @Volatile
  private var singerSource: Int? = null
  private var effectsSession = 0
  private val main = Handler(Looper.getMainLooper())
  private var aec: AcousticEchoCanceler? = null
  private var ns: NoiseSuppressor? = null

  private val muteLock = Any()

  /** The user's engine mute (setMicrophoneMute); returns the applied mute. */
  fun setUserMute(muted: Boolean): Boolean = synchronized(muteLock) {
    userMuted = muted
    val effective = OtherAppAudioPolicy.engineMute(userMuted, autoMuted)
    GxRecorderSeam.applyEngineMute(effective)
    effective
  }

  // main thread (user) and the module thread (automatic) both write the one
  // engine flag: under one lock, so the last write always reflects both
  private fun setAutoMute(muted: Boolean) = synchronized(muteLock) {
    if (autoMuted == muted) return@synchronized
    autoMuted = muted
    GxRecorderSeam.applyEngineMute(OtherAppAudioPolicy.engineMute(userMuted, autoMuted))
  }

  fun apply(next: OtherAppAudioPolicy.Action) {
    run { applyOnWorker(next, attempt = 0) }
  }

  /** Singer mode's capture source (null = singer mode off or "keep"). */
  fun setSingerSource(source: Int?) {
    // set here, applied on the module thread (idempotent: a later call, or
    // the next other-app action, re-applies it if the executor was not up)
    singerSource = source
    GxLog.i(TAG, "singer capture source -> ${source ?: "off"}")
    run { applyOnWorker(action, attempt = 0) }
  }

  /** Plugin detach: back to the original capture. */
  fun reset() {
    singerSource = null
    run { applyOnWorker(OtherAppAudioPolicy.Action.NONE, attempt = 0) }
  }

  private fun run(block: () -> Unit) {
    val ex = executor() ?: return
    try {
      ex.execute {
        try {
          block()
        } catch (t: Throwable) {
          GxLog.w(TAG, "capture action failed", t)
        }
      }
    } catch (_: RejectedExecutionException) {
      // plugin detaching
    }
  }

  private fun applyOnWorker(next: OtherAppAudioPolicy.Action, attempt: Int) {
    val prev = action
    action = next
    GxLog.i(TAG, "capture action $prev -> $next")
    val singer = singerSource
    val wantSource = singer == null && next == OtherAppAudioPolicy.Action.VOICE_COMMUNICATION
    val wantEffects = singer == null && (next == OtherAppAudioPolicy.Action.PLATFORM_EFFECTS || wantSource)
    val wantMute = next == OtherAppAudioPolicy.Action.MUTE

    setAutoMute(wantMute)
    if (!wantEffects) releaseEffects()
    val input = GxRecorderSeam.webRtcAudioRecord()
    val target = singer ?: if (wantSource) MediaRecorder.AudioSource.VOICE_COMMUNICATION else null
    if (target != GxRecorderSeam.currentSource() || target == null) {
      // null = WebRTC's own source; the record thread swaps the recorder between two reads
      if (wantEffects) releaseEffects()
      GxRecorderSeam.requestSource(target)
      GxLog.i(TAG, "capture source -> ${target ?: "original (${GxRecorderSeam.originalSource()})"}")
    }
    if (wantEffects && !attachEffects(input) && attempt < 5) {
      // the recorder is not open yet (an unmute just started it): try again
      // later without holding the audio device module thread
      main.postDelayed({ run { if (action == next) applyOnWorker(next, attempt + 1) } }, 300)
    }
  }

  // ── platform effects ───────────────────────────────────────────────────

  private fun recorder(input: Any): AudioRecord? = try {
    input.javaClass.getDeclaredField("audioRecord").apply { isAccessible = true }.get(input) as? AudioRecord
  } catch (_: Throwable) {
    null
  }

  /** True when attached (or already attached) to the running recorder. */
  private fun attachEffects(input: Any?): Boolean {
    // a source switch the record thread has not made yet: attach after it (retried)
    if (GxRecorderSeam.switchPending()) return false
    val session = input?.let { recorder(it)?.audioSessionId } ?: 0
    if (session <= 0) return false
    if (session == effectsSession && (aec != null || ns != null)) return true
    releaseEffects()
    effectsSession = session
    aec = if (AcousticEchoCanceler.isAvailable()) create { AcousticEchoCanceler.create(session) } else null
    ns = if (NoiseSuppressor.isAvailable()) create { NoiseSuppressor.create(session) } else null
    GxLog.i(TAG, "platform effects on session $session: aec=${describe(aec)} ns=${describe(ns)}")
    return true
  }

  private fun <T : AudioEffect> create(make: () -> T?): T? = try {
    make()?.also { it.enabled = true }
  } catch (t: Throwable) {
    GxLog.w(TAG, "platform effect unavailable: $t")
    null
  }

  private fun describe(e: AudioEffect?): String =
    if (e == null) "none" else try {
      "${e.descriptor.name}/${e.descriptor.implementor} enabled=${e.enabled}"
    } catch (_: Throwable) {
      "attached"
    }

  private fun releaseEffects() {
    if (aec == null && ns == null) return
    try { aec?.release() } catch (_: Throwable) {}
    try { ns?.release() } catch (_: Throwable) {}
    aec = null
    ns = null
    GxLog.i(TAG, "platform effects released (session $effectsSession)")
    effectsSession = 0
  }

  companion object {
    private const val TAG = "GxOtherAppAudio"
  }
}
