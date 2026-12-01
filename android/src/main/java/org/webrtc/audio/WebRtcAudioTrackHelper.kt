// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

package org.webrtc.audio

import android.media.AudioAttributes

/**
 * The playout AudioAttributes of WebRTC's AudioTrack. In org.jitsi:webrtc 155.0.1
 * `JavaAudioDeviceModule.audioOutput` and `WebRtcAudioTrack.audioAttributes` are
 * private (final), so they are read and replaced by reflection; WebRTC uses the
 * new value the next time it creates its AudioTrack (playout start).
 */
object WebRtcAudioTrackHelper {

    private fun audioOutput(adm: JavaAudioDeviceModule): WebRtcAudioTrack =
        JavaAudioDeviceModule::class.java.getDeclaredField("audioOutput")
            .apply { isAccessible = true }.get(adm) as WebRtcAudioTrack

    private val attributesField by lazy {
        WebRtcAudioTrack::class.java.getDeclaredField("audioAttributes").apply { isAccessible = true }
    }

    fun getAudioOutputAttributes(adm: JavaAudioDeviceModule): AudioAttributes {
        val current = try {
            attributesField.get(audioOutput(adm)) as AudioAttributes?
        } catch (_: Throwable) {
            null
        }
        return current ?: AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
    }

    fun setAudioOutputAttributes(
        adm: JavaAudioDeviceModule,
        audioAttributes: AudioAttributes,
    ) {
        attributesField.set(audioOutput(adm), audioAttributes)
    }
}
