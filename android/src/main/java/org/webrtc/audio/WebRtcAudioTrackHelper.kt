// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

package org.webrtc.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.Looper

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

    private val trackField by lazy {
        WebRtcAudioTrack::class.java.getDeclaredField("audioTrack").apply { isAccessible = true }
    }

    private val threadField by lazy {
        WebRtcAudioTrack::class.java.getDeclaredField("audioThread").apply { isAccessible = true }
    }

    /** Old AudioTracks wait here until WebRTC's playout thread has surely left their write(). */
    private val releaser by lazy { Handler(Looper.getMainLooper()) }

    /** Delay before a swapped-out AudioTrack is released (a write() blocks for one buffer at most). */
    const val OLD_TRACK_RELEASE_DELAY_MS = 500L

    /**
     * Recordable room audio (0.6.3): stores [audioAttributes] for WebRTC's next playout start
     * and, while playout runs, moves it onto a new AudioTrack with those attributes at once
     * (same format, buffer, performance mode and session), without stopping WebRTC's playout.
     *
     * WebRTC's playout thread re-reads `audioTrack` on every 10 ms write, so the new track is
     * started first and then swapped in; the old one keeps draining and is released after
     * [OLD_TRACK_RELEASE_DELAY_MS] (a failed write would end WebRTC's playout thread, so the
     * old track is never stopped under it). WebRTC's own stopPlayout / initPlayout are not
     * called: they are thread-checked to WebRTC's audio thread and keep native state.
     *
     * Returns "swapped", "idle" (no playout: the attributes apply when it starts), "raced"
     * (WebRTC stopped playout meanwhile: nothing swapped) or "failed: ..." (the old track keeps
     * playing). Never throws.
     */
    fun switchPlayoutAttributes(
        adm: JavaAudioDeviceModule,
        audioAttributes: AudioAttributes,
    ): String {
        val out = try {
            audioOutput(adm).also { attributesField.set(it, audioAttributes) }
        } catch (t: Throwable) {
            return "failed: $t"
        }
        var fresh: AudioTrack? = null
        return try {
            val old = trackField.get(out) as AudioTrack?
            val thread = threadField.get(out)
            if (old == null || thread == null || old.playState != AudioTrack.PLAYSTATE_PLAYING) {
                return "idle"
            }
            val builder = AudioTrack.Builder()
                .setAudioAttributes(audioAttributes)
                .setAudioFormat(old.format)
                .setBufferSizeInBytes(old.bufferCapacityInFrames * frameBytes(old))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .setSessionId(old.audioSessionId)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                builder.setPerformanceMode(old.performanceMode)
            }
            val t = builder.build()
            fresh = t
            if (t.state != AudioTrack.STATE_INITIALIZED) {
                t.release()
                return "failed: new AudioTrack not initialized"
            }
            t.play()
            // WebRTC stopped (or restarted) playout while the new track was built: leave its state alone
            if (threadField.get(out) !== thread || !compareAndSetTrack(out, old, t)) {
                t.release()
                return "raced"
            }
            if (threadField.get(out) !== thread && compareAndSetTrack(out, t, null)) {
                // stopPlayout ran in between: undo, WebRTC's next initPlayout expects no track
                t.release()
                return "raced"
            }
            releaser.postDelayed({ releaseQuietly(old) }, OLD_TRACK_RELEASE_DELAY_MS)
            "swapped"
        } catch (e: Throwable) {
            fresh?.let { f -> if (runCatching { trackField.get(out) }.getOrNull() !== f) releaseQuietly(f) }
            "failed: $e"
        }
    }

    /**
     * Atomic compare-and-set of WebRtcAudioTrack.audioTrack: WebRTC's stopPlayout nulls that
     * field on its own thread, and a track written over the null would make every later
     * initPlayout fail (it expects no track).
     */
    private val trackCas by lazy { GxFieldCas(trackField) }

    private fun compareAndSetTrack(out: Any, expect: AudioTrack?, update: AudioTrack?): Boolean =
        trackCas.compareAndSet(out, expect, update)

    private fun frameBytes(track: AudioTrack): Int {
        val bytesPerSample = when (track.audioFormat) {
            AudioFormat.ENCODING_PCM_8BIT -> 1
            AudioFormat.ENCODING_PCM_FLOAT -> 4
            else -> 2
        }
        return bytesPerSample * track.channelCount.coerceAtLeast(1)
    }

    private fun releaseQuietly(track: AudioTrack) {
        try {
            track.pause()
            track.flush()
        } catch (_: Throwable) {
            // already stopped / released by WebRTC
        }
        try {
            track.release()
        } catch (_: Throwable) {
        }
    }
}
