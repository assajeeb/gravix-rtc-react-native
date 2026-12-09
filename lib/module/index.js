"use strict";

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
import "./polyfills/early.js";
import { applyDefaultSdkLogs } from "./features/sdkLogs.js";
export * from 'gravix-rtc';

// iOS audio engine hook (side effect only; see src/ios/autoAttach.ts).
import "./ios/autoAttach.js";
export { registerGlobals } from "./registerGlobals.js";
export { default as AudioSession, AndroidAudioTypePresets } from "./audio/AudioSession.js";
export { setupIOSAudioManagement, getDefaultAppleAudioConfigurationForAudioState } from "./audio/AudioManager.js";
export { GravixRecordableAudio, gravixRecordableAudio } from "./audio/recordableAudio.js";
export { VideoView, gravixVideoView, gravixRenderersOf, setGravixPictureInPicture } from "./components/VideoView.js";
export { GravixPingChip, useGravixPing } from "./components/GravixPingChip.js";
export { GravixDiagnosticsOverlay, useGravixDiagnostics } from "./components/GravixDiagnosticsOverlay.js";
export { GravixDiagnosticsMonitor, gravixDiagnostics, gravixDiagnosticsFrom, gravixDiagnosticsLine, gravixDiagnosticWarnings, gravixIsDebugBuild, gravixRedact } from "./features/diagnostics.js";
export { GravixPingMonitor, gravixPingLevel, gravixPingMonitor, gravixSelectedPairRttMs, readGravixPingMs } from "./features/ping.js";
export { GravixRoomProvider, useRoomContext } from "./hooks/context.js";
export { useActiveSpeakers, useConnectionState, useLocalParticipant, useMicMuted, useParticipant, useParticipants, useRemoteParticipants, useRoom, useTracks } from "./hooks/hooks.js";
export { gravixAppStateLifecycle, createGravixJoin } from "./join/appStateLifecycle.js";
export { NATIVE_FEATURES, GravixUnsupportedError, getCapabilities, isFeatureSupported } from "./unsupported.js";
export { GRAVIX_VOICE_EFFECTS, GravixVoiceEffects, isGravixVoiceEffect } from "./features/voiceEffects.js";
export { DEFAULT_MUSIC_OPTIONS, GRAVIX_MUSIC_SYNC_TOPIC, GravixMusicSource, GravixRoomMusic } from "./features/roomMusic.js";
export { GravixNoiseSuppression } from "./features/noiseSuppression.js";
export { GravixSingerCapture } from "./features/singerMode.js";
export { GravixMicRelease } from "./features/micRelease.js";
export { gravixUseAudioScenario } from "./features/audioScenario.js";
export { GravixScreenShare } from "./features/screenShare.js";
export { gravixPublishStallRecovery, DEFAULT_STALL_RECOVERY, stallLinkVerdict, stallRecoveryLimits } from "./features/publishStallRecovery.js";
export { DEFAULT_VIDEO_LAYER_FLOOR, applyVideoLayerFloor, gravixVideoLayerFloor } from "./features/videoLayerFloor.js";
export { DEFAULT_MIC_MAX_WAIT_MS, MAX_MIC_WAIT_MS, MIC_FIRST_WARN_MS, MediaOrderWatch, gravixMediaOrderWarning, gravixPublishCameraThenMic } from "./features/mediaOrder.js";
export { GravixBeautyEffect, GravixRoomCamera, gravixCameraFlip, GRAVIX_CAMERA_PUBLISH_OPTIONS, gravixEffects } from "./features/beauty.js";
export { getGravixDeviceInfo, getGravixDeviceTier, getGravixVideoProfile, gravixTierFor, gravixVideoProfileFor } from "./features/videoQuality.js";
export { GRAVIX_RTC_RN_VERSION } from "./version.js";
export { gravixEffectCameraOpen, gravixSetCameraGuard } from "./features/cameraGuard.js";
export { gravixLogLevel, gravixSetLogLevel } from "./features/sdkLogs.js";
// Release builds print nothing from the SDK (no server address, room or user
// in the device log); gravixSetLogLevel('debug') or registerGlobals({ logLevel }) opts in.
applyDefaultSdkLogs();
/** Android native audio, low level (Flutter channel methods); the feature classes above use it. */
import * as GravixAndroidAudio from "./android/index.js";
export { GravixAndroidAudio };
//# sourceMappingURL=index.js.map