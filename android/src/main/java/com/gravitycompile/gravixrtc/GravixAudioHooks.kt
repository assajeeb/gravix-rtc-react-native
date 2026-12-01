// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc

import android.content.Context
import android.util.Log
import android.os.Build
import com.gravitycompile.gravixrtc.music.MusicMicRelease
import com.gravitycompile.gravixrtc.music.MusicMixerEngine
import com.gravitycompile.gravixrtc.processing.GxRecordStartGuard
import com.gravitycompile.gravixrtc.processing.GxRecorderSeam
import com.oney.WebRTCModule.WebRTCModuleOptions
import org.webrtc.audio.JavaAudioDeviceModule

/**
 * The Android audio hooks of the Gravix native features (voice effects, room
 * music, noise suppression, mute that releases the mic), installed into
 * react-native-webrtc by [GravixRtc.setup] BEFORE its WebRTCModule is created
 * (it reads WebRTCModuleOptions once, in its constructor).
 *
 * Gravix builds the audio device module itself here:
 *  - the record-state callback attaches [GxRecorderSeam] at each recording
 *    start: room music, the capture chain (NS -> voice effect -> post-effect
 *    music), the recorder release and the capture source switch all run there
 *    (react-native-webrtc 155's WebRTC build has no buffer callback and no
 *    capture post-processing slot);
 *  - the microphone failure reporter is the recorder's error callback.
 *
 * Audio scenario (latched with the module, like Flutter's WebRTC.initialize):
 *  - [SCENARIO_STANDARD]: the module as GravixRtc.setup configures it;
 *  - [SCENARIO_CHAT_ROOM]: Agora ChatRoom parity (Flutter
 *    GravixAudioScenario.chatRoom): communication profile, platform AEC/NS,
 *    16 kHz capture, 48 kHz playout.
 */
object GravixAudioHooks {
  private const val TAG = "GravixRTC"
  const val SCENARIO_STANDARD = "standard"
  const val SCENARIO_CHAT_ROOM = "chatRoom"

  @Volatile
  var audioScenario: String = SCENARIO_STANDARD
    private set

  @Volatile
  var appContext: Context? = null
    private set

  @Volatile private var installedAdm: JavaAudioDeviceModule? = null

  /** Normalises a scenario name; unknown names are standard. */
  @JvmStatic
  fun scenarioOf(name: String?): String = if (name == SCENARIO_CHAT_ROOM) SCENARIO_CHAT_ROOM else SCENARIO_STANDARD

  /** Builder settings for [scenario] and the mixer hook. Call before createAudioDeviceModule. */
  @JvmStatic
  fun configureBuilder(context: Context, builder: JavaAudioDeviceModule.Builder, scenario: String?): JavaAudioDeviceModule.Builder {
    appContext = context.applicationContext
    MusicMixerEngine.appContext = context.applicationContext
    audioScenario = scenarioOf(scenario)
    builder.setAudioRecordErrorCallback(GxRecordStartGuard.callback())
    // flutter_webrtc builds its module with low-latency playout on O+ (Flutter SDK parity)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setUseLowLatency(true)
    // Recording start: the capture seam replaces WebRTC's AudioRecord (record thread, before its
    // loop). Start / stop also run the release safety net (Flutter: handleStartLocalRecording ->
    // restoreNow(orphanOnly)): an active release is JS's to give back (orphanOnly), and once the
    // record thread ended a release is moot, so the next start opens the mic.
    builder.setAudioRecordStateCallback(object : JavaAudioDeviceModule.AudioRecordStateCallback {
      // both run on the record thread (org.jitsi:webrtc 155.0.1 WebRtcAudioRecord$AudioRecordThread)
      override fun onWebRtcAudioRecordStart() {
        safetyNet("record start", orphanOnly = true)
        GxRecorderSeam.onRecordStart()
      }
      override fun onWebRtcAudioRecordStop() {
        GxRecorderSeam.onRecordStop()
        safetyNet("record stop", orphanOnly = false)
      }
    })
    if (audioScenario == SCENARIO_CHAT_ROOM) {
      builder.setUseHardwareAcousticEchoCanceler(true)
        .setUseHardwareNoiseSuppressor(true)
        .setInputSampleRate(16000)
        .setOutputSampleRate(48000)
    }
    return builder
  }

  private fun safetyNet(why: String, orphanOnly: Boolean) {
    try {
      MusicMicRelease.restoreNow(installedAdm, why, orphanOnly)
    } catch (t: Throwable) {
      Log.w(TAG, "[GravixAudio] recorder safety net failed ($why): $t")
    }
  }

  /** After createAudioDeviceModule: the seam's module, and the platform noise suppressor on. */
  @JvmStatic
  fun onAdmCreated(adm: JavaAudioDeviceModule) {
    installedAdm = adm
    GxRecorderSeam.install(adm)
    try {
      if (JavaAudioDeviceModule.isBuiltInNoiseSuppressorSupported()) adm.setNoiseSuppressorEnabled(true)
    } catch (t: Throwable) {
      Log.w(TAG, "[GravixAudio] platform NS not enabled: $t")
    }
    Log.i(TAG, "[GravixAudio] hooks installed scenario=$audioScenario")
  }

  /**
   * A React Native reload rebuilds the module (GravixRtc.invalidate): no music session or
   * released recorder survives into the new one.
   */
  @JvmStatic
  fun onReload() {
    try {
      MusicMixerEngine.stop()
    } catch (t: Throwable) {
      Log.w(TAG, "[GravixAudio] music stop on reload failed: $t")
    }
    MusicMicRelease.restoreNow(installedAdm, "reload")
    MusicMixerEngine.captureMuted = false
    GxRecorderSeam.reset()
    installedAdm = null
  }

  /** The audio device module the hooks were installed on (null before setup). */
  @JvmStatic
  fun audioDeviceModule(): JavaAudioDeviceModule? = installedAdm

  /** Is our module still the one WebRTC will use (another library may replace it)? Seam state. */
  @JvmStatic
  fun installedState(): Map<String, Any?> {
    val o = WebRTCModuleOptions.getInstance()
    val adm = installedAdm
    return mapOf(
      "setup" to (adm != null),
      "admInstalled" to (adm != null && o.audioDeviceModule === adm),
      // the capture chain lives in our module's recorder seam: installed with the module
      "processingInstalled" to (adm != null && o.audioDeviceModule === adm),
      "processingCreated" to GxRecorderSeam.everAttached,
      "seam" to GxRecorderSeam.state(),
      "audioScenario" to audioScenario,
    )
  }
}
