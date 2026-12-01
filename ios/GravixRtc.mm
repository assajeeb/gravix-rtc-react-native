// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

#import "GravixRtc.h"
#import "GravixRtcSetup.h"
#import "audio/GxAudioSetup.h"

#import <AVFAudio/AVFAudio.h>
#import <AVKit/AVKit.h>
#import <WebRTC/WebRTC.h>
#import <UIKit/UIKit.h>

// AllowBluetoothHFP is the iOS 26 SDK name of AllowBluetooth (same value); older Xcode only has the old one.
#if defined(__IPHONE_26_0) && __IPHONE_OS_VERSION_MAX_ALLOWED >= __IPHONE_26_0
#define GX_ALLOW_BLUETOOTH_HFP AVAudioSessionCategoryOptionAllowBluetoothHFP
#else
#define GX_ALLOW_BLUETOOTH_HFP AVAudioSessionCategoryOptionAllowBluetooth
#endif

static NSString *const kGravixNativeVersion = @"0.2.0";

/// Keep in sync with NATIVE_FEATURES in src/unsupported.ts and the Android module.
static NSArray<NSString *> *GravixNativeFeatures(void)
{
  return @[
    @"voiceEffects", @"roomMusic", @"muteReleasesMic", @"noiseSuppression",
    @"singerMode", @"audioScenario", @"screenShareService"
  ];
}

static AVAudioSessionMode GravixAudioModeFromString(NSString *mode)
{
  NSDictionary<NSString *, AVAudioSessionMode> *map = @{
    @"default" : AVAudioSessionModeDefault,
    @"voicePrompt" : AVAudioSessionModeVoicePrompt,
    @"videoRecording" : AVAudioSessionModeVideoRecording,
    @"videoChat" : AVAudioSessionModeVideoChat,
    @"voiceChat" : AVAudioSessionModeVoiceChat,
    @"gameChat" : AVAudioSessionModeGameChat,
    @"measurement" : AVAudioSessionModeMeasurement,
    @"moviePlayback" : AVAudioSessionModeMoviePlayback,
    @"spokenAudio" : AVAudioSessionModeSpokenAudio,
  };
  return map[mode] ?: AVAudioSessionModeDefault;
}

static AVAudioSessionCategory GravixAudioCategoryFromString(NSString *category)
{
  NSDictionary<NSString *, AVAudioSessionCategory> *map = @{
    @"ambient" : AVAudioSessionCategoryAmbient,
    @"soloAmbient" : AVAudioSessionCategorySoloAmbient,
    @"playback" : AVAudioSessionCategoryPlayback,
    @"record" : AVAudioSessionCategoryRecord,
    @"playAndRecord" : AVAudioSessionCategoryPlayAndRecord,
    @"multiRoute" : AVAudioSessionCategoryMultiRoute,
  };
  return map[category] ?: AVAudioSessionCategorySoloAmbient;
}

static AVAudioSessionCategoryOptions GravixAudioCategoryOptionsFromStrings(NSArray<NSString *> *options)
{
  AVAudioSessionCategoryOptions result = 0;
  for (NSString *option in options) {
    if ([option isEqualToString:@"mixWithOthers"]) {
      result |= AVAudioSessionCategoryOptionMixWithOthers;
    } else if ([option isEqualToString:@"duckOthers"]) {
      result |= AVAudioSessionCategoryOptionDuckOthers;
    } else if ([option isEqualToString:@"allowBluetooth"]) {
      result |= GX_ALLOW_BLUETOOTH_HFP;
    } else if ([option isEqualToString:@"allowBluetoothA2DP"]) {
      result |= AVAudioSessionCategoryOptionAllowBluetoothA2DP;
    } else if ([option isEqualToString:@"allowAirPlay"]) {
      result |= AVAudioSessionCategoryOptionAllowAirPlay;
    } else if ([option isEqualToString:@"defaultToSpeaker"]) {
      result |= AVAudioSessionCategoryOptionDefaultToSpeaker;
    } else if ([option isEqualToString:@"interruptSpokenAudioAndMixWithOthers"]) {
      result |= AVAudioSessionCategoryOptionInterruptSpokenAudioAndMixWithOthers;
    } else if ([option isEqualToString:@"overrideMutedMicrophoneInterruption"]) {
      result |= AVAudioSessionCategoryOptionOverrideMutedMicrophoneInterruption;
    }
  }
  return result;
}

