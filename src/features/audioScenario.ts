// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { androidAudioFor } from '../android/bindings';
import { unsupportedAsync } from '../unsupported';
import { iosFeature } from '../ios/iosAudio';

/**
 * Audio scenario (Flutter `GravixAudioScenario`, Agora parity): `chatRoom`
 * tunes the audio device module and echo canceller for voice rooms with gifts
 * and music. Native-only. Basic routing/mode is `AudioSession.configureAudio`.
 *
 * iOS: as in Flutter, the scenario does not change the audio session (that is
 * `AudioSession.configureAudio`); it is recorded so noise suppression runs
 * without its AGC under `chatRoom` (Agora ChatRoom parity).
 */
export type GravixAudioScenario = 'standard' | 'chatRoom';

let current: GravixAudioScenario = 'standard';

/** The scenario chosen by {@link gravixUseAudioScenario} (iOS) / latched at setup (Android). */
export function currentAudioScenario(): GravixAudioScenario {
  return current;
}

/**
 * Android: the scenario is latched when the audio device module is built,
 * natively in `Application.onCreate`:
 * `GravixRtc.setup(this, audioScenario = "chatRoom")` (like Flutter's
 * `WebRTC.initialize`). This call checks it: it resolves when the module
 * runs [scenario] and rejects otherwise (a rebuild at run time would drop a
 * live capture).
 *
 * iOS: records the scenario (no session change).
 */
export async function gravixUseAudioScenario(
  scenario: GravixAudioScenario
): Promise<void> {
  const b = androidAudioFor('audioScenario');
  if (b) {
    const caps = (await b.call('capabilities')) as {
      audioScenario?: string;
    } | null;
    const active = caps?.audioScenario ?? 'standard';
    if (active !== scenario) {
      throw new Error(
        `audioScenario: the audio device module runs "${active}"; set ` +
          `GravixRtc.setup(context, audioScenario = "${scenario}") in Application.onCreate`
      );
    }
    current = scenario;
    return;
  }
  if (iosFeature('audioScenario')) {
    current = scenario;
    return;
  }
  return unsupportedAsync('audioScenario', 'use');
}
