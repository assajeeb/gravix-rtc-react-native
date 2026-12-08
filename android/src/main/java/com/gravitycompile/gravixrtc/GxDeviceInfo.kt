// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc

import android.app.ActivityManager
import android.content.Context
import android.media.MediaCodecList
import android.os.Build
import android.os.PowerManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap

/**
 * Raw device facts for the per-device video tier (src/features/videoQuality.ts).
 * The tier rules live in JS (`gravixTierFor`); this only reads the device.
 */
internal object GxDeviceInfo {

    fun read(context: Context): WritableMap {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val mem = ActivityManager.MemoryInfo()
        am?.getMemoryInfo(mem)
        val socManufacturer = if (Build.VERSION.SDK_INT >= 31) Build.SOC_MANUFACTURER ?: "" else ""
        val socModel = if (Build.VERSION.SDK_INT >= 31) Build.SOC_MODEL ?: "" else ""
        return Arguments.createMap().apply {
            putString("platform", "android")
            putDouble("totalRamMb", mem.totalMem / (1024.0 * 1024.0))
            putBoolean("isLowRamDevice", am?.isLowRamDevice == true)
            putInt("cpuCores", Runtime.getRuntime().availableProcessors())
            putString("socManufacturer", socManufacturer)
            putString("socModel", socModel)
            putString("hardware", Build.HARDWARE ?: "")
            putInt("sdkInt", Build.VERSION.SDK_INT)
            putBoolean("hwAvcMax720p30", hasHwAvc720p30())
            putInt("thermalStatus", thermalStatus(context))
        }
    }

    /** -1 when the platform has no thermal status (API < 29). */
    private fun thermalStatus(context: Context): Int {
        if (Build.VERSION.SDK_INT < 29) return -1
        return try {
            (context.getSystemService(Context.POWER_SERVICE) as? PowerManager)
                ?.currentThermalStatus ?: -1
        } catch (_: Throwable) {
            -1
        }
    }

    private fun isSoftwareCodec(name: String): Boolean {
        val n = name.lowercase()
        return n.startsWith("omx.google.") || n.startsWith("c2.android.") || n.startsWith("c2.google.")
    }

    /** A hardware video/avc encoder that takes 720x1280 at 30 fps (either orientation). */
    private fun hasHwAvc720p30(): Boolean = try {
        MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { info ->
            if (!info.isEncoder || isSoftwareCodec(info.name)) return@any false
            if (Build.VERSION.SDK_INT >= 29 && !info.isHardwareAccelerated) return@any false
            val type = info.supportedTypes.firstOrNull { it.equals("video/avc", ignoreCase = true) }
                ?: return@any false
            val video = try {
                info.getCapabilitiesForType(type).videoCapabilities
            } catch (_: Throwable) {
                null
            } ?: return@any false
            video.areSizeAndRateSupported(720, 1280, 30.0) ||
                video.areSizeAndRateSupported(1280, 720, 30.0)
        }
    } catch (_: Throwable) {
        false
    }
}
