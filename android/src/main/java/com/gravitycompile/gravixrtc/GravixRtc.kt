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
        // 0.7.0: libwebrtc's own logcat output follows the SDK log level (off in a release build
        // = nothing; GxWebrtcLogGate). Non-null forces libwebrtc logging at this severity
        // whatever the level (device harness / support builds). Setting
        // WebRTCModuleOptions.loggingSeverity directly is overridden while the level is off.
        webrtcLogSeverity: org.webrtc.Logging.Severity? = null,
        // 0.7.0: audio routing (AudioSwitch) runs on the shared "gravix-audio-session" thread
        // instead of the main looper. Rollback: false = main looper (0.6.x).
        audioThread: Boolean = true,
        // 0.7.1: Android 12+ stuck-speaker repair (speaker left on while a headset is
        // selected, a setSpeakerphoneOn race). Rollback: false.
        routeVerify: Boolean = true,
        // 0.7.2 (opt-in, default off until the phone A/B): merges
        // `WebRTC-Bwe-ProbingConfiguration/alloc_current_bwe_limit:10/` into the field trials
        // (the app's own trials kept, one group per name). Slow video ramp seen when the mic is
        // published seconds before the camera with simulcast: the camera-start probe is capped at
        // 2x the current estimate; this lets it reach the new allocation. See [setBweAllocProbe].
        bweAllocProbe: Boolean = false,
        // 0.8.0: H.264 remote video gets a software decoder fallback (Android's software AVC
        // MediaCodec behind libwebrtc's VideoDecoderFallback). H.264 was decoded in hardware
        // only, and a hardware decoder that fails to re-init on a simulcast layer switch left
        // the remote video frozen or black until a rejoin. Webrtc-sdk build only (the default).
        // Rollback: false = hardware-only H.264 (0.7.x).
        h264DecoderFallback: Boolean = true,
        // 0.8.0: every H.264 simulcast layer is encoded at an even size (the hardware encoder
        // refuses odd sizes and libwebrtc then moved the track to VP8, which H.264 viewers cannot
        // decode: black after a camera flip, or from the start on an 800x600 camera). Rollback:
        // false = the layer size libwebrtc picks (0.7.x).
        h264EvenLayers: Boolean = true,
        // 0.8.0: Android's software H.264 encoder is the simulcast adapter's fallback (0.7.x:
        // the hardware encoder again). Rollback: false = 0.7.x.
        h264SoftwareEncoderFallback: Boolean = true,
    ) {
        com.gravitycompile.gravixrtc.audio.AudioSwitchManager.useAudioThread = audioThread
        com.gravitycompile.gravixrtc.audio.AudioSwitchManager.routeVerifyEnabled = routeVerify
        this.audioType = audioType
        GxWebrtcLogGate.captureAppOptions()
        GxWebrtcLogGate.forcedSeverity = webrtcLogSeverity
        GxWebrtcLogGate.apply()
        this.audioScenario = GravixAudioHooks.scenarioOf(audioScenario)
        val options = WebRTCModuleOptions.getInstance()
        if (!fieldTrials.isNullOrEmpty()) {
            // 0.7.2: merged (0.7.1 concatenated: a name set twice gave libwebrtc two groups)
            options.fieldTrials = GxFieldTrials.merge(options.fieldTrials, fieldTrials)
        }
        if (bweAllocProbe) setBweAllocProbe()
        GxVideoEncoderFactory.h264DecoderFallback = h264DecoderFallback
        GxVideoEncoderFactory.h264EvenLayers = h264EvenLayers
        GxVideoEncoderFactory.h264SoftwareEncoderFallback = h264SoftwareEncoderFallback
        // video codecs: react-native-webrtc's codec list (hardware H.264, software VP8 / VP9 /
        // AV1). 0.7.0: hardware H.264 goes through libwebrtc's simulcast adapter so every
        // simulcast layer is really sent (GxVideoEncoderFactory). Only with the webrtc-sdk
        // build (default; gravixWebrtcSdk=false = jitsi = the old single-stream H.264), and
        // only when the app set no factories of its own. The decoders stay react-native-webrtc's,
        // with a software fallback for H.264 since 0.8.0 (the module replaces BOTH when either
        // one is missing).
        if (options.videoEncoderFactory == null && options.videoDecoderFactory == null &&
            GxVideoEncoderFactory.available()) {
            options.videoEncoderFactory = GxVideoEncoderFactory()
            options.videoDecoderFactory = GxVideoEncoderFactory.decoders()
        }
        setupAdm(context.applicationContext)
        // voice effects / noise suppression / room music run in this module's recorder seam
        options.audioDeviceModule = adm
        isSetUp = true
        if (prewarmNetworking && isMainProcess(context)) warmUpNetworking()
    }

    /**
     * Merges `WebRTC-Bwe-ProbingConfiguration/alloc_current_bwe_limit:10/` into
     * `WebRTCModuleOptions.fieldTrials` (what `setup(bweAllocProbe = true)` does). libwebrtc
     * reads the field trials once, when react-native-webrtc's module is created (React Native
     * start), so call it before that: in `Application.onCreate` after [setup], or in the
     * launcher activity's `onCreate` before `super.onCreate` on a cold start. Later calls
     * change nothing for this process. Returns the field-trial string now set.
     */
    /**
     * 0.8.0 run-time switches for the H.264 publish fixes (the same as the [setup] parameters):
     * [evenLayers] = every simulcast layer encoded at an even size (read at each layer init);
     * [softwareFallback] = Android's software H.264 encoder as the simulcast fallback (read when
     * the first H.264 encoder is created in this process, so call it before publishing);
     * [alignAllLayersInfo] = opt-in, libwebrtc told to align every layer (default off).
     */
    @JvmStatic
    @JvmOverloads
    fun setH264EncodeFixes(
        evenLayers: Boolean = true,
        softwareFallback: Boolean = true,
        alignAllLayersInfo: Boolean = false,
    ) {
        GxVideoEncoderFactory.h264EvenLayers = evenLayers
        GxVideoEncoderFactory.h264SoftwareEncoderFallback = softwareFallback
        GxVideoEncoderFactory.h264AlignAllLayersInfo = alignAllLayersInfo
    }

    /**
     * TEST ONLY (device checks): the next [count] hardware H.264 simulcast layer inits fail with
     * ERROR (a non-size failure), so libwebrtc's per-layer wrapper switches that layer to the
     * software H.264 fallback. 0 = off (default). Never call it in a release app.
     */
    @JvmStatic
    fun failH264HardwareInitsForTesting(count: Int) {
        GxVideoEncoderFactory.debugHardwareInitFailures.set(count.coerceAtLeast(0))
    }

    @JvmStatic
    fun setBweAllocProbe(): String {
        val options = WebRTCModuleOptions.getInstance()
        val merged = GxFieldTrials.withBweAllocProbe(options.fieldTrials)
        options.fieldTrials = merged
        return merged
    }

    /** The field-trial string react-native-webrtc will (or did) initialise libwebrtc with. */
    @JvmStatic
    val currentFieldTrials: String?
        get() = WebRTCModuleOptions.getInstance().fieldTrials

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
                GxLog.w("GravixRtc", "TLS warm-up skipped: ${t.javaClass.simpleName}")
            }
            try {
                android.webkit.CookieManager.getInstance()
            } catch (t: Throwable) {
                // no WebView on the device: React Native's networking copes the same way
                GxLog.w("GravixRtc", "cookie warm-up skipped: ${t.javaClass.simpleName}")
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
        GxWebrtcLogGate.apply()
        adm?.release()
        adm = null
        // A reload (e.g. Fast Refresh in debug) needs a fresh module.
        setupAdm(context.applicationContext)
        options.audioDeviceModule = adm
    }
}
