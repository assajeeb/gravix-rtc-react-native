// Copyright 2017 Lyo Kato, 2017-2021 Shiguredo Inc. (flutter_webrtc
// SimulcastVideoEncoderFactoryWrapper). Licensed under the Apache License 2.0;
// see LICENSES/Apache-2.0.txt.
// Modifications Copyright 2026 Gravity Compile, under the Apache License 2.0.

package com.gravitycompile.gravixrtc

import com.oney.WebRTCModule.EglUtils
import com.oney.WebRTCModule.webrtcutils.H264AndSoftwareVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.HardwareVideoEncoderFactory
import org.webrtc.SimulcastVideoEncoderFactory
import org.webrtc.SoftwareVideoEncoderFactory
import org.webrtc.VideoCodecInfo
import org.webrtc.VideoCodecStatus
import org.webrtc.VideoEncoder
import org.webrtc.VideoEncoderFactory
import org.webrtc.VideoFrame
import org.webrtc.WrappedNativeVideoEncoder
import java.util.concurrent.Callable
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * react-native-webrtc's encoder factory with hardware H.264 SIMULCAST.
 *
 * Its own factory hands libwebrtc one hardware encoder, which cannot do simulcast: the camera
 * then goes out as ONE full-size stream in the lowest simulcast slot (server log 2026-12-08:
 * rid "q", declared 180x320, carried 528x960), so viewers never had a small layer. Here H.264
 * goes through libwebrtc's SimulcastVideoEncoderFactory (one hardware encoder per layer, each
 * fed a frame scaled to its layer), like Flutter gravix_rtc / flutter_webrtc.
 *
 * Everything else is unchanged: the same codec list (H.264 high + baseline in hardware, VP8 /
 * VP9 / AV1 in software; VP8 simulcast stays in libvpx). The EGL context is taken lazily, when
 * the WebRTC module first asks, exactly where react-native-webrtc takes it.
 */
internal class GxVideoEncoderFactory : VideoEncoderFactory {
    private val egl: EglBase.Context? by lazy { EglUtils.getRootEglBaseContext() }
    private val stock: VideoEncoderFactory by lazy { H264AndSoftwareVideoEncoderFactory(egl) }
    private val software: VideoEncoderFactory by lazy { SoftwareVideoEncoderFactory() }
    private val h264Simulcast: VideoEncoderFactory by lazy {
        val hardware = StreamEncoderWrapperFactory(HardwareVideoEncoderFactory(egl, false, true))
        // Fallback = hardware again: the software factory has no H.264 and libwebrtc does not
        // accept a null fallback (flutter_webrtc's note on the same adapter).
        SimulcastVideoEncoderFactory(hardware, hardware)
    }

    // Built once: null = single-stream H.264 (stock factory).
    private val simulcastOrNull: VideoEncoderFactory? by lazy {
        val instances = hardwareAvcInstances()
        if (egl == null || instances < MIN_ENCODER_INSTANCES) {
            GxLog.i(TAG, "H.264 path: single stream (egl=${egl != null}, encoder instances=$instances)")
            return@lazy null
        }
        try {
            h264Simulcast.also {
                GxLog.i(TAG, "H.264 path: simulcast (encoder instances=$instances)")
            }
        } catch (t: Throwable) {
            GxLog.w(TAG, "H.264 path: single stream, simulcast adapter unavailable (${t.javaClass.simpleName})")
            null
        }
    }

    override fun createEncoder(info: VideoCodecInfo): VideoEncoder? {
        if (!info.name.equals("H264", ignoreCase = true)) return software.createEncoder(info)
        // SimulcastVideoEncoderFactory.createEncoder never returns null.
        return (simulcastOrNull ?: stock).createEncoder(info)
    }

    override fun getSupportedCodecs(): Array<VideoCodecInfo> = stock.supportedCodecs

    /** Gives each layer's encoder its own thread and a frame scaled to the layer size. */
    private class StreamEncoderWrapperFactory(private val factory: VideoEncoderFactory) : VideoEncoderFactory {
        override fun createEncoder(info: VideoCodecInfo): VideoEncoder? {
            val encoder = factory.createEncoder(info) ?: return null
            if (encoder is WrappedNativeVideoEncoder) return encoder
            return StreamEncoderWrapper(encoder)
        }

        override fun getSupportedCodecs(): Array<VideoCodecInfo> = factory.supportedCodecs
    }