@implementation GravixRtc


+ (NSString *)moduleName
{
  return @"GravixRtc";
}

- (NSDictionary *)getCapabilities
{
  NSMutableDictionary *features = [NSMutableDictionary dictionary];
  for (NSString *feature in GravixNativeFeatures()) {
    features[feature] = @NO;
  }
  // iOS audio (ios/audio): the capture-chain features need the Gravix audio
  // device in react-native-webrtc's options (GravixRtcSetup.setup before React
  // Native starts; an app-set device or the plist rollback: false).
  BOOL chain = [GxAudioSetup isChainLive];
  features[@"voiceEffects"] = @(chain);
  features[@"noiseSuppression"] = @(chain);
  features[@"roomMusic"] = @(chain);
  features[@"singerMode"] = @(chain);
  // Mute releases mic needs the Gravix device (stock WebRTC records on under a
  // track stop): the mic close makes the unit playout-only. Scenario = NS AGC order.
  features[@"muteReleasesMic"] = @(chain);
  features[@"audioScenario"] = @YES;
  return @{
    @"platform" : @"ios",
    @"nativeVersion" : kGravixNativeVersion,
    @"setUp" : @([GravixRtcSetup isSetUp]),
    @"features" : features,
  };
}

- (void)configureAudio:(NSDictionary *)config
               resolve:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject
{
  NSDictionary *ios = [config[@"ios"] isKindOfClass:[NSDictionary class]] ? config[@"ios"] : nil;
  if (ios == nil) {
    resolve(nil);
    return;
  }
  NSString *defaultOutput = [ios[@"defaultOutput"] isKindOfClass:[NSString class]] ? ios[@"defaultOutput"] : @"speaker";
  RTCAudioSessionConfiguration *rtcConfig = [[RTCAudioSessionConfiguration alloc] init];
  rtcConfig.category = AVAudioSessionCategoryPlayAndRecord;
  AVAudioSessionCategoryOptions options = AVAudioSessionCategoryOptionAllowAirPlay |
                                          GX_ALLOW_BLUETOOTH_HFP |
                                          AVAudioSessionCategoryOptionAllowBluetoothA2DP;
  if ([defaultOutput isEqualToString:@"earpiece"]) {
    rtcConfig.categoryOptions = options;
    rtcConfig.mode = AVAudioSessionModeVoiceChat;
  } else {
    rtcConfig.categoryOptions = options | AVAudioSessionCategoryOptionDefaultToSpeaker;
    rtcConfig.mode = AVAudioSessionModeVideoChat;
  }
  [RTCAudioSessionConfiguration setWebRTCConfiguration:rtcConfig];
  resolve(nil);
}

- (void)startAudioSession:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self setSessionActive:YES resolve:resolve reject:reject];
}

- (void)stopAudioSession:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [self setSessionActive:NO resolve:resolve reject:reject];
}

- (void)setSessionActive:(BOOL)active resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  RTCAudioSession *session = [RTCAudioSession sharedInstance];
  [session lockForConfiguration];
  NSError *error = nil;
  BOOL ok = [session setActive:active error:&error];
  [session unlockForConfiguration];
  if (ok) {
    resolve(nil);
  } else {
    reject(active ? @"startAudioSession" : @"stopAudioSession", error.localizedDescription, error);
  }
}

- (void)getAudioOutputs:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  resolve(@[ @"default", @"force_speaker" ]);
}

