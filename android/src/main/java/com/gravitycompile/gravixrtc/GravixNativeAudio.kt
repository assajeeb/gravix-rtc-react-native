// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc

import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.gravitycompile.gravixrtc.music.MusicMicRelease
import com.gravitycompile.gravixrtc.music.MusicMixerEngine
import com.gravitycompile.gravixrtc.processing.GxCaptureSwitcher
import com.gravitycompile.gravixrtc.processing.GxNoiseProcessor
import com.gravitycompile.gravixrtc.processing.GxRecordStartGuard
import com.gravitycompile.gravixrtc.processing.GxRecorderSeam
import com.gravitycompile.gravixrtc.processing.GxSingerLevel
import com.gravitycompile.gravixrtc.processing.GxSingerSource
import com.gravitycompile.gravixrtc.processing.GxNsNative
import com.gravitycompile.gravixrtc.processing.GxVoiceFx
import com.gravitycompile.gravixrtc.processing.OtherAppAudioPolicy
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * One dispatcher for the Android-native audio features, platform-bridge
 * agnostic: React Native calls [call] with the method name and a map (the
 * Flutter SDK's MethodChannel method names and argument keys, so the native
 * code and the JS side port 1:1), and gets a map / bool / null back.
 *
 * Methods (same names as Flutter's `gravix_client` / `.../music` channels):
 *  - capabilities
 *  - fxConfigure {effect}, fxStats, fxBenchmark {effect, rate, seconds}
 *  - nsConfigure {mode, engine, reason, agcOrder, musicBypass, autoMusic, ...},
 *    nsStats, nsGetState, nsDeviceFacts, nsBenchmark {budgetUs},
 *    nsSetSingerMode {on, source, level*}
 *  - setMicrophoneMute {mute}, setRecorderReleased {released, waitOpen, timeoutMs},
 *    recorderNativeState, recorderReleaseState, setOtherAppCaptureAction {action}
 *  - music.install, music.configure {holdOnMute, pauseOnInterruption},
 *    music.start {source, contentUri, loop, monitor, musicVolume, micVolume, ducking, duckLevel, holdOnMute, pauseOnInterruption},
 *    music.pause, music.resume, music.stop, music.seek {positionMs},
 *    music.setMusicVolume {volume}, music.setMicVolume {volume},
 *    music.setDucking {on, level}, music.setLoop {on}, music.isActive, music.getState
 *
 * Events ([eventSink]): onVoiceEffects, onNoiseSuppression, onMicrophoneFailure,
 * music.onCompleted, music.onError {code, message}, music.onInterruption {active, reason, resumed}.
 *
 * Errors: [Failure] with the Flutter error codes (NOT_INSTALLED, CAPTURE_NOT_READY,
 * OPEN_FAILED, MIXER_ERROR, UNKNOWN_METHOD, ...).
 */
object GravixNativeAudio {
  private const val TAG = "GravixRTC"

  class Failure(val code: String, message: String) : Exception(message)

  /** (event name, payload) to JS. Called on any thread. */
  @Volatile var eventSink: ((String, Map<String, Any?>?) -> Unit)? = null

  private val main = Handler(Looper.getMainLooper())
  private val admExecutor = Executors.newSingleThreadExecutor { r -> Thread(r, "GravixAdm").apply { isDaemon = true } }
  private val micReleaseExecutor = Executors.newSingleThreadExecutor { r -> Thread(r, "GxMicRelease").apply { isDaemon = true } }
  private val musicWorker = Executors.newSingleThreadExecutor { r -> Thread(r, "GxMusicControl").apply { isDaemon = true } }

  private val captureSwitcher = GxCaptureSwitcher({ GravixAudioHooks.audioDeviceModule() }, { admExecutor })

  init {
    GxVoiceFx.eventSink = { m -> emit("onVoiceEffects", m) }
    GxNoiseProcessor.eventSink = { m -> emit("onNoiseSuppression", m) }
    GxRecordStartGuard.eventSink = { m -> emit("onMicrophoneFailure", m) }
    MusicMixerEngine.listener = object : MusicMixerEngine.Listener {
      override fun onCompleted() = emit("music.onCompleted", null)
      override fun onError(code: String, message: String) = emit("music.onError", mapOf("code" to code, "message" to message))
      override fun onInterruption(active: Boolean, reason: String, resumed: Boolean) =
        emit("music.onInterruption", mapOf("active" to active, "reason" to reason, "resumed" to resumed))
    }
  }

  private fun emit(name: String, payload: Map<String, Any?>?) {
    try {
      eventSink?.invoke(name, payload)
    } catch (t: Throwable) {
      Log.w(TAG, "event $name not delivered: $t")
    }
  }

  /**
   * Which native audio features run in this process: all of them once GravixRtc.setup
   * built our audio device module (names = the JS `NATIVE_FEATURES` flags).
   */
  fun featureFlags(): Map<String, Boolean> {
    val ready = GravixAudioHooks.audioDeviceModule() != null
    // the capture chain runs in our recorder seam (GxRecorderSeam), which our module's
    // record-state callback attaches at each recording start; the engines need their library
    // the capture chain runs in the seam: needs the Gravix ADM (attaches at the next recording
    // start; GxRecorderSeam.everAttached / installedState report whether it did)
    val processing = ready && GravixAudioHooks.installedState()["processingInstalled"] == true
    return mapOf(
      "voiceEffects" to (processing && GxVoiceFx.libraryLoaded),
      "noiseSuppression" to (processing && GxNsNative.libraryLoaded),
      "roomMusic" to ready,
      "singerMode" to (processing && GxNsNative.libraryLoaded),
      "muteReleasesMic" to ready,
      "audioScenario" to ready,
    )
  }

  /** Diagnostics: hook state + feature flags. */
  fun capabilities(): Map<String, Any?> = GravixAudioHooks.installedState() + featureFlags()

  /**
   * Runs [method]. [done] gets the result (any thread), [fail] a code + message.
   * Long work (benchmarks, music control, recorder release) runs off the caller's thread.
   */
  @Suppress("UNCHECKED_CAST")
  fun call(method: String, args: Map<String, Any?>, done: (Any?) -> Unit, fail: (String, String) -> Unit) {
    try {
      if (method.startsWith("music.")) {
        musicWorker.execute {
          try {
            done(music(method.removePrefix("music."), args))
          } catch (e: MusicMixerEngine.StartException) {
            fail(e.code, e.message ?: e.code)
          } catch (e: Failure) {
            fail(e.code, e.message ?: e.code)
          } catch (e: Throwable) {
            Log.e(TAG, "$method failed", e)
            fail("MIXER_ERROR", e.message ?: e.javaClass.simpleName)
          }
        }
        return
      }
      when (method) {
        "capabilities" -> done(capabilities())
        "fxConfigure" -> done(GxVoiceFx.configure(args))
        "fxStats" -> done(GxVoiceFx.stats())
        "fxBenchmark" -> GxVoiceFx.benchmark(args) { m -> done(m) }
        "nsDeviceFacts" -> done(GxNoiseProcessor.deviceFacts(GravixAudioHooks.appContext))
        "nsConfigure" -> done(GxNoiseProcessor.configure(GravixAudioHooks.appContext, args))
        "nsBenchmark" -> GxNoiseProcessor.benchmark(GravixAudioHooks.appContext, (args["budgetUs"] as? Number)?.toInt() ?: 3000) { m -> done(m) }
        "nsStats", "nsGetState" -> done(GxNoiseProcessor.stats())
        "nsSetSingerMode" -> done(setSingerMode(args))
        "setMicrophoneMute" -> done(setMicrophoneMute(args["mute"] as? Boolean ?: false))
        "setRecorderReleased" -> setRecorderReleased(args, done)
        "recorderNativeState" -> done(recorderNativeState())
        "setCaptureClosed" -> done(setCaptureClosed(args["closed"] as? Boolean ?: false))
        "setMuteCloseHold" -> {
          GxRecorderSeam.holdWhileMuteClosed = args["on"] as? Boolean ?: true
          done(GxRecorderSeam.holdWhileMuteClosed)
        }
        "recorderReleaseState" -> done(MusicMicRelease.state(GravixAudioHooks.audioDeviceModule()))
        "setOtherAppCaptureAction" -> {
          captureSwitcher.apply(OtherAppAudioPolicy.Action.parse(args["action"] as? String))
          done(null)
        }
        else -> fail("UNKNOWN_METHOD", "unknown method $method")
      }
    } catch (e: Failure) {
      fail(e.code, e.message ?: e.code)
    } catch (e: RejectedExecutionException) {
      fail("UNAVAILABLE", "worker unavailable")
    } catch (e: Throwable) {
      Log.e(TAG, "$method failed", e)
      fail("NATIVE_ERROR", "${e.javaClass.simpleName}: ${e.message}")
    }
  }

  // ---- singer mode (Flutter nsSetSingerMode) ----

  private fun setSingerMode(args: Map<String, Any?>): Map<String, Any?> {
    val on = args["on"] as? Boolean ?: false
    val unprocessed = Build.VERSION.SDK_INT >= 24 && try {
      (GravixAudioHooks.appContext?.getSystemService(android.content.Context.AUDIO_SERVICE) as? AudioManager)
        ?.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true"
    } catch (_: Throwable) {
      false
    }
    val source = if (on) GxSingerSource.resolve(args["source"] as? String, Build.VERSION.SDK_INT, unprocessed) else null
    GxNoiseProcessor.setSingerMode(on, source, GxSingerLevel.of(args))
    captureSwitcher.setSingerSource(source)
    return mapOf("ok" to true, "sourceRequested" to source, "unprocessedSupported" to unprocessed)
  }

  // ---- mute (Flutter handleSetMicrophoneMute / handleSetRecorderReleased) ----

  /**
   * The module mute: PCM zeroed in the recorder, recorder left running. False when
   * setup never ran (no module): the JS side then mutes the plain way.
   */
  fun setMicrophoneMute(mute: Boolean): Boolean {
    val adm = GravixAudioHooks.audioDeviceModule() ?: return false
    // flag first on mute, last on unmute: no window where a held mixer runs
    if (mute) MusicMixerEngine.captureMuted = true
    // safety net (0.12.2): a released recorder never outlives the module mute
    if (!mute) MusicMicRelease.restoreNow(adm, "module unmute")
    captureSwitcher.setUserMute(mute)
    if (!mute) MusicMixerEngine.captureMuted = false
    return true
  }

  private fun setRecorderReleased(args: Map<String, Any?>, done: (Any?) -> Unit) {
    val adm = GravixAudioHooks.audioDeviceModule()
    val released = args["released"] as? Boolean ?: false
    val waitOpen = args["waitOpen"] as? Boolean ?: false
    val timeoutMs = (args["timeoutMs"] as? Number)?.toLong() ?: 1500L
    micReleaseExecutor.execute {
      val ok = try {
        if (released) MusicMicRelease.release(adm) else MusicMicRelease.restore(adm, waitOpen, timeoutMs)
      } catch (t: Throwable) {
        Log.w(TAG, "setRecorderReleased($released) failed", t)
        false
      }
      done(ok)
    }
  }

  /**
   * Mute releases the mic (stock WebRTC keeps recording under a track mute): while
   * [closed] the seam stops the hardware recorder and clocks silence, so the OS mic
   * indicator goes off; false reopens it. False when the seam is not attached
   * (no setup or no recording yet): the flag still applies at the next start.
   */
  fun setCaptureClosed(closed: Boolean): Map<String, Any?> {
    GxRecorderSeam.closedByMute = closed
    return mapOf("ok" to (GxRecorderSeam.current != null), "closed" to closed)
  }

  /**
   * WebRTC's recorder state, read through the capture seam (org.jitsi:webrtc 155.0.1).
   * `nativeStart` / `clientStart` = the record thread runs (stock WebRTC has no separate
   * start flags); `recording` = the hardware recorder captures. Null without setup.
   */
  fun recorderNativeState(): Map<String, Boolean>? {
    if (GravixAudioHooks.audioDeviceModule() == null) return null
    val thread = GxRecorderSeam.threadAlive()
    return mapOf(
      "nativeStart" to thread,
      "clientStart" to thread,
      "thread" to thread,
      "recording" to GxRecorderSeam.recorderOpen(),
    )
  }

  // ---- room music (Flutter MusicMixerPlugin), on the music worker ----

  private fun num(args: Map<String, Any?>, key: String): Float? = (args[key] as? Number)?.toFloat()

  private fun applyConfig(args: Map<String, Any?>) {
    (args["holdOnMute"] as? Boolean)?.let { MusicMixerEngine.holdOnMute = it }
    (args["pauseOnInterruption"] as? Boolean)?.let { MusicMixerEngine.pauseOnInterruption = it }
  }

  private fun music(method: String, args: Map<String, Any?>): Any? {
    val e = MusicMixerEngine
    return when (method) {
      // the mixer is the recorder's callback from GravixRtc.setup on: "installed" = setup ran
      "install" -> GravixAudioHooks.audioDeviceModule() != null
      "configure" -> { applyConfig(args); null }
      "start" -> {
        val source = args["source"] as? String ?: args["path"] as? String
        if (source.isNullOrEmpty()) throw Failure("OPEN_FAILED", "no source")
        if (GravixAudioHooks.audioDeviceModule() == null) {
          throw Failure("NOT_INSTALLED", "GravixRtc.setup was not called in Application.onCreate")
        }
        applyConfig(args)
        e.kernel.musicGain = num(args, "musicVolume") ?: num(args, "gain") ?: 1f
        e.kernel.micGain = num(args, "micVolume") ?: 1f
        (args["ducking"] as? Boolean)?.let { e.kernel.ducking = it }
        num(args, "duckLevel")?.let { e.kernel.duckLevel = it }
        val dur = e.start(
          source,
          args["contentUri"] as? Boolean ?: source.startsWith("content://"),
          args["loop"] as? Boolean ?: false,
          args["monitor"] as? Boolean ?: true,
        )
        mapOf("durationMs" to dur)
      }
      "pause" -> { e.pause(); null }
      "resume" -> { e.resume(); null }
      "stop" -> { e.stop(); null }
      "seek", "seekTo" -> { e.seekTo((args["positionMs"] as? Number)?.toLong() ?: 0L); null }
      "setMusicVolume", "setVolume" -> { e.kernel.musicGain = num(args, "volume") ?: num(args, "gain") ?: 1f; null }
      "setMicVolume" -> { e.kernel.micGain = num(args, "volume") ?: 1f; null }
      "setDucking" -> {
        e.kernel.ducking = args["on"] as? Boolean ?: false
        num(args, "level")?.let { e.kernel.duckLevel = it }
        null
      }
      "setLoop" -> { e.setLoop(args["on"] as? Boolean ?: false); null }
      "isActive" -> e.isActive()
      "getState" -> mapOf(
        "active" to e.isActive(),
        "paused" to e.isPaused(),
        "interrupted" to e.interruptedReason(),
        "positionMs" to e.positionMs(),
        "positionAgeUs" to e.positionAgeUs(),
        "outputDelayMs" to e.outputDelayMs(),
        "durationMs" to e.durationMs(),
        "captureReady" to e.captureSeen,
        "captureLive" to e.captureLive(),
        "captureSampleRate" to e.captureSampleRate,
        "captureChannels" to e.captureChannels,
        "installed" to (GravixAudioHooks.audioDeviceModule() != null),
        "mixRoute" to e.router.route.name.lowercase(),
        "mixSwitches" to e.router.switches,
        "mixDropped" to e.router.droppedTokens,
        "mixCaptureGaps" to e.router.captureGaps,
        "mixDelaySamples" to e.router.delaySamples,
        "mixRetimes" to e.router.retimes,
        "micReleased" to MusicMicRelease.released,
        "silentFrames" to e.silentFrames,
      )
      else -> throw Failure("UNKNOWN_METHOD", "unknown method music.$method")
    }
  }
}
