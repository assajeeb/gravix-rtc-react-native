// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

import { Platform } from 'react-native';
import { nativeModule } from '../native/module';
import { setDefaultRemoteVolume } from './remoteVolume';
import { gravixRecordableAudio } from './recordableAudio';

/** Android playback/routing configuration; see {@link AndroidAudioTypePresets}. */
export type AndroidAudioTypeOptions = {
  /** Whether the SDK requests audio focus. Default true. */
  manageAudioFocus?: boolean;
  audioMode?:
    'normal' | 'callScreening' | 'inCall' | 'inCommunication' | 'ringtone';
  audioFocusMode?:
    | 'gain'
    | 'gainTransient'
    | 'gainTransientExclusive'
    | 'gainTransientMayDuck';
  audioAttributesUsageType?:
    | 'alarm'
    | 'assistanceAccessibility'
    | 'assistanceNavigationGuidance'
    | 'assistanceSonification'
    | 'assistant'
    | 'game'
    | 'media'
    | 'notification'
    | 'notificationEvent'
    | 'notificationRingtone'
    | 'unknown'
    | 'voiceCommunication'
    | 'voiceCommunicationSignalling';
  audioAttributesContentType?:
    'movie' | 'music' | 'sonification' | 'speech' | 'unknown';
  audioStreamType?:
    | 'accessibility'
    | 'alarm'
    | 'dtmf'
    | 'music'
    | 'notification'
    | 'ring'
    | 'system'
    | 'voiceCall';
  /** Route audio even in `normal` mode (normally left to the system). */
  forceHandleAudioRouting?: boolean;
};

export type AndroidAudioOutput =
  'speaker' | 'earpiece' | 'headset' | 'bluetooth';

export type AudioConfiguration = {
  android?: {
    /** Output preference order when several are connected. Default bluetooth, headset, speaker, earpiece. */
    preferredOutputList?: AndroidAudioOutput[];
    audioTypeOptions?: AndroidAudioTypeOptions;
  };
  ios?: {
    /** Default output while publishing. Default 'speaker'. */
    defaultOutput?: 'speaker' | 'earpiece';
  };
};

export const AndroidAudioTypePresets: {
  /** Calls / voice rooms where the user publishes the mic (MODE_IN_COMMUNICATION, AEC on). */
  communication: AndroidAudioTypeOptions;
  /** Listener-only / live viewers (MODE_NORMAL, media volume). */
  media: AndroidAudioTypeOptions;
} = {
  communication: {
    manageAudioFocus: true,
    audioMode: 'inCommunication',
    audioFocusMode: 'gain',
    audioStreamType: 'voiceCall',
    audioAttributesUsageType: 'voiceCommunication',
    audioAttributesContentType: 'speech',
  },
  media: {
    manageAudioFocus: true,
    audioMode: 'normal',
    audioFocusMode: 'gain',
    audioStreamType: 'music',
    audioAttributesUsageType: 'media',
    audioAttributesContentType: 'unknown',
  },
};

export type AppleAudioMode =
  | 'default'
  | 'gameChat'
  | 'measurement'
  | 'moviePlayback'
  | 'spokenAudio'
  | 'videoChat'
  | 'videoRecording'
  | 'voiceChat'
  | 'voicePrompt';

export type AppleAudioCategory =
  | 'ambient'
  | 'soloAmbient'
  | 'playback'
  | 'record'
  | 'playAndRecord'
  | 'multiRoute';

export type AppleAudioCategoryOption =
  | 'mixWithOthers'
  | 'duckOthers'
  | 'interruptSpokenAudioAndMixWithOthers'
  | 'allowBluetooth'
  | 'allowBluetoothA2DP'
  | 'allowAirPlay'
  | 'defaultToSpeaker'
  | 'overrideMutedMicrophoneInterruption';

export type AppleAudioConfiguration = {
  audioCategory?: AppleAudioCategory;
  audioCategoryOptions?: AppleAudioCategoryOption[];
  audioMode?: AppleAudioMode;
};

/** iOS outputs: 'default' (system route) and 'force_speaker'. Android: see {@link AndroidAudioOutput}. */
export type AudioOutputId = AndroidAudioOutput | 'default' | 'force_speaker';

/**
 * The platform audio session: Android audio mode / focus / output routing
 * (AudioSwitch) and the iOS AVAudioSession.
 *
 * Typical use: `configureAudio` once, `startAudioSession()` before
 * `room.connect`, `stopAudioSession()` after `room.disconnect()`.
 */
export default class AudioSession {
  static configureAudio = async (config: AudioConfiguration): Promise<void> => {
    await nativeModule().configureAudio(config as object);
    // recordable room audio on: its profile stays over the app's audio type
    if (config.android?.audioTypeOptions) await gravixRecordableAudio.reapply();
  };

  static startAudioSession = async (): Promise<void> => {
    await nativeModule().startAudioSession();
  };

  static stopAudioSession = async (): Promise<void> => {
    await nativeModule().stopAudioSession();
  };

  /**
   * Volume for remote audio tracks subscribed after this call (0..10, 1 =
   * unchanged). Applied per track by `registerGlobals()`'s room hook.
   */
  static setDefaultRemoteAudioTrackVolume = async (
    volume: number
  ): Promise<void> => {
    setDefaultRemoteVolume(volume);
  };

  static getAudioOutputs = async (): Promise<AudioOutputId[]> => {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return [];
    return (await nativeModule().getAudioOutputs()) as AudioOutputId[];
  };

  static selectAudioOutput = async (deviceId: AudioOutputId): Promise<void> => {
    await nativeModule().selectAudioOutput(deviceId);
  };

  /**
   * Speakerphone on/off, the common case of {@link selectAudioOutput}
   * (Flutter: `GravixRoomService.setSpeakerphoneOn`). Off picks the earpiece on
   * Android and the system route (receiver, or a connected headset) on iOS.
   */
  static setSpeakerphoneOn = async (on: boolean): Promise<void> => {
    if (Platform.OS === 'ios') {
      await AudioSession.selectAudioOutput(on ? 'force_speaker' : 'default');
    } else if (Platform.OS === 'android') {
      await AudioSession.selectAudioOutput(on ? 'speaker' : 'earpiece');
    }
  };

  /** iOS: opens the system route picker (AirPlay / Bluetooth). No-op elsewhere. */
  static showAudioRoutePicker = async (): Promise<void> => {
    if (Platform.OS === 'ios') await nativeModule().showAudioRoutePicker();
  };

  /** iOS: sets the AVAudioSession category / options / mode. No-op elsewhere. */
  static setAppleAudioConfiguration = async (
    config: AppleAudioConfiguration
  ): Promise<void> => {
    if (Platform.OS === 'ios')
      await nativeModule().setAppleAudioConfiguration(config as object);
  };
}
