/**
 * gravix-rtc-react-native: Gravix Cloud real-time voice/video for React Native
 * (Android + iOS).
 *
 * Single import surface, like the Flutter `gravix_rtc` package: the full
 * gravix-rtc core (Room, tracks, events, GravixJoin, GravixTokenProvider,
 * createToken, region probe, ...) is re-exported from here, next to the React
 * Native parts (registerGlobals, AudioSession, VideoView, hooks) and the
 * typed native-feature APIs.
 *
 * Call `registerGlobals()` once at startup, before creating a Room.
 */
import './polyfills/early.js';
export * from 'gravix-rtc';
import './ios/autoAttach.js';
export { registerGlobals, type RegisterGlobalsOptions, type GravixReactNativeGlobal, } from './registerGlobals.js';
export { default as AudioSession, AndroidAudioTypePresets, type AndroidAudioTypeOptions, type AndroidAudioOutput, type AudioConfiguration, type AudioOutputId, type AppleAudioCategory, type AppleAudioCategoryOption, type AppleAudioConfiguration, type AppleAudioMode, } from './audio/AudioSession.js';
export { setupIOSAudioManagement, getDefaultAppleAudioConfigurationForAudioState, type AudioEngineConfigurationState, type IOSAudioSessionPolicy, } from './audio/AudioManager.js';
export { GravixRecordableAudio, gravixRecordableAudio, type GravixPlayoutProfile, } from './audio/recordableAudio.js';
export { VideoView, gravixVideoView, gravixRenderersOf, setGravixPictureInPicture, type VideoViewProps, } from './components/VideoView.js';
export { GravixPingChip, useGravixPing, type GravixPingChipProps, } from './components/GravixPingChip.js';
export { GravixDiagnosticsOverlay, useGravixDiagnostics, } from './components/GravixDiagnosticsOverlay.js';
export { GravixDiagnosticsMonitor, gravixDiagnostics, gravixDiagnosticsFrom, gravixDiagnosticsLine, gravixDiagnosticWarnings, gravixIsDebugBuild, gravixRedact, type GravixDiagnosticsOptions, type GravixDiagnosticsSnapshot, type GravixInboundAudio, type GravixInboundVideo, type GravixOutboundVideoLayer, } from './features/diagnostics.js';
export { GravixPingMonitor, gravixPingLevel, gravixPingMonitor, gravixSelectedPairRttMs, readGravixPingMs, type GravixPingLevel, type GravixPingThresholds, } from './features/ping.js';
export { GravixRoomProvider, useRoomContext } from './hooks/context.js';
export { useActiveSpeakers, useConnectionState, useLocalParticipant, useMicMuted, useParticipant, useParticipants, useRemoteParticipants, useRoom, useTracks, type ParticipantState, type UseRoomResult, type UseTracksOptions, } from './hooks/hooks.js';
export type { TrackReference } from './hooks/types.js';
export { gravixAppStateLifecycle, createGravixJoin, } from './join/appStateLifecycle.js';
export { NATIVE_FEATURES, GravixUnsupportedError, getCapabilities, isFeatureSupported, type GravixCapabilities, type GravixNativeFeature, } from './unsupported.js';
export { GRAVIX_VOICE_EFFECTS, GravixVoiceEffects, isGravixVoiceEffect, type GravixVoiceEffect, type GravixVoiceEffectBenchmark, type GravixVoiceEffectReason, type GravixVoiceEffectState, } from './features/voiceEffects.js';
export { DEFAULT_MUSIC_OPTIONS, GRAVIX_MUSIC_SYNC_TOPIC, GravixMusicSource, GravixRoomMusic, type GravixMusicOptions, type GravixMusicPosition, type GravixMusicStartOptions, type GravixMusicState, type GravixMusicStatus, } from './features/roomMusic.js';
export { GravixNoiseSuppression, type GravixNoiseSuppressionState, } from './features/noiseSuppression.js';
export { GravixSingerCapture, type GravixSingerCaptureSource, } from './features/singerMode.js';
export { GravixMicRelease, type GravixRecorderState, } from './features/micRelease.js';
export { gravixUseAudioScenario, type GravixAudioScenario, } from './features/audioScenario.js';
export { GravixScreenShare } from './features/screenShare.js';
export { gravixPublishStallRecovery, DEFAULT_STALL_RECOVERY, stallLinkVerdict, stallRecoveryLimits, type StallLinkCause, type StallLinkVerdict, type StallRecoveryCause, type StallRecoveryConfig, type StallRecoveryEvent, type StallRecoveryMode, type StallSample, type StallWindowEntry, } from './features/publishStallRecovery.js';
export { DEFAULT_VIDEO_LAYER_FLOOR, applyVideoLayerFloor, gravixVideoLayerFloor, type VideoLayerFloorConfig, type VideoLayerFloorEvent, } from './features/videoLayerFloor.js';
export { DEFAULT_MIC_MAX_WAIT_MS, MAX_MIC_WAIT_MS, MIC_FIRST_WARN_MS, MediaOrderWatch, gravixMediaOrderWarning, gravixPublishCameraThenMic, type CameraThenMicResult, } from './features/mediaOrder.js';
export { GravixBeautyEffect, GravixRoomCamera, gravixCameraFlip, GRAVIX_CAMERA_PUBLISH_OPTIONS, gravixEffects, type GravixBeautyEffectOptions, type GravixCameraEffect, type GravixCameraOpenOptions, type GravixCameraPosition, type GravixEffectsCameraLike, type GravixEffectsModuleLike, type GravixEffectsOutputLike, type GravixPackAvailabilityLike, type GravixRoomCameraOptions, type GravixRoomCameraState, type GravixVideoEffect, type GravixVideoEffectTarget, } from './features/beauty.js';
export { getGravixDeviceInfo, getGravixDeviceTier, getGravixVideoProfile, gravixTierFor, gravixVideoProfileFor, type GravixDeviceInfo, type GravixDeviceTier, type GravixVideoProfile, type GravixVideoProfileOptions, } from './features/videoQuality.js';
export { GRAVIX_RTC_RN_VERSION } from './version.js';
export { gravixEffectCameraOpen, gravixSetCameraGuard, } from './features/cameraGuard.js';
export { gravixLogLevel, gravixSetLogLevel, type GravixLogLevel, } from './features/sdkLogs.js';
/** Android native audio, low level (Flutter channel methods); the feature classes above use it. */
import * as GravixAndroidAudio from './android/index.js';
export { GravixAndroidAudio };
//# sourceMappingURL=index.d.ts.map