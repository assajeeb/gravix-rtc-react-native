// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Installs the Gravix iOS capture processing (noise suppression -> voice
/// effect -> post-effect room music).
///
/// react-native-webrtc 155 links JitsiWebRTC 155, a stock WebRTC build with no
/// audio processing module slot. Its only audio seam is
/// `WebRTCModuleOptions.audioDevice` (a complete `RTCAudioDevice`, read once
/// when react-native-webrtc builds its peer connection factory), so the chain
/// runs inside the Gravix audio device (`GxAudioDevice`) installed there.
/// See docs/IOS_NATIVE_HOOKS.md.
@interface GxAudioSetup : NSObject

/// Puts `GxAudioDevice` into `WebRTCModuleOptions.audioDevice`. NO (logged)
/// when the app did not opt in (Info.plist `GravixAudioDevice` not YES), the app set
/// its own audio device, or react-native-webrtc is not linked.
+ (BOOL)installProcessing;

/// Whether `GxAudioDevice` is in react-native-webrtc's options slot.
+ (BOOL)isInSlot;

/// Whether the Gravix chain is installed: our processing marked installed and
/// `GxAudioDevice` in react-native-webrtc's options slot (read once when its
/// module builds the factory; setup() must run before React Native starts).
/// Read for the capability map. An app-set device or the plist rollback: NO.
+ (BOOL)isChainLive;

/// The SDK log level for this package's native lines (`off` | `error` | `warn`
/// | `info` | `debug`; anything else = off). Starts at off; JS sets it.
+ (void)setNativeLogLevel:(nullable NSString *)level;

@end

NS_ASSUME_NONNULL_END
