/* Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE. */
/* GxAudioDevice's thread-shared control state, as plain C so the host tests
 * (ios/tests/host/gx_adm_state_test.c, also under ThreadSanitizer) compile the
 * same code the device runs. Header-only; nothing here runs on the real-time IO
 * threads, which read only the gIo atomics in GxAudioDevice.m.
 *
 *  - gx_control_t: the control mutex (recursive) plus the owner token. Every
 *    lifecycle call (initialize / terminate / init+start+stop playout and
 *    recording) and every block that hops to the audio device thread runs inside
 *    the mutex, after re-checking the owner there.
 *
 *  THE TAKEOVER RULE. A second react-native-webrtc factory (RN reload, a second
 *  RN host) calls from its own WebRTC thread, possibly while the first factory
 *  still runs. The device follows the newest factory:
 *   1. Adopting an owner (initialize) and clearing it (terminate) happen only
 *      with the control mutex held; each bumps the generation.
 *   2. Every control call enters through gx_control_enter: it takes the mutex
 *      and only then checks the owner. A call from an older factory (foreign:
 *      an owner exists and it is another thread) releases the mutex and is a
 *      no-op; it can never interleave with the takeover, because the takeover
 *      holds the same mutex while it stops the old unit and adopts the new
 *      delegate. So: no double unit stop, no unit started after the takeover
 *      against the new factory's blocks, no terminate of the new factory by the
 *      old one.
 *   3. A block queued for the device thread (session events, mute close, retry)
 *      captures the generation when queued and runs only if the owner and the
 *      generation are unchanged when it gets the mutex (a terminate +
 *      initialize in between, or a recycled pthread_t, drops it).
 *   4. The mutex is never taken on the IO threads, nor by setCaptureClosed /
 *      recorderState (any thread); lock order is control mutex, then the
 *      delegate lock. Held across a delegate dispatchSync only on the owner
 *      thread (WebRTC runs that block inline there).
 *
 *  - gx_gate: mute releases the mic. OPEN (input allowed), CLOSED (a mute), or
 *    CLOSED_UNTIL_STOP (the muted publication ended: stays closed while WebRTC
 *    still records, opens when recording stops). The gate survives a WebRTC
 *    recording stop / start, so a muted mic republished after a reconnect never
 *    opens the input (no mic-indicator flash). */
#ifndef GX_ADM_STATE_H
#define GX_ADM_STATE_H

#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* ---- owner token ---------------------------------------------------------- */

typedef struct {
  pthread_mutex_t mu;          /* recursive: control helpers may nest */
  _Atomic uintptr_t owner;     /* owning WebRTC thread token, 0 = not initialised */
  _Atomic uint32_t gen;        /* bumped on every adopt / clear */
} gx_control_t;

static inline void gx_control_init(gx_control_t *c) {
  pthread_mutexattr_t a;
  pthread_mutexattr_init(&a);
  pthread_mutexattr_settype(&a, PTHREAD_MUTEX_RECURSIVE);
  pthread_mutex_init(&c->mu, &a);
  pthread_mutexattr_destroy(&a);
  atomic_init(&c->owner, 0);
  atomic_init(&c->gen, 0);
}

/* The caller's thread token (never 0). */
static inline uintptr_t gx_thread_token(void) { return (uintptr_t)pthread_self(); }

/* Lock-free reads (any thread). */
static inline int gx_owner_is(gx_control_t *c, uintptr_t me) {
  return me != 0 && atomic_load_explicit(&c->owner, memory_order_acquire) == me;
}
static inline int gx_owner_is_foreign(gx_control_t *c, uintptr_t me) {
  uintptr_t o = atomic_load_explicit(&c->owner, memory_order_acquire);
  return o != 0 && o != me;
}
static inline int gx_owner_any(gx_control_t *c) {
  return atomic_load_explicit(&c->owner, memory_order_acquire) != 0;
}
static inline uint32_t gx_owner_gen(gx_control_t *c) {
  return atomic_load_explicit(&c->gen, memory_order_acquire);
}

