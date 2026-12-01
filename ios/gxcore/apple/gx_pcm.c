/* Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE. */
/* See include/gx_pcm.h. */
#include "include/gx_pcm.h"

static inline int16_t gx_sat16(float v) {
  if (!(v == v)) return 0; /* NaN */
  if (v >= 32767.0f) return 32767;
  if (v <= -32768.0f) return -32768;
  return (int16_t)(v >= 0.0f ? v + 0.5f : v - 0.5f);
}

void gx_pcm_s16_to_f32(const int16_t *src, float *dst, int32_t n) {
  for (int32_t i = 0; i < n; i++) dst[i] = (float)src[i];
}

void gx_pcm_f32_to_s16(const float *src, int16_t *dst, int32_t n) {
  for (int32_t i = 0; i < n; i++) dst[i] = gx_sat16(src[i]);
}

int gx_pcm_run_chain(int16_t *pcm, float *scratch, int32_t frames, int32_t rate, gx_pcm_chain_fn fn) {
  if (fn == 0 || pcm == 0 || scratch == 0 || frames <= 0 || frames > GX_PCM_MAX_FRAMES || rate <= 0) return 0;
  gx_pcm_s16_to_f32(pcm, scratch, frames);
  fn(scratch, frames, rate);
  gx_pcm_f32_to_s16(scratch, pcm, frames);
  return 1;
}

void gx_pcm_mix_into_s16(int16_t *pcm, const float *src, int32_t n) {
  for (int32_t i = 0; i < n; i++) pcm[i] = gx_sat16((float)pcm[i] + src[i]);
}
