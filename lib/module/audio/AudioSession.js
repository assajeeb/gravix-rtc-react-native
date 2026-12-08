"use strict";

// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

import { Platform } from 'react-native';
import { nativeModule } from "../native/module.js";
import { setDefaultRemoteVolume } from "./remoteVolume.js";
import { gravixRecordableAudio } from "./recordableAudio.js";

/** Android playback/routing configuration; see {@link AndroidAudioTypePresets}. */

export const AndroidAudioTypePresets = {
  communication: {
    manageAudioFocus: true,
    audioMode: 'inCommunication',
    audioFocusMode: 'gain',
    audioStreamType: 'voiceCall',
    audioAttributesUsageType: 'voiceCommunication',
    audioAttributesContentType: 'speech'
  },
  media: {
    manageAudioFocus: true,
    audioMode: 'normal',
    audioFocusMode: 'gain',
    audioStreamType: 'music',
    audioAttributesUsageType: 'media',
    audioAttributesContentType: 'unknown'
  }
};

/** iOS outputs: 'default' (system route) and 'force_speaker'. Android: see {@link AndroidAudioOutput}. */

/**
 * The platform audio session: Android audio mode / focus / output routing
 * (AudioSwitch) and the iOS AVAudioSession.
 *
 * Typical use: `configureAudio` once, `startAudioSession()` before
 * `room.connect`, `stopAudioSession()` after `room.disconnect()`.
 */
export default class AudioSession {
  static configureAudio = async config => {
    await nativeModule().configureAudio(config);
    // recordable room audio on: its profile stays over the app's audio type
    if (config.android?.audioTypeOptions) await gravixRecordableAudio.reapply();
  };
  static startAudioSession = async () => {
    await nativeModule().startAudioSession();
  };
  static stopAudioSession = async () => {
    await nativeModule().stopAudioSession();
  };

  /**
   * Volume for remote audio tracks subscribed after this call (0..10, 1 =
   * unchanged). Applied per track by `registerGlobals()`'s room hook.
   */
  static setDefaultRemoteAudioTrackVolume = async volume => {
    setDefaultRemoteVolume(volume);
  };
  static getAudioOutputs = async () => {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return [];
    return await nativeModule().getAudioOutputs();
  };
  static selectAudioOutput = async deviceId => {
    await nativeModule().selectAudioOutput(deviceId);
  };

  /**
   * Speakerphone on/off, the common case of {@link selectAudioOutput}
   * (Flutter: `GravixRoomService.setSpeakerphoneOn`). Off picks the earpiece on
   * Android and the system route (receiver, or a connected headset) on iOS.
   */
  static setSpeakerphoneOn = async on => {
    if (Platform.OS === 'ios') {
      await AudioSession.selectAudioOutput(on ? 'force_speaker' : 'default');
    } else if (Platform.OS === 'android') {
      await AudioSession.selectAudioOutput(on ? 'speaker' : 'earpiece');
    }
  };

  /** iOS: opens the system route picker (AirPlay / Bluetooth). No-op elsewhere. */
  static showAudioRoutePicker = async () => {
    if (Platform.OS === 'ios') await nativeModule().showAudioRoutePicker();
  };

  /** iOS: sets the AVAudioSession category / options / mode. No-op elsewhere. */
  static setAppleAudioConfiguration = async config => {
    if (Platform.OS === 'ios') await nativeModule().setAppleAudioConfiguration(config);
  };
}
//# sourceMappingURL=AudioSession.js.map