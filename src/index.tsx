// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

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
// Must stay first: globals the core needs while it is evaluated (Fable B1/M1).
import './polyfills/early';

import { applyDefaultSdkLogs } from './features/sdkLogs';
export * from 'gravix-rtc';

// iOS audio engine hook (side effect only; see src/ios/autoAttach.ts).
import './ios/autoAttach';

export {
  registerGlobals,
  type RegisterGlobalsOptions,
  type GravixReactNativeGlobal,
} from './registerGlobals';
export {
  default as AudioSession,
  AndroidAudioTypePresets,
  type AndroidAudioTypeOptions,
  type AndroidAudioOutput,
  type AudioConfiguration,
  type AudioOutputId,
  type AppleAudioCategory,
  type AppleAudioCategoryOption,
  type AppleAudioConfiguration,
  type AppleAudioMode,
} from './audio/AudioSession';
export {
  setupIOSAudioManagement,
  getDefaultAppleAudioConfigurationForAudioState,
  type AudioEngineConfigurationState,
  type IOSAudioSessionPolicy,
} from './audio/AudioManager';
export {
  GravixRecordableAudio,
  gravixRecordableAudio,
  type GravixPlayoutProfile,
} from './audio/recordableAudio';
export {
  VideoView,
  gravixVideoView,
  gravixRenderersOf,
  setGravixPictureInPicture,
  type VideoViewProps,
} from './components/VideoView';
export {
  GravixPingChip,
  useGravixPing,
  type GravixPingChipProps,
} from './components/GravixPingChip';
export {
  GravixDiagnosticsOverlay,
  useGravixDiagnostics,
} from './components/GravixDiagnosticsOverlay';
export {
  GravixDiagnosticsMonitor,
  gravixDiagnostics,
  gravixDiagnosticsFrom,
  gravixDiagnosticsLine,
  gravixDiagnosticWarnings,
  gravixIsDebugBuild,
  gravixRedact,
  type GravixDiagnosticsOptions,
  type GravixDiagnosticsSnapshot,
  type GravixInboundAudio,
  type GravixInboundVideo,
  type GravixOutboundVideoLayer,
} from './features/diagnostics';
export {
  GravixPingMonitor,
  gravixPingLevel,
  gravixPingMonitor,
  gravixSelectedPairRttMs,
  readGravixPingMs,
  type GravixPingLevel,
  type GravixPingThresholds,
} from './features/ping';
export { GravixRoomProvider, useRoomContext } from './hooks/context';
export {
  useActiveSpeakers,
  useConnectionState,
  useLocalParticipant,
  useMicMuted,
  useParticipant,
  useParticipants,
  useRemoteParticipants,
  useRoom,
  useTracks,
  type ParticipantState,
  type UseRoomResult,
  type UseTracksOptions,
} from './hooks/hooks';
export type { TrackReference } from './hooks/types';
export {
  gravixAppStateLifecycle,
  createGravixJoin,
} from './join/appStateLifecycle';

export {
  NATIVE_FEATURES,
  GravixUnsupportedError,
  getCapabilities,
  isFeatureSupported,
  type GravixCapabilities,
  type GravixNativeFeature,
} from './unsupported';
export {
  GRAVIX_VOICE_EFFECTS,
  GravixVoiceEffects,
  isGravixVoiceEffect,
  type GravixVoiceEffect,
  type GravixVoiceEffectBenchmark,
  type GravixVoiceEffectReason,
  type GravixVoiceEffectState,
} from './features/voiceEffects';
export {
  DEFAULT_MUSIC_OPTIONS,
  GRAVIX_MUSIC_SYNC_TOPIC,
  GravixMusicSource,
  GravixRoomMusic,
  type GravixMusicOptions,
  type GravixMusicPosition,
  type GravixMusicStartOptions,
  type GravixMusicState,
  type GravixMusicStatus,
} from './features/roomMusic';
export {
  GravixNoiseSuppression,
  type GravixNoiseSuppressionState,
} from './features/noiseSuppression';
export {
  GravixSingerCapture,
  type GravixSingerCaptureSource,
} from './features/singerMode';
export {
  GravixMicRelease,
  type GravixRecorderState,
} from './features/micRelease';
export {
  gravixUseAudioScenario,
  type GravixAudioScenario,
} from './features/audioScenario';
export { GravixScreenShare } from './features/screenShare';
export {
  gravixPublishStallRecovery,
  DEFAULT_STALL_RECOVERY,
  stallLinkVerdict,
  stallRecoveryLimits,
  type StallLinkCause,
  type StallLinkVerdict,
  type StallRecoveryCause,
  type StallRecoveryConfig,
  type StallRecoveryEvent,
  type StallRecoveryMode,
  type StallSample,
  type StallWindowEntry,
} from './features/publishStallRecovery';
export {
  DEFAULT_VIDEO_LAYER_FLOOR,
  applyVideoLayerFloor,
  gravixVideoLayerFloor,
  type VideoLayerFloorConfig,
  type VideoLayerFloorEvent,
} from './features/videoLayerFloor';
export {
  DEFAULT_MIC_MAX_WAIT_MS,
  MAX_MIC_WAIT_MS,
  MIC_FIRST_WARN_MS,
  MediaOrderWatch,
  gravixMediaOrderWarning,
  gravixPublishCameraThenMic,
  type CameraThenMicResult,
} from './features/mediaOrder';
export {
  GravixBeautyEffect,
  GravixRoomCamera,
  gravixCameraFlip,
  GRAVIX_CAMERA_PUBLISH_OPTIONS,
  gravixEffects,
  type GravixBeautyEffectOptions,
  type GravixCameraEffect,
  type GravixCameraOpenOptions,
  type GravixCameraPosition,
  type GravixEffectsCameraLike,
  type GravixEffectsModuleLike,
  type GravixEffectsOutputLike,
  type GravixPackAvailabilityLike,
  type GravixRoomCameraOptions,
  type GravixRoomCameraState,
  type GravixVideoEffect,
  type GravixVideoEffectTarget,
} from './features/beauty';
export {
  getGravixDeviceInfo,
  getGravixDeviceTier,
  getGravixVideoProfile,
  gravixTierFor,
  gravixVideoProfileFor,
  type GravixDeviceInfo,
  type GravixDeviceTier,
  type GravixVideoProfile,
  type GravixVideoProfileOptions,
} from './features/videoQuality';
export { GRAVIX_RTC_RN_VERSION } from './version';
export {
  gravixEffectCameraOpen,
  gravixSetCameraGuard,
} from './features/cameraGuard';
export {
  gravixLogLevel,
  gravixSetLogLevel,
  type GravixLogLevel,
} from './features/sdkLogs';
// Release builds print nothing from the SDK (no server address, room or user
// in the device log); gravixSetLogLevel('debug') or registerGlobals({ logLevel }) opts in.
applyDefaultSdkLogs();
/** Android native audio, low level (Flutter channel methods); the feature classes above use it. */
import * as GravixAndroidAudio from './android';
export { GravixAndroidAudio };
