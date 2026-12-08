// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc

import com.oney.WebRTCModule.WebRTCModuleOptions
import org.webrtc.Logging
import java.util.logging.Level
import java.util.logging.Logger

/**
 * libwebrtc's own logcat output vs the SDK log level (0.7.0, owner rule: no logs in release).
 *
 * Same finding as Flutter gravix_rtc (GxWebrtcLogGate, 2026-12-08) for webrtc-sdk 144/150:
 * native RTC_LOG output stays silent until something calls UpdateMinLogSeverity, which is
 * what an injected Loggable (PeerConnectionFactory nativeInjectLoggable) or
 * Logging.enableLogToDebugOutput does. react-native-webrtc's WebRTCModule does exactly that
 * from WebRTCModuleOptions.injectableLogger / loggingSeverity in its constructor. So at
 * level off:
 *  - options.injectableLogger = null and options.loggingSeverity = null: no Loggable is
 *    injected and enableLogToDebugOutput is never called (an injected no-op Loggable at
 *    LS_NONE would still trigger UpdateMinLogSeverity, so it is NOT used);
 *  - the java.util.logging "org.webrtc.Logging" logger is OFF: with no Loggable, Java
 *    Logging.* (HardwareVideoEncoder, EglRenderer, NetworkMonitor ...) falls back to it,
 *    and Android routes JUL to logcat.
 * Above off: JUL back to its level, and libwebrtc logs at [severityFor] (debug = LS_INFO)
 * unless the app set its own logger / severity in WebRTCModuleOptions before
 * GravixRtc.setup. The options apply from the NEXT WebRTCModule construction (next React
 * Native start / reload); the JUL change applies at once.
 *
 * Limit: once enableLogToDebugOutput ran in a process (level above off at module start),
 * Java Logging.* goes to native output for the rest of the process; going back to off then
 * needs a restart.
 *
 * [forcedSeverity] (GravixRtc.setup webrtcLogSeverity) overrides the level: device harness /
 * support builds that need libwebrtc's log in a release APK.
 */
object GxWebrtcLogGate {
    // Strong reference: JUL keeps loggers weakly, a collected one loses its level.
    private var julLogger: Logger? = null
    private var julSaved = false
    private var julSavedLevel: Level? = null

    // What the app put into WebRTCModuleOptions before GravixRtc.setup.
    private var appCaptured = false
    private var appLogger: org.webrtc.Loggable? = null
    private var appSeverity: Logging.Severity? = null

    @Volatile
    var forcedSeverity: Logging.Severity? = null

    @Volatile
    var lastResult: String = "notApplied"
        private set

    /** GxLog level -> libwebrtc severity: off none (null), error error, warn/info warning, debug info. */
    @JvmStatic
    fun severityFor(level: Int): Logging.Severity? = when {
        level <= GxLog.OFF -> null
        level == GxLog.ERROR -> Logging.Severity.LS_ERROR
        level >= GxLog.DEBUG -> Logging.Severity.LS_INFO
        else -> Logging.Severity.LS_WARNING
    }

    /** Records the app's own WebRTCModuleOptions logger / severity once (GravixRtc.setup). */
    @JvmStatic
    @Synchronized
    fun captureAppOptions() {
        if (appCaptured) return
        appCaptured = true
        try {
            val o = WebRTCModuleOptions.getInstance()
            appLogger = o.injectableLogger
            appSeverity = o.loggingSeverity
        } catch (_: Throwable) {
        }
    }

    /** Applies [level]; returns e.g. "optionsOff;julOff". Never throws. */
    @JvmStatic
    @Synchronized
    fun apply(level: Int = GxLog.level): String {
        val forced = forcedSeverity
        val off = forced == null && level <= GxLog.OFF
        val jul = try {
            val l = julLogger ?: run {
                // org.webrtc.Logging's static init sets this logger to ALL: initialise the class
                // first, or an OFF set here is undone later.
                Class.forName("org.webrtc.Logging", true, GxWebrtcLogGate::class.java.classLoader)
                Logger.getLogger("org.webrtc.Logging").also { julLogger = it }
            }
            if (off) {
                if (!julSaved) {
                    julSavedLevel = l.level
                    julSaved = true
                }
                l.level = Level.OFF
                "julOff"
            } else if (julSaved) {
                l.level = julSavedLevel
                julSaved = false
                "julRestored"
            } else {
                "julKept"
            }
        } catch (t: Throwable) {
            "julError:${t.javaClass.simpleName}"
        }
        val opts = try {
            val o = WebRTCModuleOptions.getInstance()
            when {
                off -> {
                    o.injectableLogger = null
                    o.loggingSeverity = null
                    "optionsOff"
                }
                forced != null -> {
                    o.injectableLogger = null
                    o.loggingSeverity = forced
                    "optionsForced:${forced.name}"
                }
                appLogger != null || appSeverity != null -> {
                    o.injectableLogger = appLogger
                    o.loggingSeverity = appSeverity
                    "optionsApp"
                }
                else -> {
                    val s = severityFor(level)
                    o.injectableLogger = null
                    o.loggingSeverity = s
                    "options:${s?.name}"
                }
            }
        } catch (t: Throwable) {
            "optionsError:${t.javaClass.simpleName}"
        }
        lastResult = "$opts;$jul"
        return lastResult
    }

    /** Back to the start state (tests). */
    internal fun resetForTest() {
        try {
            if (julSaved) julLogger?.level = julSavedLevel
        } catch (_: Throwable) {
        }
        julSaved = false
        appCaptured = false
        appLogger = null
        appSeverity = null
        forcedSeverity = null
        lastResult = "notApplied"
    }
}
