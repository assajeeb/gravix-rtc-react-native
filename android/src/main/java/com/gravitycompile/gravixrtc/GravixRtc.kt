// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

package com.gravitycompile.gravixrtc

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import com.gravitycompile.gravixrtc.audio.AudioType
import com.oney.WebRTCModule.WebRTCModuleOptions
import org.webrtc.audio.JavaAudioDeviceModule

/**
 * Native setup for the Gravix React Native SDK on Android.
 *
 * Call [setup] from `Application.onCreate`, before React Native starts. It
 * installs the audio device module (hardware AEC/NS) into react-native-webrtc
 * (video uses react-native-webrtc's own codec factories).
 *
 * This is also the seam where native Gravix features (voice effects, room
 * music, noise suppression, mute-releases-mic) attach their audio-processing
 * hooks; see docs/FEATURE_MATRIX.md.
 *
 * Unlike upstream, no WebRTC field trials (e.g. DTLS-in-ICE) are forced on:
 * they are not verified against the Gravix SFU. Pass them in [fieldTrials] to opt in.
 */
object GravixRtc {
    private var audioType: AudioType = AudioType.CommunicationAudioType()
    private var audioScenario: String = GravixAudioHooks.SCENARIO_STANDARD

    @SuppressLint("StaticFieldLeak")
    private var adm: JavaAudioDeviceModule? = null

    @Volatile
    var isSetUp: Boolean = false
        private set

    /** The audio device module installed by [setup], or null before it ran. */
    @JvmStatic
    val audioDeviceModule: JavaAudioDeviceModule?
        get() = adm

    @JvmStatic
    @JvmOverloads
    fun setup(
        context: Context,
        audioType: AudioType = AudioType.CommunicationAudioType(),
        fieldTrials: String? = null,
        // Android native audio: "standard" or "chatRoom" (Flutter GravixAudioScenario,
        // latched with the audio device module, like WebRTC.initialize on Flutter)
        audioScenario: String = GravixAudioHooks.SCENARIO_STANDARD,
        // Rollback flag (2026-12-01): false = no warm-up. React Native's networking reads
        // cookies through android.webkit.CookieManager, which loads the WebView (~200-300 ms
        // measured on a Redmi) inside the first fetch / WebSocket: the join token request.
        // true loads it once on a background thread at setup instead, together with the
        // platform TLS stack (trust store + default SSL context) the join WebSocket needs.
        prewarmNetworking: Boolean = true,
    ) {
        this.audioType = audioType
        this.audioScenario = GravixAudioHooks.scenarioOf(audioScenario)
        val options = WebRTCModuleOptions.getInstance()
        if (!fieldTrials.isNullOrEmpty()) {
            options.fieldTrials = (options.fieldTrials ?: "") + fieldTrials
        }
        // video codecs: react-native-webrtc's own factories (hardware H.264, software VP8 /
        // VP9 / AV1; VP8 simulcast runs in libvpx). Its WebRTC build has no Java simulcast
        // encoder adapter for hardware encoders.
        setupAdm(context.applicationContext)
        // voice effects / noise suppression / room music run in this module's recorder seam
        options.audioDeviceModule = adm
        isSetUp = true
        if (prewarmNetworking && isMainProcess(context)) warmUpNetworking()
    }

    private fun isMainProcess(context: Context): Boolean {
        val name = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            android.app.Application.getProcessName()
        } else {
            try {
                java.io.File("/proc/self/cmdline").readText().trimEnd('\u0000').substringBefore('\u0000')
            } catch (t: Throwable) {
                null
            }
        }
        return name != null && name == context.applicationInfo.processName
    }

    // Note for apps: WebView.setDataDirectorySuffix() must run before GravixRtc.setup
    // (or pass prewarmNetworking = false), since this loads the WebView.
    private fun warmUpNetworking() {
        Thread({
            try {
                val tmf = javax.net.ssl.TrustManagerFactory.getInstance(
                    javax.net.ssl.TrustManagerFactory.getDefaultAlgorithm())
                tmf.init(null as java.security.KeyStore?)
                javax.net.ssl.SSLContext.getDefault()
            } catch (t: Throwable) {
                android.util.Log.w("GravixRtc", "TLS warm-up skipped: ${t.javaClass.simpleName}")
            }
            try {
                android.webkit.CookieManager.getInstance()
            } catch (t: Throwable) {
                // no WebView on the device: React Native's networking copes the same way
                android.util.Log.w("GravixRtc", "cookie warm-up skipped: ${t.javaClass.simpleName}")
            }
        }, "gravix-net-warmup").apply { isDaemon = true; start() }
    }

    private fun setupAdm(context: Context) {
        val useHardwareAudioProcessing = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
        val builder = JavaAudioDeviceModule.builder(context)
            .setUseHardwareAcousticEchoCanceler(useHardwareAudioProcessing)
            .setUseHardwareNoiseSuppressor(useHardwareAudioProcessing)
            .setAudioAttributes(audioType.audioAttributes)
        // recorder seam (music, capture chain, release), audio scenario (GravixAudioHooks)
        GravixAudioHooks.configureBuilder(context, builder, audioScenario)
        adm = builder.createAudioDeviceModule().also { GravixAudioHooks.onAdmCreated(it) }
    }

    internal fun invalidate(context: Context) {
        if (!isSetUp) return
        val options = WebRTCModuleOptions.getInstance()
        if (options.audioDeviceModule == adm) {
            options.audioDeviceModule = null
        }
        GravixAudioHooks.onReload()
        adm?.release()
        adm = null
        // A reload (e.g. Fast Refresh in debug) needs a fresh module.
        setupAdm(context.applicationContext)
        options.audioDeviceModule = adm
    }
}
