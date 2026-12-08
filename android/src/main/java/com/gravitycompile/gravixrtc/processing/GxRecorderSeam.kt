// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc.processing

import com.gravitycompile.gravixrtc.GxLog
import android.media.AudioFormat
import android.media.AudioRecord
import android.os.SystemClock
import com.gravitycompile.gravixrtc.music.MusicMixerEngine
import org.webrtc.audio.JavaAudioDeviceModule
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * The capture seam of the Gravix audio features on react-native-webrtc 155's
 * WebRTC build (org.jitsi:webrtc 155.0.1, a stock libwebrtc).
 *
 * That build has no capture buffer callback, no capture post-processing slot and
 * no recorder release flag. Its `WebRtcAudioRecord$AudioRecordThread` reads the
 * private field `WebRtcAudioRecord.audioRecord` on every loop and calls
 * `audioRecord.read(byteBuffer, capacity)` before it hands the buffer to the
 * native side (`nativeDataIsRecorded`). So the seam is the AudioRecord itself:
 * at each recording start (the record-state callback, on the record thread,
 * before its loop) the AudioRecord WebRTC opened is replaced by a
 * [GxAudioRecord] with the same source, rate, channels, format, buffer and
 * preferred device. Its read():
 *
 *  1. reads the microphone (or, while [released], delivers silence: the
 *     hardware recorder is stopped, the OS mic indicator goes off),
 *  2. zeroes the voice under the engine mute (the stock module mute would zero
 *     the music too, after read),
 *  3. hands the frame to [MusicMixerEngine.onBuffer] (room music mixed in; with
 *     bytesRead = 0 it paces the silent path to real time),
 *  4. runs [GravixCaptureProcessing] (noise suppression -> voice effect ->
 *     post-effect music) on the 10 ms frame as int16-scale floats.
 *
 * Behaviour change versus the webrtc-sdk build (documented in
 * docs/ANDROID_NATIVE_HOOKS.md): steps 3-4 now run BEFORE WebRTC's audio
 * processing module (software AEC / NS / AGC) instead of after it.
 *
 * Every failure leaves WebRTC's own recorder in place (the features then report
 * not attached); nothing here may throw into the record thread.
 */
internal object GxRecorderSeam {
  private const val TAG = "GxRecorderSeam"

  @Volatile private var adm: JavaAudioDeviceModule? = null

  /** The recorder the record thread reads now (null: not attached / not recording). */
  @Volatile
  var current: GxAudioRecord? = null
    private set

  /** Attached at least once in this process (diagnostics / capabilities). */
  @Volatile
  var everAttached = false
    private set

  /** Music release (MusicMicRelease): the hardware recorder is stopped, silence is clocked. */
  @Volatile
  var released = false

  /** Mute releases the mic: the hardware recorder is stopped while the mic is muted. */
  @Volatile
  var closedByMute = false

  /**
   * While [closedByMute] holds (no music release, no song): read() waits instead of
   * clocking silence, so WebRTC's audio processing (AEC / AGC / NS) gets no frames for
   * the mute, as when Flutter stops the track (stopAudioCaptureOnMute). 12 s of digital
   * silence through the APM made the first seconds after an unmute louder in the
   * acoustic-loop test (Redmi 2026-12-03). Rollback: false (silence clocked, as 0.3.0).
   */
  @Volatile
  var holdWhileMuteClosed = true

  /** The engine mute (user mute + other-app auto mute), applied to the voice before the mix. */
  @Volatile
  var engineMuted = false
    private set

  /** The last reopen after a release failed (no microphone). */
  @Volatile
  var reopenFailed = false
    private set

  /** The capture source a switch asks for (null: WebRTC's own). Applied by the record thread. */
  @Volatile private var wantSource: Int? = null
  @Volatile private var originalSource: Int? = null

  private var failureLogged = false

  /** Guards the module mute against the record-state callbacks (attach / detach). */
  private val muteLock = Any()

  // reopen retry (record thread only): one try per REOPEN_RETRY_MS, one error log per episode
  private const val REOPEN_RETRY_MS = 500L
  private var lastReopenTryMs = 0L

  // processing buffers (record thread only)
  private var floatBuf: ByteBuffer? = null
  private var procRate = 0
  private var procChannels = 0

  fun install(module: JavaAudioDeviceModule) {
    adm = module
  }

  fun reset() {
    synchronized(muteLock) {
      // a reload drops a voice-only mute with the module that owned it
      if (engineMuted) try { adm?.setMicrophoneMute(false) } catch (_: Throwable) {}
      engineMuted = false
      released = false
      closedByMute = false
      reopenFailed = false
      wantSource = null
      current = null
      adm = null
    }
  }

