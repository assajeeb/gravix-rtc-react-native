// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc

import android.util.Log

/**
 * The package's native log gate (0.6.3): every line this package's Kotlin /
 * Java prints goes through here, at the SDK log level JS sets
 * (`gravixSetLogLevel` / `registerGlobals({ logLevel })` -> `setNativeLogLevel`).
 *
 * off < error < warn < info < debug. Default OFF: nothing prints until JS sets
 * a level (JS applies `info` in a debug build, `off` in a release build).
 */
object GxLog {
    const val OFF = 0
    const val ERROR = 1
    const val WARN = 2
    const val INFO = 3
    const val DEBUG = 4

    @Volatile
    var level: Int = OFF

    /** Where an allowed line goes: (priority, tag, message, throwable). Swapped in tests. */
    @Volatile
    internal var sink: (Int, String, String, Throwable?) -> Unit = { priority, tag, msg, tr ->
        if (tr != null) Log.println(priority, tag, msg + '\n' + Log.getStackTraceString(tr))
        else Log.println(priority, tag, msg)
    }

    /** `off` / `error` / `warn` / `info` / `debug` (case ignored); anything else = off. */
    fun levelFromName(name: String?): Int = when (name?.trim()?.lowercase()) {
        "error" -> ERROR
        "warn" -> WARN
        "info" -> INFO
        "debug" -> DEBUG
        else -> OFF
    }

    fun setLevel(name: String?) {
        level = levelFromName(name)
    }

    /** Whether a line at `at` (ERROR..DEBUG) is printed at the current level. */
    fun allows(at: Int): Boolean = at > OFF && level >= at

    private fun emit(at: Int, priority: Int, tag: String, msg: String, tr: Throwable?) {
        if (allows(at)) sink(priority, tag, msg, tr)
    }

    fun e(tag: String, msg: String, tr: Throwable? = null) = emit(ERROR, Log.ERROR, tag, msg, tr)
    fun w(tag: String, msg: String, tr: Throwable? = null) = emit(WARN, Log.WARN, tag, msg, tr)
    fun i(tag: String, msg: String, tr: Throwable? = null) = emit(INFO, Log.INFO, tag, msg, tr)
    fun d(tag: String, msg: String, tr: Throwable? = null) = emit(DEBUG, Log.DEBUG, tag, msg, tr)
    fun v(tag: String, msg: String, tr: Throwable? = null) = emit(DEBUG, Log.VERBOSE, tag, msg, tr)
}
