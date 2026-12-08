// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc.music

import com.gravitycompile.gravixrtc.GxLog
import android.os.SystemClock
import com.gravitycompile.gravixrtc.processing.GxRecorderSeam
import org.webrtc.audio.JavaAudioDeviceModule

/**
 * Room music under a mute with the HARDWARE microphone closed (owner decision 2026-11-28,
 * doc/internal/MUSIC_WHILE_MIC_RELEASED.md).
 *
 * On react-native-webrtc 155's WebRTC build the release runs in the capture seam
 * ([GxRecorderSeam]): while [GxRecorderSeam.released] its AudioRecord.read() stops the
 * hardware recorder (the OS mic indicator goes off) and delivers silence, which
 * [MusicMixerEngine] mixes the music into and clocks to real time (bytesRead = 0). On a
 * restore the next read() restarts the recorder; a refused restart is reported
 * ([GxRecorderSeam.reopenFailed]) and silence keeps the record thread alive.
 *
 * The voice mute ([MusicMixerEngine.captureMuted]) is required BEFORE a release and stays on
 * for the whole release.
 */
internal object MusicMicRelease {
  private const val TAG = "GxMicRelease"

  /** The recorder is released by us (the record thread delivers silence + music). */
  val released: Boolean
    get() = GxRecorderSeam.released

  @Volatile private var releasedAtMs = 0L

  /**
   * Releases the hardware recorder. Refused (false, nothing changed) unless the capture seam is
   * attached to the running recorder, a music session runs without holdOnMute, and the voice
   * mute is on.
   */
  @Synchronized
  fun release(adm: JavaAudioDeviceModule?): Boolean {
    if (adm == null) return refuse("no audio device module")
    if (!MusicMixerEngine.captureMuted) return refuse("the module mute is off")
    if (MusicMixerEngine.holdOnMute) return refuse("holdOnMute")
    if (!MusicMixerEngine.isActive()) return refuse("no music session")
    if (GxRecorderSeam.current == null) return refuse("the capture seam is not attached to the recorder")
    GxRecorderSeam.released = true
    releasedAtMs = SystemClock.elapsedRealtime()
    GxLog.i(TAG, "recorder released: the record thread delivers silence + music")
    return true
  }

  /**
   * Gives the recorder back. [waitOpen] (unmute): waits up to [timeoutMs] for the record thread
   * to have the recorder RECORDING again; false when it failed (no microphone; the seam keeps
   * retrying). Otherwise (music ended while muted, core mute, teardown): clears the flag at once
   * and returns true. Stock WebRTC never stops its record thread on a track mute, so there is
   * nothing to wait for; a mute that should keep the mic closed is [GxRecorderSeam.closedByMute]
   * (the room mic policy sets it on the core mute). Runs off the main thread (it sleeps).
   */
  fun restore(adm: JavaAudioDeviceModule?, waitOpen: Boolean, timeoutMs: Long): Boolean {
    val heldMs = if (releasedAtMs > 0) SystemClock.elapsedRealtime() - releasedAtMs else -1
    GxRecorderSeam.released = false
    if (adm == null) return true
    if (!waitOpen) {
      GxLog.i(TAG, "recorder flag restored (released for $heldMs ms, closedByMute=${GxRecorderSeam.closedByMute})")
      return true
    }
    val t0 = SystemClock.elapsedRealtime()
    val deadline = t0 + timeoutMs
    while (SystemClock.elapsedRealtime() < deadline) {
      if (!GxRecorderSeam.threadAlive()) {
        GxLog.i(TAG, "recorder restored: no record thread (the next start opens the mic)")
        return true
      }
      if (GxRecorderSeam.closedByMute) {
        GxLog.i(TAG, "recorder restored to the mute release (the mic stays closed while muted)")
        return true
      }
      if (GxRecorderSeam.recorderOpen()) {
        GxLog.i(TAG, "recorder reopened in ${SystemClock.elapsedRealtime() - t0} ms (released for $heldMs ms)")
        return true
      }
      // a fresh failure only: wait at least one retry period of the seam before giving up
      if (GxRecorderSeam.reopenFailed && SystemClock.elapsedRealtime() - t0 > 600) {
        GxLog.e(TAG, "recorder reopen FAILED (no microphone; the seam keeps retrying)")
        return false
      }
      SystemClock.sleep(5)
    }
    GxLog.e(TAG, "recorder reopen timed out after $timeoutMs ms")
    return false
  }

  /**
   * Safety net (module unmute, reload): the release never outlives its owner. No wait.
   * [orphanOnly] (capture start) keeps an active release: it is JS's to give back, in its order.
   */
  @Suppress("UNUSED_PARAMETER")
  fun restoreNow(adm: JavaAudioDeviceModule?, why: String, orphanOnly: Boolean = false) {
    if (orphanOnly || !released) return
    GxRecorderSeam.released = false
    GxLog.w(TAG, "recorder release cleared by the safety net ($why)")
  }

  fun state(adm: JavaAudioDeviceModule?): Map<String, Any?> = mapOf(
    "released" to released,
    "recorderOpen" to (adm != null && GxRecorderSeam.recorderOpen()),
    // webrtc-sdk's flag name, kept for the JS diagnostics: false while the seam holds the mic closed
    "useAudioRecord" to !(GxRecorderSeam.released || GxRecorderSeam.closedByMute),
    "silentFrames" to MusicMixerEngine.silentFrames,
    "seam" to GxRecorderSeam.state(),
  )

  private fun refuse(why: String): Boolean {
    GxLog.w(TAG, "recorder release refused: $why")
    return false
  }
}