  /** WebRTC's recorder (package-private class, private field of the module). */
  fun webRtcAudioRecord(): Any? = try {
    val m = adm ?: return null
    JavaAudioDeviceModule::class.java.getDeclaredField("audioInput").apply { isAccessible = true }.get(m)
  } catch (_: Throwable) {
    null
  }

  private fun field(input: Any, name: String) =
    input.javaClass.getDeclaredField(name).apply { isAccessible = true }

  /** The record thread runs (WebRTC started recording and has not stopped). */
  fun threadAlive(): Boolean = try {
    webRtcAudioRecord()?.let { (field(it, "audioThread").get(it) as? Thread)?.isAlive == true } ?: false
  } catch (_: Throwable) {
    false
  }

  /** The hardware recorder is capturing right now. */
  fun recorderOpen(): Boolean {
    val r = current ?: return try {
      val input = webRtcAudioRecord() ?: return false
      (field(input, "audioRecord").get(input) as? AudioRecord)?.recordingState == AudioRecord.RECORDSTATE_RECORDING
    } catch (_: Throwable) {
      false
    }
    return r.recordingState == AudioRecord.RECORDSTATE_RECORDING
  }

  /** Effective release: music release or mute release. */
  private fun wantsClosed() = released || closedByMute

  /**
   * The engine mute. With the seam attached the voice is zeroed in read() (the music
   * stays); without it the module mute is used, as before.
   */
  fun applyEngineMute(muted: Boolean) {
    synchronized(muteLock) {
      engineMuted = muted
      val m = adm ?: return
      try {
        m.setMicrophoneMute(if (current != null) false else muted)
      } catch (t: Throwable) {
        GxLog.w(TAG, "module mute failed: $t")
      }
    }
  }

  /** Capture source switch (singer mode, other-app VOICE_COMMUNICATION); null = WebRTC's own. */
  fun requestSource(source: Int?): Int? {
    wantSource = source
    return originalSource
  }

  fun originalSource(): Int? = originalSource ?: try {
    webRtcAudioRecord()?.let { field(it, "audioSource").getInt(it) }
  } catch (_: Throwable) {
    null
  }

  /** A requested source the record thread has not switched to yet. */
  fun switchPending(): Boolean {
    val r = current ?: return false
    val want = wantSource ?: originalSource ?: return false
    return want != r.source
  }

  fun currentSource(): Int? = current?.source ?: originalSource()

  // ============================== record thread ==============================

  /** Record-state callback "start": WebRTC's AudioRecord is RECORDING, its loop has not run yet. */
  fun onRecordStart() {
    try {
      val input = webRtcAudioRecord() ?: return
      val f = field(input, "audioRecord")
      val orig = f.get(input) as? AudioRecord ?: return
      if (orig is GxAudioRecord) {
        current = orig
        return
      }
      val src = field(input, "audioSource").getInt(input)
      originalSource = src
      reopenFailed = false
      lastReopenTryMs = 0L
      val rec = build(wantSource ?: src, orig) ?: build(src, orig) ?: return
      orig.stop()
      if (!wantsClosed()) {
        rec.startRecording()
        if (rec.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
          GxLog.w(TAG, "replacement recorder refused to start: WebRTC's own recorder stays")
          rec.release()
          orig.startRecording()
          return
        }
      }
      f.set(input, rec)
      // WebRTC's platform AEC / NS object follows the recorder (same enable flags as stock,
      // and adm.setNoiseSuppressorEnabled keeps reaching the live session)
      repointEffects(input, rec.audioSessionId)
      orig.release()
      synchronized(muteLock) {
        current = rec
        everAttached = true
        // the voice mute moves from the module (zeroes after read, music too) into read()
        if (engineMuted) adm?.setMicrophoneMute(false)
      }
      GxLog.i(TAG, "attached: source=${rec.source} rate=${rec.sampleRate} ch=${rec.channelCount} session=${rec.audioSessionId} closed=${wantsClosed()}")
    } catch (t: Throwable) {
      GxLog.w(TAG, "not attached (WebRTC's recorder stays): $t")
    }
  }

  /** Record-state callback "stop": the record thread ended. */
  fun onRecordStop() {
    synchronized(muteLock) {
      current = null
      if (engineMuted) try { adm?.setMicrophoneMute(true) } catch (_: Throwable) {}
    }
    reopenFailed = false
  }