- (void)selectAudioOutput:(NSString *)deviceId
                  resolve:(RCTPromiseResolveBlock)resolve
                   reject:(RCTPromiseRejectBlock)reject
{
  AVAudioSession *session = [AVAudioSession sharedInstance];
  NSError *error = nil;
  BOOL ok = YES;
  if ([deviceId isEqualToString:@"default"]) {
    ok = [session overrideOutputAudioPort:AVAudioSessionPortOverrideNone error:&error];
  } else if ([deviceId isEqualToString:@"force_speaker"]) {
    ok = [session overrideOutputAudioPort:AVAudioSessionPortOverrideSpeaker error:&error];
  } else {
    reject(@"selectAudioOutput", [NSString stringWithFormat:@"Unknown audio output '%@'", deviceId], nil);
    return;
  }
  if (ok) {
    resolve(nil);
  } else {
    reject(@"selectAudioOutput", error.localizedDescription, error);
  }
}

- (void)showAudioRoutePicker:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(dispatch_get_main_queue(), ^{
    AVRoutePickerView *picker = [[AVRoutePickerView alloc] init];
    for (UIView *subview in picker.subviews) {
      if ([subview isKindOfClass:[UIButton class]]) {
        [(UIButton *)subview sendActionsForControlEvents:UIControlEventTouchUpInside];
        break;
      }
    }
    resolve(nil);
  });
}

- (void)setAppleAudioConfiguration:(NSDictionary *)configuration
                           resolve:(RCTPromiseResolveBlock)resolve
                            reject:(RCTPromiseRejectBlock)reject
{
  RTCAudioSession *session = [RTCAudioSession sharedInstance];
  RTCAudioSessionConfiguration *config = [RTCAudioSessionConfiguration webRTCConfiguration];
  NSString *category = configuration[@"audioCategory"];
  NSArray *categoryOptions = configuration[@"audioCategoryOptions"];
  NSString *mode = configuration[@"audioMode"];
  if ([category isKindOfClass:[NSString class]]) {
    config.category = GravixAudioCategoryFromString(category);
  }
  if ([categoryOptions isKindOfClass:[NSArray class]]) {
    config.categoryOptions = GravixAudioCategoryOptionsFromStrings(categoryOptions);
  }
  if ([mode isKindOfClass:[NSString class]]) {
    config.mode = GravixAudioModeFromString(mode);
  }
  [session lockForConfiguration];
  NSError *error = nil;
  BOOL ok = [session setConfiguration:config error:&error];
  [session unlockForConfiguration];
  if (ok) {
    resolve(nil);
  } else {
    reject(@"setAppleAudioConfiguration", error.localizedDescription, error);
  }
}

- (void)setWebRTCAudioConfiguration:(NSDictionary *)configuration
{
  // The session WebRTC's audio unit applies when it starts (RTCAudioSession
  // webRTCConfiguration). nil / empty: the GravixRtcSetup default.
  RTCAudioSessionConfiguration *config = [[RTCAudioSessionConfiguration alloc] init];
  if (![configuration isKindOfClass:[NSDictionary class]] || configuration.count == 0) {
    config.category = AVAudioSessionCategoryPlayAndRecord;
    config.categoryOptions = AVAudioSessionCategoryOptionAllowAirPlay | GX_ALLOW_BLUETOOTH_HFP |
                             AVAudioSessionCategoryOptionAllowBluetoothA2DP |
                             AVAudioSessionCategoryOptionDefaultToSpeaker;
    config.mode = AVAudioSessionModeVideoChat;
  } else {
    NSString *category = configuration[@"audioCategory"];
    NSArray *categoryOptions = configuration[@"audioCategoryOptions"];
    NSString *mode = configuration[@"audioMode"];
    config.category = [category isKindOfClass:[NSString class]] ? GravixAudioCategoryFromString(category)
                                                                : AVAudioSessionCategoryPlayAndRecord;
    if ([categoryOptions isKindOfClass:[NSArray class]]) {
      config.categoryOptions = GravixAudioCategoryOptionsFromStrings(categoryOptions);
    }
    if ([mode isKindOfClass:[NSString class]]) {
      config.mode = GravixAudioModeFromString(mode);
    }
  }
  [RTCAudioSessionConfiguration setWebRTCConfiguration:config];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeGravixRtcSpecJSI>(params);
}

@end