    private class StreamEncoderWrapper(private val encoder: VideoEncoder) : VideoEncoder {
        // One thread per layer encoder, never shut down: libwebrtc's simulcast adapter keeps
        // layer encoders and calls initEncode() again after release() (reconfigure, camera
        // flip, layer pause). The idle thread ends on its own after 30 s and comes back on demand.
        private val executor = ThreadPoolExecutor(1, 1, 30, TimeUnit.SECONDS, LinkedBlockingQueue()) { r ->
            Thread(r, "gravix-h264-layer").apply { isDaemon = true }
        }.apply { allowCoreThreadTimeOut(true) }
        @Volatile private var settings: VideoEncoder.Settings? = null

        private fun <T> onThread(fallback: T, block: () -> T): T = try {
            executor.submit(Callable { block() }).get()
        } catch (_: RejectedExecutionException) {
            fallback
        }

        private fun <T> onThread(block: () -> T): T = executor.submit(Callable { block() }).get()

        private val err = VideoCodecStatus.ERROR

        override fun initEncode(settings: VideoEncoder.Settings, callback: VideoEncoder.Callback?): VideoCodecStatus {
            this.settings = settings
            return onThread(err) { encoder.initEncode(settings, callback) }
        }

        override fun release(): VideoCodecStatus {
            return onThread(err) { encoder.release() }
        }

        override fun encode(frame: VideoFrame, info: VideoEncoder.EncodeInfo?): VideoCodecStatus = onThread(err) {
            val s = settings
            val buffer = frame.buffer
            if (s == null || (buffer.width == s.width && buffer.height == s.height)) {
                encoder.encode(frame, info)
            } else {
                val scaled = buffer.cropAndScale(0, 0, buffer.width, buffer.height, s.width, s.height)
                try {
                    encoder.encode(VideoFrame(scaled, frame.rotation, frame.timestampNs), info)
                } finally {
                    scaled.release()
                }
            }
        }

        override fun setRateAllocation(allocation: VideoEncoder.BitrateAllocation?, frameRate: Int): VideoCodecStatus =
            onThread(err) { encoder.setRateAllocation(allocation, frameRate) }

        override fun setRates(rc: VideoEncoder.RateControlParameters?): VideoCodecStatus =
            onThread(err) { encoder.setRates(rc) }

        override fun getScalingSettings(): VideoEncoder.ScalingSettings = onThread { encoder.scalingSettings }
        override fun getImplementationName(): String = onThread { encoder.implementationName }
        override fun createNative(webrtcEnvRef: Long): Long = onThread { encoder.createNative(webrtcEnvRef) }
        override fun isHardwareEncoder(): Boolean = onThread { encoder.isHardwareEncoder }
        override fun getResolutionBitrateLimits(): Array<VideoEncoder.ResolutionBitrateLimits> =
            onThread { encoder.resolutionBitrateLimits }
        override fun getEncoderInfo(): VideoEncoder.EncoderInfo = onThread { encoder.encoderInfo }
    }

    companion object {
        private const val TAG = "GravixVideo"

        /** Hardware H.264 encoder instances needed for simulcast: 3 layers + headroom. */
        private const val MIN_ENCODER_INSTANCES = 4

        /** maxSupportedInstances of the first hardware video/avc encoder; 0 = none / unknown. */
        private fun hardwareAvcInstances(): Int = try {
            val mime = "video/avc"
            android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS).codecInfos
                .firstOrNull { ci ->
                    ci.isEncoder && ci.supportedTypes.any { it.equals(mime, ignoreCase = true) } &&
                        if (android.os.Build.VERSION.SDK_INT >= 29) ci.isHardwareAccelerated
                        else !ci.name.lowercase().let { it.startsWith("omx.google.") || it.startsWith("c2.android.") }
                }
                ?.getCapabilitiesForType(mime)?.maxSupportedInstances ?: 0
        } catch (_: Throwable) {
            0
        }

        /** react-native-webrtc's own decoders, EGL context taken when the module first asks. */
        fun decoders(): org.webrtc.VideoDecoderFactory = object : org.webrtc.VideoDecoderFactory {
            private val inner by lazy {
                val egl = EglUtils.getRootEglBaseContext()
                if (egl != null) {
                    com.oney.WebRTCModule.webrtcutils.H264AndSoftwareVideoDecoderFactory(egl)
                } else {
                    org.webrtc.SoftwareVideoDecoderFactory()
                }
            }
            override fun createDecoder(info: VideoCodecInfo): org.webrtc.VideoDecoder? = inner.createDecoder(info)
            override fun getSupportedCodecs(): Array<VideoCodecInfo> = inner.supportedCodecs
        }

        /** True when the app runs the WebRTC build that has the simulcast adapter (not jitsi). */
        fun available(): Boolean = try {
            Class.forName("org.webrtc.SimulcastVideoEncoderFactory")
            true
        } catch (_: Throwable) {
            false
        }
    }
}