  /**
   * Moves WebRTC's own `WebRtcAudioEffects` (the platform AEC / NS it created with the
   * builder's enable flags) to [session]: stock `enable()` creates both effects and sets each
   * one on or OFF as WebRTC wants, so the swapped recorder gets exactly stock's effect state.
   */
  private fun repointEffects(input: Any, session: Int) {
    try {
      val fx = field(input, "effects").get(input) ?: return
      val c = fx.javaClass
      c.getDeclaredMethod("release").apply { isAccessible = true }.invoke(fx)
      c.getDeclaredMethod("enable", Int::class.javaPrimitiveType).apply { isAccessible = true }.invoke(fx, session)
    } catch (t: Throwable) {
      GxLog.w(TAG, "platform AEC / NS not moved to session $session: $t")
    }
  }

  /** A recorder like [orig] (same rate, channel mask, format, buffer, device) on [source]. */
  private fun build(source: Int, orig: AudioRecord): GxAudioRecord? = try {
    val bytesPerFrame = orig.channelCount * when (orig.audioFormat) {
      AudioFormat.ENCODING_PCM_8BIT -> 1
      AudioFormat.ENCODING_PCM_FLOAT -> 4
      else -> 2
    }
    val bufBytes = (orig.bufferSizeInFrames * bytesPerFrame).coerceAtLeast(
      AudioRecord.getMinBufferSize(orig.sampleRate, orig.channelConfiguration, orig.audioFormat)
    )
    val rec = GxAudioRecord(source, orig.sampleRate, orig.channelConfiguration, orig.audioFormat, bufBytes)
    if (rec.state != AudioRecord.STATE_INITIALIZED) {
      rec.release()
      GxLog.w(TAG, "recorder on source $source not initialised")
      null
    } else {
      try { orig.preferredDevice?.let { rec.setPreferredDevice(it) } } catch (_: Throwable) {}
      rec
    }
  } catch (t: Throwable) {
    GxLog.w(TAG, "recorder on source $source failed: $t")
    null
  }

  /**
   * [holdWhileMuteClosed]: the hardware recorder stops and the record thread waits here
   * until the unmute, a song (its mixer needs the clock), a music release or WebRTC
   * stopping the thread (its keepAlive flag; stopRecording joins the thread).
   */
  private fun holdWhileMuted(r: GxAudioRecord) {
    try {
      if (r.recordingState == AudioRecord.RECORDSTATE_RECORDING) r.stop()
    } catch (t: Throwable) {
      logOnce("recorder stop failed", t)
    }
    val thread = Thread.currentThread()
    val keepAlive = try {
      thread.javaClass.getDeclaredField("keepAlive").apply { isAccessible = true }
    } catch (_: Throwable) {
      return // not WebRTC's record thread: never block it
    }
    while (closedByMute && !released && holdWhileMuteClosed && !MusicMixerEngine.isActive()) {
      val alive = try { keepAlive.getBoolean(thread) } catch (_: Throwable) { false }
      if (!alive) return
      SystemClock.sleep(10)
    }
  }

  /** GxAudioRecord.read: see the class comment for the steps. Never throws. */
  fun read(rec: GxAudioRecord, buf: ByteBuffer, size: Int, mode: Int?): Int {
    var r = rec
    try {
      r = switchIfWanted(rec)
    } catch (t: Throwable) {
      logOnce("source switch failed", t)
    }
    if (holdWhileMuteClosed && closedByMute && !released) holdWhileMuted(r)
    var bytesRead: Int
    if (wantsClosed()) {
      try {
        if (r.recordingState == AudioRecord.RECORDSTATE_RECORDING) r.stop()
      } catch (t: Throwable) {
        logOnce("recorder stop failed", t)
      }
      zero(buf, size)
      bytesRead = 0
    } else {
      var open = try { r.recordingState == AudioRecord.RECORDSTATE_RECORDING } catch (_: Throwable) { false }
      if (!open) {
        val now = SystemClock.elapsedRealtime()
        if (!reopenFailed || now - lastReopenTryMs >= REOPEN_RETRY_MS) {
          lastReopenTryMs = now
          open = try {
            r.startRecording()
            r.recordingState == AudioRecord.RECORDSTATE_RECORDING
          } catch (_: Throwable) {
            false
          }
          if (!open && !reopenFailed) GxLog.e(TAG, "recorder reopen FAILED (no microphone): silence is delivered, retrying every $REOPEN_RETRY_MS ms")
          if (open && reopenFailed) GxLog.i(TAG, "recorder reopened after a failure")
          reopenFailed = !open
        }
      }
      if (!open) {
        zero(buf, size)
        bytesRead = 0
      } else {
        bytesRead = if (mode == null) r.rawRead(buf, size) else r.rawRead(buf, size, mode)
        if (bytesRead < 0) return bytesRead
        if (bytesRead != size) return bytesRead // WebRTC drops short reads
        if (engineMuted) zero(buf, size)
      }
    }
    val channels = r.channelCount
    val rate = r.sampleRate
    // music (and, with bytesRead = 0, the real-time clock of the silent path)
    MusicMixerEngine.onBuffer(buf, r.audioFormat, channels, rate, bytesRead, System.nanoTime())
    try {
      if (r.audioFormat == AudioFormat.ENCODING_PCM_16BIT) process(buf, size, rate, channels)
    } catch (t: Throwable) {
      logOnce("capture processing failed", t)
    }
    return size
  }

