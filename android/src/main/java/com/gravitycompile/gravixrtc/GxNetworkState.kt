// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap

/**
 * 0.8.0: the network type for the gravix-rtc core's region measurement
 * (src/features/autoRegion.ts). Before, React Native reported "unknown" unless the
 * app passed NetInfo (2026-12-09 region report): no cellular join budget, and
 * Wi-Fi, cellular and VPN shared one cached region. Read on demand (one
 * synchronous call every few seconds while the app is active), no callback kept.
 */
internal object GxNetworkState {
    /** `type`: wifi | cellular | ethernet | none | unknown; `vpn`: a VPN carries the traffic. */
    data class Result(val type: String, val vpn: Boolean)

    /** Pure rule (unit-tested): the transports of the active network -> plain type + VPN flag. */
    fun classify(connected: Boolean, wifi: Boolean, cellular: Boolean, ethernet: Boolean, vpn: Boolean): Result {
        if (!connected) return Result("none", false)
        // a VPN network also lists the transport under it; Wi-Fi first when a device
        // reports both (Wi-Fi with cellular fallback is still a Wi-Fi path)
        val type = when {
            wifi -> "wifi"
            ethernet -> "ethernet"
            cellular -> "cellular"
            else -> "unknown"
        }
        return Result(type, vpn)
    }

    fun read(context: Context): WritableMap {
        val r = try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            val network = cm?.activeNetwork
            val caps = if (network != null) cm.getNetworkCapabilities(network) else null
            if (caps == null) {
                Result(if (cm == null) "unknown" else "none", false)
            } else {
                classify(
                    connected = true,
                    wifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI),
                    cellular = caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR),
                    ethernet = caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET),
                    vpn = caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN),
                )
            }
        } catch (e: SecurityException) {
            // no ACCESS_NETWORK_STATE (the library manifest declares it; an app may strip it)
            Result("unknown", false)
        } catch (e: Exception) {
            Result("unknown", false)
        }
        return Arguments.createMap().apply {
            putString("type", r.type)
            putBoolean("vpn", r.vpn)
        }
    }
}
