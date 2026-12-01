/* Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE. */
/* PCM glue for the Gravix iOS audio device (GxAudioDevice): WebRTC's
 * RTCAudioDevice exchanges 16-bit mono PCM, the Gravix chain (gx_ns -> gx_fx ->
 * gx_music_post) works on int16-scale floats. Real-time safe: no allocation,
 * no locks; any block size up to GX_PCM_MAX_FRAMES (the IO buffer, not 10 ms). */
#ifndef GX_PCM_H
#define GX_PCM_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/* Largest block processed (gx_fx's limit); larger blocks pass untouched. */
#define GX_PCM_MAX_FRAMES 4096

/* In place on int16-scale floats, mono, `frames` at `rate`. */
typedef void (*gx_pcm_chain_fn)(float *samples, int32_t frames, int32_t rate);

/* int16 -> int16-scale float. */
void gx_pcm_s16_to_f32(const int16_t *src, float *dst, int32_t n);
/* int16-scale float -> int16, rounded, saturated; NaN -> 0. */
void gx_pcm_f32_to_s16(const float *src, int16_t *dst, int32_t n);
/* Runs `fn` on `pcm` in place through `scratch` (>= frames floats).
 * Returns 1 when processed, 0 when passed through (no fn, frames <= 0,
 * frames > GX_PCM_MAX_FRAMES or rate <= 0). */
int gx_pcm_run_chain(int16_t *pcm, float *scratch, int32_t frames, int32_t rate, gx_pcm_chain_fn fn);
/* pcm[i] = sat(pcm[i] + src[i]) (src int16-scale floats). */
void gx_pcm_mix_into_s16(int16_t *pcm, const float *src, int32_t n);

#ifdef __cplusplus
}
#endif
#endif