  private fun switchIfWanted(rec: GxAudioRecord): GxAudioRecord {
    val want = wantSource ?: originalSource ?: return rec
    if (want == rec.source) return rec
    val input = webRtcAudioRecord() ?: return rec
    val t0 = SystemClock.elapsedRealtime()
    val next = build(want, rec)
    if (next == null) {
      // refused: stay on the current source, and do not retry every frame (unless a newer
      // request came in meanwhile)
      if (wantSource == want) wantSource = rec.source.takeIf { it != originalSource }
      return rec
    }
    rec.stop()
    if (!wantsClosed()) {
      next.startRecording()
      if (next.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
        GxLog.w(TAG, "capture source $want refused to start: back to ${rec.source}")
        next.release()
        rec.startRecording()
        if (wantSource == want) wantSource = rec.source.takeIf { it != originalSource }
        return rec
      }
    }
    field(input, "audioRecord").set(input, next)
    repointEffects(input, next.audioSessionId)
    current = next
    rec.release()
    GxLog.i(TAG, "capture source -> $want in ${SystemClock.elapsedRealtime() - t0} ms (session=${next.audioSessionId})")
    return next
  }

  /** int16 -> int16-scale float (the APM post-processing format) -> chain -> int16. */
  private fun process(buf: ByteBuffer, size: Int, rate: Int, channels: Int) {
    if (!GravixCaptureProcessing.hasProcessors() || channels != 1) return
    val frames = size / 2
    if (rate != procRate || channels != procChannels) {
      procRate = rate
      procChannels = channels
      GravixCaptureProcessing.initialize(rate, channels)
    }
    var fb = floatBuf
    if (fb == null || fb.capacity() != frames * 4) {
      fb = ByteBuffer.allocateDirect(frames * 4).order(ByteOrder.nativeOrder())
      floatBuf = fb
    }
    val pcm = buf.duplicate().order(ByteOrder.LITTLE_ENDIAN)
    for (i in 0 until frames) fb.putFloat(i * 4, pcm.getShort(i * 2).toFloat())
    GravixCaptureProcessing.process(1, frames, fb)
    for (i in 0 until frames) {
      val v = fb.getFloat(i * 4)
      val s = if (v >= 32767f) 32767 else if (v <= -32768f) -32768 else v.toInt()
      pcm.putShort(i * 2, s.toShort())
    }
  }

  private fun zero(buf: ByteBuffer, size: Int) {
    val n = minOf(size, buf.capacity())
    var i = 0
    while (i + 8 <= n) { buf.putLong(i, 0L); i += 8 }
    while (i < n) { buf.put(i, 0); i++ }
  }

  private fun logOnce(what: String, t: Throwable) {
    if (failureLogged) return
    failureLogged = true
    GxLog.e(TAG, "$what; the capture goes on", t)
  }

  fun state(): Map<String, Any?> = mapOf(
    "attached" to (current != null),
    "everAttached" to everAttached,
    "released" to released,
    "closedByMute" to closedByMute,
    "engineMuted" to engineMuted,
    "reopenFailed" to reopenFailed,
    "source" to current?.source,
    "originalSource" to originalSource,
  )
}

/**
 * The AudioRecord WebRTC's record thread reads after [GxRecorderSeam.onRecordStart]
 * swapped it in. A real recorder (same parameters as WebRTC's own); read() goes
 * through the seam.
 */
internal class GxAudioRecord(
  val source: Int,
  sampleRate: Int,
  channelConfig: Int,
  audioFormat: Int,
  bufferBytes: Int,
) : AudioRecord(source, sampleRate, channelConfig, audioFormat, bufferBytes) {
  override fun read(audioBuffer: ByteBuffer, sizeInBytes: Int): Int =
    GxRecorderSeam.read(this, audioBuffer, sizeInBytes, null)

  override fun read(audioBuffer: ByteBuffer, sizeInBytes: Int, readMode: Int): Int =
    GxRecorderSeam.read(this, audioBuffer, sizeInBytes, readMode)

  // AudioRecord.read(ByteBuffer, int) delegates to the overridable 3-argument read: going
  // through it here would re-enter the seam. The 3-argument super call reads the device.
  fun rawRead(b: ByteBuffer, n: Int): Int = super.read(b, n, READ_BLOCKING)

  fun rawRead(b: ByteBuffer, n: Int, mode: Int): Int = super.read(b, n, mode)
}