/* Mutex held: adopt `me` as the owner / drop the owner. Return the new generation. */
static inline uint32_t gx_owner_adopt(gx_control_t *c, uintptr_t me) {
  uint32_t g = atomic_fetch_add_explicit(&c->gen, 1, memory_order_acq_rel) + 1;
  atomic_store_explicit(&c->owner, me, memory_order_release);
  return g;
}
static inline uint32_t gx_owner_clear(gx_control_t *c) {
  uint32_t g = atomic_fetch_add_explicit(&c->gen, 1, memory_order_acq_rel) + 1;
  atomic_store_explicit(&c->owner, 0, memory_order_release);
  return g;
}

/* Lifecycle entry: 1 = mutex held, the caller is the owner or no owner exists
 * (call gx_control_leave when done); 0 = an older factory's call, mutex not held. */
static inline int gx_control_enter(gx_control_t *c, uintptr_t me) {
  pthread_mutex_lock(&c->mu);
  if (gx_owner_is_foreign(c, me)) {
    pthread_mutex_unlock(&c->mu);
    return 0;
  }
  return 1;
}
/* Device-thread block entry: 1 = mutex held and `me` still owns at `gen`. */
static inline int gx_control_enter_gen(gx_control_t *c, uintptr_t me, uint32_t gen) {
  pthread_mutex_lock(&c->mu);
  if (!gx_owner_is(c, me) || gx_owner_gen(c) != gen) {
    pthread_mutex_unlock(&c->mu);
    return 0;
  }
  return 1;
}
/* Unconditional (initialize: decides takeover itself). */
static inline void gx_control_lock(gx_control_t *c) { pthread_mutex_lock(&c->mu); }
static inline void gx_control_leave(gx_control_t *c) { pthread_mutex_unlock(&c->mu); }

/* ---- capture gate (mute releases the mic) --------------------------------- */

enum { GX_GATE_OPEN = 0, GX_GATE_CLOSED = 1, GX_GATE_CLOSED_UNTIL_STOP = 2 };

/* A mute (1) / unmute or fresh unmuted publish (0). Returns whether the gate was
 * closed before (either closed state). */
static inline int gx_gate_set_closed(_Atomic int32_t *g, int closed) {
  return atomic_exchange_explicit(g, closed ? GX_GATE_CLOSED : GX_GATE_OPEN, memory_order_acq_rel) != GX_GATE_OPEN;
}
/* The muted publication ended (final unpublish, room left, JS reload): CLOSED ->
 * CLOSED_UNTIL_STOP. Returns 1 when the gate was CLOSED. */
static inline int gx_gate_release_on_stop(_Atomic int32_t *g) {
  int32_t e = GX_GATE_CLOSED;
  return atomic_compare_exchange_strong_explicit(g, &e, GX_GATE_CLOSED_UNTIL_STOP, memory_order_acq_rel,
                                                 memory_order_acquire);
}
/* Device thread: WebRTC records nothing (stopRecording, or found idle):
 * CLOSED_UNTIL_STOP -> OPEN; a plain CLOSED (a mute) survives. Returns 1 when it opened. */
static inline int gx_gate_recording_stopped(_Atomic int32_t *g) {
  int32_t e = GX_GATE_CLOSED_UNTIL_STOP;
  return atomic_compare_exchange_strong_explicit(g, &e, GX_GATE_OPEN, memory_order_acq_rel, memory_order_acquire);
}
/* A new factory / terminate: no JS mute state survives. */
static inline void gx_gate_reset(_Atomic int32_t *g) { atomic_store_explicit(g, GX_GATE_OPEN, memory_order_release); }
static inline int gx_gate_closed(_Atomic int32_t *g) {
  return atomic_load_explicit(g, memory_order_acquire) != GX_GATE_OPEN;
}

#ifdef __cplusplus
}
#endif

#endif /* GX_ADM_STATE_H */
