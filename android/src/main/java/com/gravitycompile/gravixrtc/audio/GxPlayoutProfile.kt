// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc.audio

/**
 * Recordable room audio (0.6.3, opt-in): which playout profile a room runs on.
 *
 * Android screen recorders capture "internal audio" through AudioPlaybackCapture, which
 * never captures USAGE_VOICE_COMMUNICATION playback. A listener (no mic published) can play
 * remote audio as USAGE_MEDIA instead, so a screen recording includes the room; a user on
 * the mic needs the voice-communication profile (MODE_IN_COMMUNICATION), since the platform
 * echo canceller works on the call path only.
 *
 * Pure decision; framework constants are literals so the JVM unit tests need no Android stubs
 * (same reason as AudioRoutePolicy). Selected from JS through
 * `configureAudio({ android: { playoutProfile } })` (src/audio/recordableAudio.ts).
 */
internal data class GxPlayoutProfile(
  val name: String,
  /** AudioAttributes.USAGE_* of WebRTC's playout AudioTrack and of the audio focus request. */
  val usage: Int,
  /** AudioAttributes.CONTENT_TYPE_*. */
  val contentType: Int,
  /** AudioManager.MODE_* while the session is active. */
  val audioMode: Int,
  /** AudioManager.STREAM_* for the pre-O focus request. */
  val streamType: Int,
  /** AudioAttributes.ALLOW_CAPTURE_BY_*, or null to keep the attribute (API < 29 has none). */
  val capturePolicy: Int?,
  /**
   * Order of the live switch: true = swap the playout AudioTrack first, then the audio mode
   * (leaving the call path); false = audio mode first (entering it, so the echo canceller
   * sees the call path before the new track plays).
   */
  val playoutFirst: Boolean,
) {
  companion object {
    const val MEDIA = "media"
    const val COMMUNICATION = "communication"

    // AudioAttributes / AudioManager constants (literals, see the class note)
    const val USAGE_MEDIA = 1
    const val USAGE_VOICE_COMMUNICATION = 2
    const val CONTENT_TYPE_SPEECH = 1
    const val MODE_NORMAL = 0
    const val MODE_IN_COMMUNICATION = 3
    const val STREAM_VOICE_CALL = 0
    const val STREAM_MUSIC = 3
    const val ALLOW_CAPTURE_BY_ALL = 1

    /** AudioAttributes.Builder.setAllowedCapturePolicy exists from API 29 (Q). */
    const val CAPTURE_POLICY_MIN_SDK = 29

    /**
     * Why the media profile must not be taken now, or null when it may: without the audio
     * device module the playout cannot move to media (a voice-usage track in MODE_NORMAL plays
     * on the earpiece); while room music runs, its monitor track chose its usage from the
     * current audio mode (MusicMixerEngine.monitorUsesMedia) and would land on another output.
     */
    fun mediaBlockedBy(hasAdm: Boolean, musicActive: Boolean): String? = when {
      !hasAdm -> "no audio device module"
      musicActive -> "room music active"
      else -> null
    }

    /**
     * Whether the playout really runs on (or will start on) the requested attributes after
     * WebRtcAudioTrackHelper.switchPlayoutAttributes answered [result]. Only then may the audio
     * mode follow; "raced" / "failed: ..." leave the old track playing.
     */
    fun playoutFollowed(result: String): Boolean = result == "swapped" || result == "idle"

    /** AudioManager.getMode() as a name, for the answer to JS / logs. */
    fun modeName(mode: Int): String = when (mode) {
      MODE_NORMAL -> "normal"
      1 -> "ringtone"
      2 -> "inCall"
      MODE_IN_COMMUNICATION -> "inCommunication"
      4 -> "callScreening"
      else -> "mode$mode"
    }

    /**
     * What to do with the audio mode itself when no AudioSwitch session is started (the app
     * never called AudioSession.startAudioSession): a mic user still needs
     * MODE_IN_COMMUNICATION (platform AEC / NS), so the SDK sets it and owns it; leaving the
     * mic (media) or the rooms (force = false) gives the mode back. Telephony modes are never
     * touched; a MODE_IN_COMMUNICATION someone else set is left alone and not owned.
     */
    fun modeStep(requested: Int, force: Boolean, current: Int, owns: Boolean, before: Int): ModeStep {
      if (force && requested == MODE_IN_COMMUNICATION) {
        if (current == MODE_IN_COMMUNICATION) return ModeStep(null, owns, before)
        if (current != MODE_NORMAL) return ModeStep(null, owns, before) // a call owns the mode
        return ModeStep(MODE_IN_COMMUNICATION, true, if (owns) before else current)
      }
      if (!owns) return ModeStep(null, false, before)
      // give back only the mode we set; a call that took over keeps its mode
      val restore = if (current == MODE_IN_COMMUNICATION) before else null
      return ModeStep(restore, false, before)
    }

    // AudioDeviceInfo.TYPE_* (literals, see the class note)
    const val TYPE_BUILTIN_SPEAKER = 2
    const val TYPE_WIRED_HEADSET = 3
    const val TYPE_WIRED_HEADPHONES = 4
    const val TYPE_BLUETOOTH_SCO = 7
    const val TYPE_USB_DEVICE = 11
    const val TYPE_USB_HEADSET = 22
    const val TYPE_BLE_HEADSET = 26

    private fun isWired(t: Int) =
      t == TYPE_WIRED_HEADSET || t == TYPE_WIRED_HEADPHONES || t == TYPE_USB_HEADSET || t == TYPE_USB_DEVICE

    private fun isBluetoothCall(t: Int) = t == TYPE_BLUETOOTH_SCO || t == TYPE_BLE_HEADSET

    /**
     * API 31+: which of AudioManager.getAvailableCommunicationDevices() (their types) a mic
     * user in a live room hears from when the SDK owns the call mode (no AudioSwitch session):
     * wired / USB headset, else a connected Bluetooth call device, else the loudspeaker (never
     * the earpiece: phone run 2026-12-08). The index, or -1 when none fits (leave the route).
     */
    fun pickCommunicationDevice(types: IntArray): Int {
      types.indexOfFirst { isWired(it) }.let { if (it >= 0) return it }
      types.indexOfFirst { isBluetoothCall(it) }.let { if (it >= 0) return it }
      return types.indexOfFirst { it == TYPE_BUILTIN_SPEAKER }
    }

    /**
     * Before API 31, from the connected output types: the loudspeaker unless a wired or
     * Bluetooth headset is there; Bluetooth SCO started when a Bluetooth call device is there
     * and no wired one.
     */
    fun legacyRoute(outputTypes: IntArray): LegacyRoute {
      val wired = outputTypes.any { isWired(it) }
      val bt = outputTypes.any { isBluetoothCall(it) }
      return LegacyRoute(speakerOn = !wired && !bt, startSco = bt && !wired)
    }

    /** The profile [name] on API level [sdkInt], or null for an unknown name. */
    fun of(name: String?, sdkInt: Int): GxPlayoutProfile? = when (name) {
      MEDIA -> GxPlayoutProfile(
        name = MEDIA,
        usage = USAGE_MEDIA,
        contentType = CONTENT_TYPE_SPEECH,
        audioMode = MODE_NORMAL,
        streamType = STREAM_MUSIC,
        capturePolicy = if (sdkInt >= CAPTURE_POLICY_MIN_SDK) ALLOW_CAPTURE_BY_ALL else null,
        playoutFirst = true,
      )
      COMMUNICATION -> GxPlayoutProfile(
        name = COMMUNICATION,
        usage = USAGE_VOICE_COMMUNICATION,
        contentType = CONTENT_TYPE_SPEECH,
        audioMode = MODE_IN_COMMUNICATION,
        streamType = STREAM_VOICE_CALL,
        // ALLOW_CAPTURE_BY_ALL is the AudioAttributes default; voice playback stays
        // uncapturable by apps whatever the policy says
        capturePolicy = null,
        playoutFirst = false,
      )
      else -> null
    }
  }
}

/** [GxPlayoutProfile.modeStep]: the mode to set (null = leave it), then the ownership state. */
internal data class ModeStep(val setMode: Int?, val owns: Boolean, val before: Int)

/** [GxPlayoutProfile.legacyRoute]: speakerphone on / Bluetooth SCO on, before API 31. */
internal data class LegacyRoute(val speakerOn: Boolean, val startSco: Boolean)
