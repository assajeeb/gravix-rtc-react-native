/** Android playback/routing configuration; see {@link AndroidAudioTypePresets}. */
export type AndroidAudioTypeOptions = {
    /** Whether the SDK requests audio focus. Default true. */
    manageAudioFocus?: boolean;
    audioMode?: 'normal' | 'callScreening' | 'inCall' | 'inCommunication' | 'ringtone';
    audioFocusMode?: 'gain' | 'gainTransient' | 'gainTransientExclusive' | 'gainTransientMayDuck';
    audioAttributesUsageType?: 'alarm' | 'assistanceAccessibility' | 'assistanceNavigationGuidance' | 'assistanceSonification' | 'assistant' | 'game' | 'media' | 'notification' | 'notificationEvent' | 'notificationRingtone' | 'unknown' | 'voiceCommunication' | 'voiceCommunicationSignalling';
    audioAttributesContentType?: 'movie' | 'music' | 'sonification' | 'speech' | 'unknown';
    audioStreamType?: 'accessibility' | 'alarm' | 'dtmf' | 'music' | 'notification' | 'ring' | 'system' | 'voiceCall';
    /** Route audio even in `normal` mode (normally left to the system). */
    forceHandleAudioRouting?: boolean;
};
export type AndroidAudioOutput = 'speaker' | 'earpiece' | 'headset' | 'bluetooth';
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
export declare const AndroidAudioTypePresets: {
    /** Calls / voice rooms where the user publishes the mic (MODE_IN_COMMUNICATION, AEC on). */
    communication: AndroidAudioTypeOptions;
    /** Listener-only / live viewers (MODE_NORMAL, media volume). */
    media: AndroidAudioTypeOptions;
};
export type AppleAudioMode = 'default' | 'gameChat' | 'measurement' | 'moviePlayback' | 'spokenAudio' | 'videoChat' | 'videoRecording' | 'voiceChat' | 'voicePrompt';
export type AppleAudioCategory = 'ambient' | 'soloAmbient' | 'playback' | 'record' | 'playAndRecord' | 'multiRoute';
export type AppleAudioCategoryOption = 'mixWithOthers' | 'duckOthers' | 'interruptSpokenAudioAndMixWithOthers' | 'allowBluetooth' | 'allowBluetoothA2DP' | 'allowAirPlay' | 'defaultToSpeaker' | 'overrideMutedMicrophoneInterruption';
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
    static configureAudio: (config: AudioConfiguration) => Promise<void>;
    static startAudioSession: () => Promise<void>;
    static stopAudioSession: () => Promise<void>;
    /**
     * Volume for remote audio tracks subscribed after this call (0..10, 1 =
     * unchanged). Applied per track by `registerGlobals()`'s room hook.
     */
    static setDefaultRemoteAudioTrackVolume: (volume: number) => Promise<void>;
    static getAudioOutputs: () => Promise<AudioOutputId[]>;
    static selectAudioOutput: (deviceId: AudioOutputId) => Promise<void>;
    /**
     * Speakerphone on/off, the common case of {@link selectAudioOutput}
     * (Flutter: `GravixRoomService.setSpeakerphoneOn`). Off picks the earpiece on
     * Android and the system route (receiver, or a connected headset) on iOS.
     */
    static setSpeakerphoneOn: (on: boolean) => Promise<void>;
    /** iOS: opens the system route picker (AirPlay / Bluetooth). No-op elsewhere. */
    static showAudioRoutePicker: () => Promise<void>;
    /** iOS: sets the AVAudioSession category / options / mode. No-op elsewhere. */
    static setAppleAudioConfiguration: (config: AppleAudioConfiguration) => Promise<void>;
}
//# sourceMappingURL=AudioSession.d.ts.map