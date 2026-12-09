// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

package com.gravitycompile.gravixrtc

import android.media.AudioAttributes
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.gravitycompile.gravixrtc.audio.AudioDeviceKind
import com.gravitycompile.gravixrtc.audio.AudioManagerUtils
import com.gravitycompile.gravixrtc.audio.AudioSwitchManager
import com.gravitycompile.gravixrtc.audio.GxPlayoutProfile
import android.os.Build
import android.os.Handler
import android.os.Looper
import org.webrtc.audio.WebRtcAudioTrackHelper

/**
 * `GravixRtc` TurboModule: audio session (mode, focus, output routing) and the
 * capability map that gates the native-only Gravix features in JS.
 */
class GravixRtcModule(reactContext: ReactApplicationContext) :
    NativeGravixRtcSpec(reactContext) {

    private val audioManager = AudioSwitchManager(reactContext.applicationContext).apply {
        // room music pauses / resumes on audio focus changes (Flutter GxAudioSwitchManager)
        audioFocusChangeListener = android.media.AudioManager.OnAudioFocusChangeListener { change ->
            com.gravitycompile.gravixrtc.music.MusicMixerEngine.onAudioFocusChange(change)
        }
    }

    /** Recordable room audio: its switches, apart from AudioSwitchManager's own queue. */
    private val profileHandler = Handler(Looper.getMainLooper())

    /** The playout profile the session runs (recordable room audio); voice by default. */
    @Volatile
    private var appliedProfile: String = GxPlayoutProfile.COMMUNICATION

    override fun getName(): String = NAME

    override fun getCapabilities(): WritableMap {
        val features = Arguments.createMap()
        // Native-only Gravix features. Each flips to true in the change that
        // implements it on Android (docs/FEATURE_MATRIX.md).
        val native = GravixNativeAudio.featureFlags()
        for (feature in NATIVE_FEATURES) {
            features.putBoolean(feature, native[feature] == true)
        }
        return Arguments.createMap().apply {
            putString("platform", "android")
            putString("nativeVersion", NATIVE_VERSION)
            putBoolean("setUp", GravixRtc.isSetUp)
            putMap("features", features)
        }
    }

    override fun configureAudio(config: ReadableMap, promise: Promise) {
        try {
            applyAndroidConfig(config)
            val android = if (config.hasKey("android")) config.getMap("android") else null
            val profile = android?.stringOrNull("playoutProfile")
            if (profile == null) {
                promise.resolve(null)
            } else {
                // resolves with what the session really runs once the switch is done
                // forceMode (default true): MODE_IN_COMMUNICATION even without a started session
                val force = android.takeIf { it.hasKey("forceMode") }?.getBoolean("forceMode") ?: true
                applyPlayoutProfile(profile, force) { promise.resolve(it) }
            }
        } catch (e: Exception) {
            promise.reject("configureAudio", e.message, e)
        }
    }

    private fun applyAndroidConfig(config: ReadableMap) {
        val androidConfig = if (config.hasKey("android")) config.getMap("android") else null
        androidConfig ?: return

        if (androidConfig.hasKey("preferredOutputList")) {
            androidConfig.getArray("preferredOutputList")?.let { list ->
                audioManager.preferredDeviceList = list.toArrayList().mapNotNull { output ->
                    AudioDeviceKind.fromTypeName(output as? String)?.audioDeviceClass
                }
            }
        }

        if (!androidConfig.hasKey("audioTypeOptions")) return
        val options = androidConfig.getMap("audioTypeOptions") ?: return

        val adm = GravixRtc.audioDeviceModule
        val attributesBuilder = if (adm != null) {
            AudioAttributes.Builder(WebRtcAudioTrackHelper.getAudioOutputAttributes(adm))
        } else {
            null
        }

        if (options.hasKey("manageAudioFocus")) {
            audioManager.setManageAudioFocus(options.getBoolean("manageAudioFocus"))
        }
        options.stringOrNull("audioMode")?.let { s ->
            AudioManagerUtils.audioModeFromString(s)?.let { audioManager.setAudioMode(it) }
        }
        options.stringOrNull("audioFocusMode")?.let { s ->
            AudioManagerUtils.focusModeFromString(s)?.let { audioManager.setFocusMode(it) }
        }
        options.stringOrNull("audioStreamType")?.let { s ->
            AudioManagerUtils.audioStreamTypeFromString(s)?.let { audioManager.setAudioStreamType(it) }
        }
        options.stringOrNull("audioAttributesUsageType")?.let { s ->
            AudioManagerUtils.audioAttributesUsageTypeFromString(s)?.let {
                audioManager.setAudioAttributesUsageType(it)
                attributesBuilder?.setUsage(it)
            }
        }
        options.stringOrNull("audioAttributesContentType")?.let { s ->
            AudioManagerUtils.audioAttributesContentTypeFromString(s)?.let {
                audioManager.setAudioAttributesContentType(it)
                attributesBuilder?.setContentType(it)
            }
        }
        if (options.hasKey("forceHandleAudioRouting")) {
            audioManager.setForceHandleAudioRouting(options.getBoolean("forceHandleAudioRouting"))
        }

        if (adm != null && attributesBuilder != null) {
            WebRtcAudioTrackHelper.setAudioOutputAttributes(adm, attributesBuilder.build())
        } else {
            GxLog.w(NAME, "configureAudio: GravixRtc.setup() was not called; playback attributes unchanged")
        }
    }

    /**
     * Recordable room audio (0.6.3, src/audio/recordableAudio.ts). Runs on its own main-thread
     * handler (AudioSwitchManager.start / stop clear their handler's queue, which would drop a
     * pending switch and leave the JS await without an answer). Answers
     * `{ playoutProfile, detail }`: the profile the session really runs afterwards.
     */
    private fun applyPlayoutProfile(name: String, forceMode: Boolean, done: (WritableMap) -> Unit) {
        val profile = GxPlayoutProfile.of(name, Build.VERSION.SDK_INT)
        if (profile == null) {
            done(profileResult("unknown playoutProfile '$name'"))
            return
        }
        profileHandler.post {
            val detail = try {
                runPlayoutProfile(profile, forceMode)
            } catch (t: Throwable) {
                "failed: $t"
            }
            GxLog.i(NAME, "playoutProfile ${profile.name} force=$forceMode: now $appliedProfile " +
                "mode=${GxPlayoutProfile.modeName(audioManager.currentAudioMode())} ($detail)")
            done(profileResult(detail))
        }
    }

    private fun profileResult(detail: String): WritableMap = Arguments.createMap().apply {
        putString("playoutProfile", appliedProfile)
        // the device's real audio mode after the switch (e.g. "inCommunication", "normal")
        putString("audioMode", GxPlayoutProfile.modeName(audioManager.currentAudioMode()))
        putString("detail", detail)
    }

    /**
     * Main thread. "media" (listener: USAGE_MEDIA, ALLOW_CAPTURE_BY_ALL, MODE_NORMAL, media
     * routing) is taken only when the playout really moved (or will start) on media: the mode
     * follows the playout, never the other way round (a voice-usage track in MODE_NORMAL plays
     * on the earpiece). "communication" (on the mic): MODE_IN_COMMUNICATION first, then the
     * playout. [appliedProfile] is tracked here, never read back from WebRTC's attribute field.
     */
    private fun runPlayoutProfile(profile: GxPlayoutProfile, forceMode: Boolean): String {
        val adm = GravixRtc.audioDeviceModule
        if (profile.name == GxPlayoutProfile.MEDIA) {
            GxPlayoutProfile.mediaBlockedBy(
                adm != null,
                com.gravitycompile.gravixrtc.music.MusicMixerEngine.isActive(),
            )?.let { why -> return "kept voice: $why" }
            val playout = WebRtcAudioTrackHelper.switchPlayoutAttributes(adm!!, attributesFor(adm, profile))
            if (!GxPlayoutProfile.playoutFollowed(playout)) {
                // the old track still plays: the whole session goes (back) to voice
                val voice = GxPlayoutProfile.of(GxPlayoutProfile.COMMUNICATION, Build.VERSION.SDK_INT)!!
                // a voice track needs the call mode (else it plays on the earpiece)
                return "kept voice: playout $playout; ${runPlayoutProfile(voice, true)}"
            }
            audioManager.applyModeProfileOnMainThread(
                profile.audioMode, profile.usage, profile.contentType, profile.streamType, false)
            appliedProfile = GxPlayoutProfile.MEDIA
            return "playout $playout"
        }
        // mode first (the echo canceller needs the call path), then the playout
        audioManager.applyModeProfileOnMainThread(
            profile.audioMode, profile.usage, profile.contentType, profile.streamType, forceMode)
        appliedProfile = GxPlayoutProfile.COMMUNICATION
        if (adm == null) return "no audio device module"
        return "playout " + WebRtcAudioTrackHelper.switchPlayoutAttributes(adm, attributesFor(adm, profile))
    }

    private fun attributesFor(
        adm: org.webrtc.audio.JavaAudioDeviceModule,
        profile: GxPlayoutProfile,
    ): AudioAttributes {
        val b = AudioAttributes.Builder(WebRtcAudioTrackHelper.getAudioOutputAttributes(adm))
            .setUsage(profile.usage)
            .setContentType(profile.contentType)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // media: capturable by all; voice: the AudioAttributes default (voice playback stays
            // uncapturable by apps whatever the policy)
            b.setAllowedCapturePolicy(profile.capturePolicy ?: GxPlayoutProfile.ALLOW_CAPTURE_BY_ALL)
        }
        return b.build()
    }

    override fun startAudioSession(promise: Promise) {
        audioManager.start()
        promise.resolve(null)
    }

    override fun stopAudioSession(promise: Promise) {
        audioManager.stop()
        promise.resolve(null)
    }

    override fun getAudioOutputs(promise: Promise) {
        val ids = audioManager.availableAudioDevices()
            .mapNotNull { AudioDeviceKind.fromAudioDevice(it)?.typeName }
        promise.resolve(Arguments.fromList(ids))
    }

    override fun selectAudioOutput(deviceId: String, promise: Promise) {
        val kind = AudioDeviceKind.fromTypeName(deviceId)
        if (kind == null) {
            promise.reject("selectAudioOutput", "Unknown audio output '$deviceId'")
            return
        }
        audioManager.selectAudioOutput(kind)
        promise.resolve(null)
    }

    // iOS only.
    override fun showAudioRoutePicker(promise: Promise) = promise.resolve(null)

    // iOS only.
    override fun setAppleAudioConfiguration(config: ReadableMap, promise: Promise) = promise.resolve(null)

    // iOS only.
    override fun setWebRTCAudioConfiguration(config: ReadableMap?) = Unit

    override fun setNativeLogLevel(level: String) {
        GxLog.setLevel(level)
        // libwebrtc's logcat output follows (JUL at once, module options from the next start)
        GxWebrtcLogGate.apply()
    }

    // Region cache of the gravix-rtc core (src/features/regionStore.ts).
    private val regionStore by lazy {
        reactApplicationContext.applicationContext
            .getSharedPreferences(REGION_STORE_PREFS, android.content.Context.MODE_PRIVATE)
    }

    override fun regionStoreGet(key: String, promise: Promise) {
        try {
            promise.resolve(regionStore.getString(key, null))
        } catch (e: Exception) {
            promise.reject("regionStoreGet", e.message, e)
        }
    }

    override fun regionStoreSet(key: String, value: String, promise: Promise) {
        try {
            regionStore.edit().putString(key, value).apply()
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("regionStoreSet", e.message, e)
        }
    }

    // 0.8.0: network type for the region measurement (src/features/autoRegion.ts).
    override fun getNetworkState(): WritableMap =
        GxNetworkState.read(reactApplicationContext.applicationContext)

    // Device facts for the per-device video tier (src/features/videoQuality.ts).
    // Off the module thread: the MediaCodecList walk can take ~100 ms.
    override fun getDeviceInfo(promise: Promise) {
        val context = reactApplicationContext.applicationContext
        Thread({
            try {
                promise.resolve(GxDeviceInfo.read(context))
            } catch (e: Throwable) {
                promise.reject("getDeviceInfo", e.message, e)
            }
        }, "gravix-device-info").start()
    }

    override fun invalidate() {
        audioManager.stop()
        GravixRtc.invalidate(reactApplicationContext)
        super.invalidate()
    }

    private fun ReadableMap.stringOrNull(key: String): String? =
        if (hasKey(key)) getString(key) else null

    companion object {
        const val NAME = "GravixRtc"
        const val NATIVE_VERSION = "0.8.0"
        const val REGION_STORE_PREFS = "gravix_rtc_region_store"

        /** Keep in sync with `NATIVE_FEATURES` in src/unsupported.ts and the iOS module. */
        val NATIVE_FEATURES = listOf(
            "voiceEffects",
            "roomMusic",
            "muteReleasesMic",
            "noiseSuppression",
            "singerMode",
            "audioScenario",
            "screenShareService",
        )
    }
}
