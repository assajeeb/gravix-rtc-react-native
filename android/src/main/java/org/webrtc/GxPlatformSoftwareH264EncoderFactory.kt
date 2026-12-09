// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

// In package org.webrtc on purpose: HardwareVideoEncoder's helpers (MediaCodecWrapperFactoryImpl,
// BaseBitrateAdjuster, MediaCodecUtils, VideoCodecMimeType) are package-private, and
// HardwareVideoEncoderFactory skips software-only codecs (API 29+: isHardwareAccelerated).
package org.webrtc

import android.media.MediaCodecInfo
import android.media.MediaCodecList

/**
 * Android's own software H.264 encoder (c2.android.avc.encoder / OMX.google.h264.encoder) run
 * through libwebrtc's HardwareVideoEncoder class, in byte-buffer mode (no EGL surface).
 *
 * gravix-rtc-react-native 0.8.0 uses it as the H.264 simulcast adapter's FALLBACK encoder (the
 * same pairing as the decode side's PlatformSoftwareVideoDecoderFactory). Before, the fallback
 * was the same hardware encoder: when the hardware MediaCodec refused a layer, the fallback
 * refused it too and libwebrtc switched the track to VP8 (libvpx), a stream H.264 viewers
 * cannot decode (2026-12-09 phones, B1/B2). The output is constrained baseline H.264, which
 * every H.264 viewer decodes.
 *
 * [create] returns null when the phone has no usable software AVC encoder; the caller then
 * keeps the 0.7.x fallback.
 */
internal class GxPlatformSoftwareH264EncoderFactory private constructor(
    private val codecName: String,
    private val yuvColorFormat: Int,
) : VideoEncoderFactory {

    override fun createEncoder(info: VideoCodecInfo): VideoEncoder? {
        if (!info.name.equals("H264", ignoreCase = true)) return null
        return HardwareVideoEncoder(
            MediaCodecWrapperFactoryImpl(),
            codecName,
            VideoCodecMimeType.H264,
            null, // no surface: byte buffers, so no EGL context is shared with a software codec
            yuvColorFormat,
            BASELINE_PARAMS,
            KEY_FRAME_INTERVAL_S,
            0,
            BaseBitrateAdjuster(),
            null,
        )
    }

    override fun getSupportedCodecs(): Array<VideoCodecInfo> =
        arrayOf(VideoCodecInfo(0, "H264", BASELINE_PARAMS))

    override fun toString(): String = "GxPlatformSoftwareH264EncoderFactory($codecName)"

    companion object {
        private const val KEY_FRAME_INTERVAL_S = 3600 // HardwareVideoEncoderFactory's value
        private val BASELINE_PARAMS = mapOf(
            "level-asymmetry-allowed" to "1",
            "packetization-mode" to "1",
            "profile-level-id" to "42e01f",
        )

        /** The factory, or null when there is no software AVC encoder with a byte-buffer color format. */
        fun create(): GxPlatformSoftwareH264EncoderFactory? = try {
            MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
                .asSequence()
                .filter { it.isEncoder && MediaCodecUtils.codecSupportsType(it, VideoCodecMimeType.H264) }
                .filter { MediaCodecUtils.isSoftwareOnly(it) }
                .mapNotNull { ci -> colorFormat(ci)?.let { GxPlatformSoftwareH264EncoderFactory(ci.name, it) } }
                .firstOrNull()
        } catch (_: Throwable) {
            null
        }

        private fun colorFormat(ci: MediaCodecInfo): Int? = try {
            MediaCodecUtils.selectColorFormat(
                MediaCodecUtils.ENCODER_COLOR_FORMATS,
                ci.getCapabilitiesForType(VideoCodecMimeType.H264.mimeType()),
            )
        } catch (_: Throwable) {
            null
        }
    }
}
