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
/** The scenario chosen by {@link gravixUseAudioScenario} (iOS) / latched at setup (Android). */
export declare function currentAudioScenario(): GravixAudioScenario;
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
export declare function gravixUseAudioScenario(scenario: GravixAudioScenario): Promise<void>;
//# sourceMappingURL=audioScenario.d.ts.map