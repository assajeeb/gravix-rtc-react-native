// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

package org.webrtc.audio

import java.lang.reflect.Field
import java.lang.reflect.Method

/**
 * Compare-and-set of an object field another thread also writes (recordable room audio,
 * 0.6.3: WebRtcAudioTrack.audioTrack, which WebRTC's stopPlayout nulls). Atomic through
 * sun.misc.Unsafe where the runtime has it (ART does); else a check-then-set (a window of a
 * few instructions against the other writer). Compares by reference.
 */
internal class GxFieldCas(private val field: Field) {
  init {
    field.isAccessible = true
  }

  private class UnsafeCas(val instance: Any, val cas: Method, val offset: Long)

  private val unsafe: UnsafeCas? = try {
    val c = Class.forName("sun.misc.Unsafe")
    val f = c.getDeclaredField("theUnsafe").apply { isAccessible = true }
    val instance = f.get(null)!!
    val offset = c.getMethod("objectFieldOffset", Field::class.java).invoke(instance, field) as Long
    val cas = c.getMethod(
      "compareAndSwapObject",
      Any::class.java, Long::class.javaPrimitiveType, Any::class.java, Any::class.java,
    )
    UnsafeCas(instance, cas, offset)
  } catch (_: Throwable) {
    null
  }

  /** Whether the atomic path is in use (tests / logs). */
  val isAtomic: Boolean get() = unsafe != null

  fun compareAndSet(target: Any, expect: Any?, update: Any?): Boolean {
    val u = unsafe
    if (u != null) {
      try {
        return u.cas.invoke(u.instance, target, u.offset, expect, update) as Boolean
      } catch (_: Throwable) {
        // fall through to the plain path
      }
    }
    synchronized(this) {
      if (field.get(target) !== expect) return false
      field.set(target, update)
      return true
    }
  }
}
