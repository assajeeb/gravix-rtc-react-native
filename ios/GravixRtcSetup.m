// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

#import "GravixRtcSetup.h"

#import <AVFAudio/AVFAudio.h>
#import <WebRTC/WebRTC.h>
#import "audio/GxAudioSetup.h"

// AllowBluetoothHFP is the iOS 26 SDK name of AllowBluetooth (same value); older Xcode only has the old one.
#if defined(__IPHONE_26_0) && __IPHONE_OS_VERSION_MAX_ALLOWED >= __IPHONE_26_0
#define GX_ALLOW_BLUETOOTH_HFP AVAudioSessionCategoryOptionAllowBluetoothHFP
#else
#define GX_ALLOW_BLUETOOTH_HFP AVAudioSessionCategoryOptionAllowBluetooth
#endif

static BOOL gGravixRtcSetUp = NO;

@implementation GravixRtcSetup

+ (void)setup
{
  // Video codecs: react-native-webrtc's own factories (its WebRTC build has no
  // simulcast encoder factory wrapper; VP8 simulcast runs in libvpx).
  // No WebRTC field trials are forced on: they are not verified against the
  // Gravix SFU. Apps can set WebRTCModuleOptions.fieldTrials themselves.

  RTCAudioSessionConfiguration *config = [[RTCAudioSessionConfiguration alloc] init];
  config.category = AVAudioSessionCategoryPlayAndRecord;
  config.categoryOptions = AVAudioSessionCategoryOptionAllowAirPlay |
                           GX_ALLOW_BLUETOOTH_HFP |
                           AVAudioSessionCategoryOptionAllowBluetoothA2DP |
                           AVAudioSessionCategoryOptionDefaultToSpeaker;
  config.mode = AVAudioSessionModeVideoChat;
  [RTCAudioSessionConfiguration setWebRTCConfiguration:config];

  // Voice effects, noise suppression, room music, mute releases mic: the Gravix
  // audio device (WebRTCModuleOptions.audioDevice, read when react-native-webrtc
  // builds its factory). Not installed when the app set its own audio device or
  // Info.plist GravixAudioDevice not YES (opt-in beta; GxAudioSetup logs why).
  [GxAudioSetup installProcessing];

  gGravixRtcSetUp = YES;
}

+ (BOOL)isSetUp
{
  return gGravixRtcSetUp;
}

@end
