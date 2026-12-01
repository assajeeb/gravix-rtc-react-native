// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

import { Platform } from 'react-native';
import { nativeModuleOrNull } from '../native/module';
import type {
  AppleAudioCategoryOption,
  AppleAudioConfiguration,
} from './AudioSession';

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

const playAndRecordOptions: AppleAudioCategoryOption[] = [
  'mixWithOthers',
  'allowBluetooth',
  'allowBluetoothA2DP',
  'allowAirPlay',
];
const playAndRecordSpeakerOptions: AppleAudioCategoryOption[] = [
  ...playAndRecordOptions,
  'defaultToSpeaker',
];

/** The default iOS session for an engine state. */
export function getDefaultAppleAudioConfigurationForAudioState(
  state: AudioEngineConfigurationState
): AppleAudioConfiguration {
  if (state.isRecordingEnabled) {
    const audioCategoryOptions = state.preferSpeakerOutput
      ? [...playAndRecordSpeakerOptions]
      : [...playAndRecordOptions];
    if (!state.isVoiceProcessingEnabled) {
      // Without Apple voice processing the chat modes play remote audio quieter;
      // the default mode keeps media gain.
      return {
        audioCategory: 'playAndRecord',
        audioCategoryOptions,
        audioMode: 'default',
      };
    }
    return {
      audioCategory: 'playAndRecord',
      audioCategoryOptions,
      audioMode: state.preferSpeakerOutput ? 'videoChat' : 'voiceChat',
    };
  } else if (state.isPlayoutEnabled) {
    return {
      audioCategory: 'playback',
      audioCategoryOptions: ['mixWithOthers'],
      audioMode: 'spokenAudio',
    };
  }
  return {
    audioCategory: 'soloAmbient',
    audioCategoryOptions: [],
    audioMode: 'default',
  };
}

let activeSetupToken: object | undefined;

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
export function setupIOSAudioManagement(
  preferSpeakerOutput = true,
  policy?: IOSAudioSessionPolicy
): () => void {
  if (Platform.OS !== 'ios') return () => {};
  const token = {};
  activeSetupToken = token;
  const recording =
    policy?.recording ??
    getDefaultAppleAudioConfigurationForAudioState({
      isPlayoutEnabled: true,
      isRecordingEnabled: true,
      isVoiceProcessingEnabled: true,
      preferSpeakerOutput,
    });
  nativeModuleOrNull()?.setWebRTCAudioConfiguration(recording as object);
  return () => {
    if (activeSetupToken !== token) return;
    activeSetupToken = undefined;
    nativeModuleOrNull()?.setWebRTCAudioConfiguration(null);
  };
}
