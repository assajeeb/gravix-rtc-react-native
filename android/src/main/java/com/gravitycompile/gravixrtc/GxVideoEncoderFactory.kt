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
        // 0.8.0: fallback = Android's software H.264 encoder. Up to 0.7.x it was the hardware
        // encoder again (libwebrtc's software factory has no H.264 and the adapter does not take
        // a null fallback): a layer the hardware refused was refused twice and libwebrtc then
        // switched the track to VP8, which H.264 viewers cannot decode (2026-12-09 B1/B2).
        // The software encoder runs through libwebrtc's HardwareVideoEncoder class: its wrapper
        // reports software (libwebrtc's CPU adaptation for a software encoder applies), and a
        // build where that package-private constructor differs falls back to the hardware
        // encoder instead of throwing into native code (REVIEW2 RN-2, RN-4).
        // It does NOT rescue an odd layer size: that class has the same 2x2 check. It covers the
        // other hardware failures (instance limit, a codec that fails to configure or start).
        val fallback = simulcastFallback(hardware) {
            org.webrtc.GxPlatformSoftwareH264EncoderFactory.create()?.let {
                GuardedEncoderFactory(StreamEncoderWrapperFactory(it, hardware = false), hardware)
            }
        }
        GxLog.i(TAG, "H.264 simulcast fallback encoder: ${if (fallback === hardware) "hardware (0.7.x)" else "platform software"}")
        SimulcastVideoEncoderFactory(hardware, fallback)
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

        /**
         * 0.8.0 rollback switch for the H.264 software decoder fallback ([decoders]); set by
         * `GravixRtc.setup(h264DecoderFallback = ...)`. Read when a decoder is created, so it
         * applies to receive streams created after the change.
         */
        @Volatile
        @JvmStatic
        var h264DecoderFallback: Boolean = true

        /**
         * react-native-webrtc's own decoders, EGL context taken when the module first asks,
         * plus (0.8.0) a software fallback for H.264.
         *
         * react-native-webrtc decodes H.264 in hardware only (its software side is VP8 / VP9 /
         * AV1; libwebrtc here has no built-in H.264 decoder). The hardware decoder re-inits its
         * MediaCodec on every resolution change, i.e. on every 540p <-> 180p simulcast switch
         * (three inits in 6 s seen in a viewer logcat, 2026-12-09), and a failed re-init asks
         * libwebrtc for a software fallback. With no fallback decoder that receive stream never
         * decodes again: frozen or black video until a resubscribe or rejoin. libwebrtc's
         * VideoDecoderFallback switches to Android's software AVC MediaCodec instead
         * (PlatformSoftwareVideoDecoderFactory, the same pairing as libwebrtc's own
         * DefaultVideoDecoderFactory). The hardware decoder stays primary, so a healthy phone
         * never leaves it.
         */
        fun decoders(): org.webrtc.VideoDecoderFactory {
            val egl by lazy { EglUtils.getRootEglBaseContext() }
            return H264FallbackDecoderFactory(
                inner = {
                    val ctx = egl
                    if (ctx != null) {
                        com.oney.WebRTCModule.webrtcutils.H264AndSoftwareVideoDecoderFactory(ctx)
                    } else {
                        org.webrtc.SoftwareVideoDecoderFactory()
                    }
                },
                // null = this WebRTC build lacks the class (never expected on webrtc-sdk, the
                // only build this factory is installed on): H.264 stays hardware-only.
                software = {
                    try {
                        org.webrtc.PlatformSoftwareVideoDecoderFactory(egl)
                    } catch (t: Throwable) {
                        GxLog.w(TAG, "H.264 decode: no software fallback (${t.javaClass.simpleName})")
                        null
                    }
                },
            )
        }

        /**
         * Pairs [primary] with a software decoder from [software] for [info]. Either one alone
         * when the other is missing (no hardware decoder for this profile: software only; no
         * platform software AVC decoder: hardware only, the 0.7.x behaviour). @VisibleForTesting
         */
        internal fun withSoftwareFallback(
            primary: org.webrtc.VideoDecoder?,
            info: VideoCodecInfo,
            software: (VideoCodecInfo) -> org.webrtc.VideoDecoder?,
        ): org.webrtc.VideoDecoder? {
            val fallback = try {
                software(info)
            } catch (t: Throwable) {
                GxLog.w(TAG, "H.264 decode: software decoder unavailable (${t.javaClass.simpleName})")
                null
            } ?: return primary
            if (primary == null) return fallback
            return try {
                // libwebrtc's argument order: (fallback, primary).
                org.webrtc.VideoDecoderFallback(fallback, primary)
            } catch (t: Throwable) {
                GxLog.w(TAG, "H.264 decode: fallback wrapper unavailable (${t.javaClass.simpleName})")
                primary
            }
        }

        /**
         * 0.8.0: every H.264 simulcast layer encoder gets an even size (rollback switch; set by
         * `GravixRtc.setup(h264EvenLayers = ...)`). HardwareVideoEncoder advertises a 2-pixel
         * alignment for the top layer only, so libwebrtc could hand a lower layer an odd size
         * (e.g. 135x240 when a camera flip changed the scale factors before the new camera's
         * first frame). initEncode then fails with "MediaCodec requires 2x2 alignment" and the
         * track ends up on VP8 (2026-12-09 B1/B2). With this on, the layer wrapper rounds an odd
         * size down to even and scales frames to it (at most 1 px off; the picture is not
         * cropped). Read at each layer (re)init.
         */
        @Volatile
        @JvmStatic
        var h264EvenLayers: Boolean = true

        /**
         * Opt-in (default off until a phone A/B): the layer wrapper also tells libwebrtc to align
         * ALL simulcast layers (EncoderInfo applyAlignmentToAllSimulcastLayers). libwebrtc then
         * re-picks the scale factors and may align the source frame, which changes layer sizes
         * on every phone, also ones that work today; [h264EvenLayers] alone already guarantees
         * even sizes. Needs [h264EvenLayers].
         */
        @Volatile
        @JvmStatic
        var h264AlignAllLayersInfo: Boolean = false

        /**
         * Test switch (debug example `--es h264HwFail N`, `GravixRtc.failH264HardwareInitsForTesting`):
         * the next N HARDWARE layer inits return ERROR without touching the codec, a non-size
         * failure that makes libwebrtc's per-layer wrapper use the software fallback. 0 = off.
         */
        internal val debugHardwareInitFailures = java.util.concurrent.atomic.AtomicInteger(0)

        /**
         * 0.8.0: Android's software H.264 encoder is the simulcast adapter's fallback (rollback
         * switch; `GravixRtc.setup(h264SoftwareEncoderFallback = ...)`). Read when the H.264
         * simulcast factory is first built (once per app process).
         */
        @Volatile
        @JvmStatic
        var h264SoftwareEncoderFallback: Boolean = true

        /** [s] with width and height rounded down to even (min 2); [s] itself when already even. */
        internal fun evenSettings(s: VideoEncoder.Settings): VideoEncoder.Settings {
            if (s.width % 2 == 0 && s.height % 2 == 0) return s
            return VideoEncoder.Settings(
                s.numberOfCores,
                (s.width and 1.inv()).coerceAtLeast(2),
                (s.height and 1.inv()).coerceAtLeast(2),
                s.startBitrate,
                s.maxFramerate,
                s.numberOfSimulcastStreams,
                s.automaticResizeOn,
                s.capabilities,
            )
        }

        /**
         * The simulcast adapter's fallback factory: [software] (Android's software H.264 encoder)
         * when on and available, else [hardware] (the 0.7.x pairing). @VisibleForTesting
         */
        internal fun simulcastFallback(
            hardware: VideoEncoderFactory,
            software: () -> VideoEncoderFactory?,
        ): VideoEncoderFactory {
            if (!h264SoftwareEncoderFallback) return hardware
            return try {
                software()
            } catch (t: Throwable) {
                GxLog.w(TAG, "H.264 encode: no software fallback (${t.javaClass.simpleName})")
                null
            } ?: hardware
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

/**
 * [inner] decoders, with H.264 paired with a [software] decoder behind libwebrtc's
 * VideoDecoderFallback while [GxVideoEncoderFactory.h264DecoderFallback] is on. Both factories
 * are built on first use (the EGL context exists only once react-native-webrtc has started).
 */
internal class H264FallbackDecoderFactory(
    inner: () -> org.webrtc.VideoDecoderFactory,
    software: () -> org.webrtc.VideoDecoderFactory?,
) : org.webrtc.VideoDecoderFactory {
    private val inner by lazy(inner)
    private val software by lazy(software)

    override fun createDecoder(info: VideoCodecInfo): org.webrtc.VideoDecoder? {
        val primary = inner.createDecoder(info)
        if (!GxVideoEncoderFactory.h264DecoderFallback || !info.name.equals("H264", ignoreCase = true)) {
            return primary
        }
        return GxVideoEncoderFactory.withSoftwareFallback(primary, info) { software?.createDecoder(it) }
    }

    override fun getSupportedCodecs(): Array<VideoCodecInfo> = inner.supportedCodecs
}

/** Gives each layer's encoder its own thread and a frame scaled to the layer size. */
internal class StreamEncoderWrapperFactory(
    private val factory: VideoEncoderFactory,
    /** false = the wrapped encoders are software (reported to libwebrtc as such). */
    private val hardware: Boolean = true,
) : VideoEncoderFactory {
    override fun createEncoder(info: VideoCodecInfo): VideoEncoder? {
        val encoder = factory.createEncoder(info) ?: return null
        if (encoder is WrappedNativeVideoEncoder) return encoder
        return StreamEncoderWrapper(encoder, hardware)
    }

    override fun getSupportedCodecs(): Array<VideoCodecInfo> = factory.supportedCodecs
}

internal class StreamEncoderWrapper(
    private val encoder: VideoEncoder,
    private val hardware: Boolean = true,
) : VideoEncoder {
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
        val s = if (GxVideoEncoderFactory.h264EvenLayers) GxVideoEncoderFactory.evenSettings(settings) else settings
        if (s !== settings) {
            GxLog.w(TAG, "H.264 layer ${settings.width}x${settings.height} is odd: encoding ${s.width}x${s.height}")
        }
        this.settings = s
        if (hardware && GxVideoEncoderFactory.debugHardwareInitFailures.getAndUpdate { if (it > 0) it - 1 else 0 } > 0) {
            GxLog.w(TAG, "H.264 layer ${s.width}x${s.height}: hardware init failed on purpose (test switch)")
            return VideoCodecStatus.ERROR
        }
        val status = onThread(err) { encoder.initEncode(s, callback) }
        if (status != VideoCodecStatus.OK) {
            GxLog.e(TAG, "H.264 layer encoder ${s.width}x${s.height} init failed: $status")
        }
        return status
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
    override fun isHardwareEncoder(): Boolean = hardware && onThread { encoder.isHardwareEncoder }
    override fun getResolutionBitrateLimits(): Array<VideoEncoder.ResolutionBitrateLimits> =
        onThread { encoder.resolutionBitrateLimits }
    override fun getEncoderInfo(): VideoEncoder.EncoderInfo {
        val info = onThread { encoder.encoderInfo }
        if (!GxVideoEncoderFactory.h264EvenLayers || !GxVideoEncoderFactory.h264AlignAllLayersInfo ||
            info.applyAlignmentToAllSimulcastLayers
        ) {
            return info
        }
        // libwebrtc then picks scale factors that give every layer a size divisible by this
        return VideoEncoder.EncoderInfo(maxOf(2, info.requestedResolutionAlignment), true)
    }

    private companion object {
        const val TAG = "GravixVideo"
    }
}

/**
 * [primary]'s encoder, or [orElse]'s when [primary] returns none or throws anything (a
 * LinkageError from a WebRTC build whose package-private classes differ included). Called from
 * native code, where a Java exception would crash the publish.
 */
internal class GuardedEncoderFactory(
    private val primary: VideoEncoderFactory,
    private val orElse: VideoEncoderFactory,
) : VideoEncoderFactory {
    override fun createEncoder(info: VideoCodecInfo): VideoEncoder? {
        val e = try {
            primary.createEncoder(info)
        } catch (t: Throwable) {
            GxLog.w(TAG, "H.264 software fallback encoder unavailable (${t.javaClass.simpleName}): hardware")
            null
        }
        return e ?: orElse.createEncoder(info)
    }

    private companion object {
        const val TAG = "GravixVideo"
    }
    override fun getSupportedCodecs(): Array<VideoCodecInfo> = primary.supportedCodecs
}
