import type { AppleAudioConfiguration } from './AudioSession.js';
/** The audio engine state an iOS session policy is chosen for. */
export type AudioEngineConfigurationState = {
    isPlayoutEnabled: boolean;
    isRecordingEnabled: boolean;
    isVoiceProcessingEnabled: boolean;
    preferSpeakerOutput: boolean;
};
/** Per-engine-state AVAudioSession configuration, applied natively without a JS round trip. */
export type IOSAudioSessionPolicy = {
    recording: AppleAudioConfiguration;
    recordingWithoutVoiceProcessing?: AppleAudioConfiguration;
    playout: AppleAudioConfiguration;
    /** Deactivate the session when neither playout nor recording runs. Default true. */
    deactivateOnStop?: boolean;
};
/** The default iOS session for an engine state. */
export declare function getDefaultAppleAudioConfigurationForAudioState(state: AudioEngineConfigurationState): AppleAudioConfiguration;
/**
 * iOS: the AVAudioSession configuration WebRTC applies itself when its audio
 * unit starts (react-native-webrtc 155's built-in audio device module
 * activates and deactivates the session around playout/recording). Called by
 * `registerGlobals()` unless `autoConfigureAudioSession: false`. Returns a
 * cleanup function. No-op on Android.
 *
 * The policy's `recording` entry is the configuration applied; this WebRTC
 * build has one session configuration for its audio unit, so
 * `recordingWithoutVoiceProcessing`, `playout` and `deactivateOnStop` are not
 * applied separately (kept in the type for compatibility).
 */
export declare function setupIOSAudioManagement(preferSpeakerOutput?: boolean, policy?: IOSAudioSessionPolicy): () => void;
//# sourceMappingURL=AudioManager.d.ts.map