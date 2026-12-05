// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc

import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import org.webrtc.PeerConnection

/**
 * Re-seeds the send-side bandwidth estimate of one react-native-webrtc peer connection
 * (`PeerConnection.setBitrate(null, start, null)`), for the 180p publish stall
 * (src/features/publishStallRecovery.ts).
 *
 * A new start rate goes through RtpTransportControllerSend.SetClientBitratePreferences ->
 * GoogCC ResetConstraints: the delay-based and loss-based estimates restart at `startBps`,
 * which also refreshes the probe controller's "bandwidth limited" state that blocks every
 * later probe. min / max stay as negotiated (null = unchanged).
 *
 * react-native-webrtc keeps its peer connections private (WebRTCModule.getPeerConnection(int)),
 * so this uses reflection; any failure answers `{ ok: false, error }` and changes nothing.
 */
internal object GxSendBitrate {
  private const val TAG = "GxSendBitrate"

  fun reseed(ctx: ReactApplicationContext, pcId: Int, startBps: Int): Map<String, Any?> {
    if (startBps <= 0) return mapOf("ok" to false, "error" to "startBps must be > 0")
    return try {
      val module = ctx.getNativeModule("WebRTCModule")
        ?: return mapOf("ok" to false, "error" to "WebRTCModule not found")
      val m = module.javaClass.getDeclaredMethod("getPeerConnection", Int::class.javaPrimitiveType)
      m.isAccessible = true
      val pc = m.invoke(module, pcId) as? PeerConnection
        ?: return mapOf("ok" to false, "error" to "no peer connection $pcId")
      val ok = pc.setBitrate(null, startBps, null)
      Log.i(TAG, "reseed pc=$pcId start=$startBps ok=$ok")
      mapOf("ok" to ok)
    } catch (t: Throwable) {
      Log.w(TAG, "reseed failed: $t")
      mapOf("ok" to false, "error" to t.toString())
    }
  }
}
