// Port of flutter_webrtc's AudioProcessingAdapter / AudioProcessingController
// (Copyright 2024 flutter-webrtc authors, MIT License).
// Modifications Copyright 2026 Gravity Compile. MIT License; see LICENSE.

package com.gravitycompile.gravixrtc.processing

import java.nio.ByteBuffer
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The Gravix capture processing chain, the Flutter SDK's
 * `AudioProcessingController.capturePostProcessing` slot.
 *
 * react-native-webrtc 155's WebRTC build has no capture post-processing slot,
 * so [GxRecorderSeam] feeds this chain from the recorder: each 10 ms frame as
 * int16-scale floats (one band), before WebRTC's own audio processing.
 *
 * [processors] are called in order on WebRTC's record thread (the Gravix chain
 * is one processor: [GxNoiseProcessor], which runs NS -> voice effect -> post-
 * effect room music). The list is copy-on-write: process() never locks, never
 * allocates.
 */
object GravixCaptureProcessing {
  interface Processor {
    fun initialize(sampleRateHz: Int, numChannels: Int)
    fun reset(newRate: Int)
    fun process(numBands: Int, numFrames: Int, buffer: ByteBuffer)
  }

  private val processors = CopyOnWriteArrayList<Processor>()

  @Volatile private var lastRate = 0
  @Volatile private var lastChannels = 0

  fun hasProcessors(): Boolean = processors.isNotEmpty()

  /** Adds [p] once. A processor added after initialize() gets the last known format. */
  @Synchronized
  fun add(p: Processor): Boolean {
    if (processors.contains(p)) return true
    processors.add(p)
    if (lastRate > 0) p.initialize(lastRate, lastChannels)
    return true
  }

  @Synchronized
  fun remove(p: Processor) {
    processors.remove(p)
  }

  fun contains(p: Processor): Boolean = processors.contains(p)

  fun initialize(sampleRateHz: Int, numChannels: Int) {
    lastRate = sampleRateHz
    lastChannels = numChannels
    for (p in processors) p.initialize(sampleRateHz, numChannels)
  }

  fun reset(newRate: Int) {
    lastRate = newRate
    for (p in processors) p.reset(newRate)
  }

  fun process(numBands: Int, numFrames: Int, buffer: ByteBuffer) {
    for (p in processors) p.process(numBands, numFrames, buffer)
  }
}
