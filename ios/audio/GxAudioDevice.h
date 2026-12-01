// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

#import <Foundation/Foundation.h>
#import <WebRTC/WebRTC.h>

NS_ASSUME_NONNULL_BEGIN

/// The Gravix iOS audio device: a complete `RTCAudioDevice` (the only audio
/// seam stock WebRTC 155 / react-native-webrtc 155 offers, through
/// `WebRTCModuleOptions.audioDevice`), so the Gravix capture chain can run.
///
///  - Capture: one voice-processing I/O unit (VPIO: Apple AEC / NS / AGC),
///    16-bit mono at the session rate. Each IO block goes through the Gravix
///    chain (`gx_ios_capture_process`: noise suppression -> voice effect ->
///    room music) and is then handed to WebRTC (`deliverRecordedData`).
///  - Playout: WebRTC's `getPlayoutData`, plus the room-music monitor.
///  - Mute releases the mic: while WebRTC records nothing, or the mic is
///    closed for a mute (`setCaptureClosed:`), the unit is a playout-only
///    RemoteIO unit (input disabled, no mic indicator); a listener who never
///    publishes never opens the mic.
///  - Owns the audio session as WebRTC's built-in device does: applies
///    `RTCAudioSessionConfiguration.webRTCConfiguration` and activates it
///    while playing or recording, honours `useManualAudio` /
///    `isAudioEnabled`, restarts on interruptions, route / rate changes and
///    media-services resets.
///
/// Threads: the protocol methods run on WebRTC's audio device thread, inside a
/// control mutex that also serialises a newer factory's takeover (rule in
/// gx_adm_state.h: calls from an older factory are no-ops); session events hop
/// there with `dispatchAsync`; the IO callbacks run on the audio
/// unit's real-time threads (no locks, no Objective-C messages; the Gravix chain
/// itself allocates nothing, except the studio noise suppressor's Core ML
/// prediction, as in the Flutter SDK).
@interface GxAudioDevice : NSObject <RTCAudioDevice>

/// The process-lifetime instance (react-native-webrtc holds it strongly).
+ (instancetype)shared;

/// Some WebRTC factory initialised the device and still owns it (any thread;
/// the protocol's `isInitialized` answers per factory thread).
@property(readonly) BOOL isUsable;

/// Mute releases the mic: closes (YES) or reopens the microphone input while
/// WebRTC keeps its send stream (stock WebRTC records on under a track mute).
/// Closed, the unit is playout-only and no capture reaches WebRTC (the room
/// music position holds). Any thread; applied on the audio device thread.
/// The close survives WebRTC stopping and restarting its recording (a
/// reconnect republish of a muted mic never opens the input); it ends with an
/// unmute (`NO`), `releaseCaptureCloseOnStop`, a newer factory or terminate.
- (void)setCaptureClosed:(BOOL)closed;

/// The muted publication ended (final unpublish, room left, JS reload): the mic
/// stays closed while WebRTC still records and opens once recording stops, so
/// the next fresh publish starts with the input open. Any thread.
- (void)releaseCaptureCloseOnStop;

/// The microphone recorder state for `getRecorderState` (any thread).
- (NSDictionary<NSString *, id> *)recorderState;

@end

NS_ASSUME_NONNULL_END
