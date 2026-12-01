// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Native setup for the Gravix React Native SDK on iOS.
///
/// Call `[GravixRtcSetup setup]` (Swift: `GravixRtcSetup.setup()`) in
/// `application:didFinishLaunchingWithOptions:` before React Native starts.
/// It installs the default audio
/// session configuration (playAndRecord / videoChat / speaker) into
/// react-native-webrtc, and installs the Gravix audio device
/// (`WebRTCModuleOptions.audioDevice`) that runs voice effects, noise
/// suppression and room music and closes the mic on mute; see
/// docs/IOS_NATIVE_HOOKS.md. Call it after setting any own
/// `WebRTCModuleOptions`; an app-set `audioDevice` is kept (the features then
/// report unavailable). Rollback to WebRTC's built-in audio device: Info.plist
/// boolean `GravixAudioDevice` is not YES (the device is opt-in beta).
@interface GravixRtcSetup : NSObject

+ (void)setup;

/// Whether `+setup` ran in this process.
+ (BOOL)isSetUp;

@end

NS_ASSUME_NONNULL_END
