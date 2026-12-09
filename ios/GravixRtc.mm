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
#import <Network/Network.h>
#import <os/lock.h>

// AllowBluetoothHFP is the iOS 26 SDK name of AllowBluetooth (same value); older Xcode only has the old one.
#if defined(__IPHONE_26_0) && __IPHONE_OS_VERSION_MAX_ALLOWED >= __IPHONE_26_0
#define GX_ALLOW_BLUETOOTH_HFP AVAudioSessionCategoryOptionAllowBluetoothHFP
#else
#define GX_ALLOW_BLUETOOTH_HFP AVAudioSessionCategoryOptionAllowBluetooth
#endif

static NSString *const kGravixNativeVersion = @"0.8.0";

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

// 0.8.0: network type for the region measurement (src/features/autoRegion.ts).
// One NWPathMonitor for the process, started on the first read; the latest path
// is kept under a lock so the synchronous read never waits on the monitor queue.
static os_unfair_lock gGxPathLock = OS_UNFAIR_LOCK_INIT;
static NSString *gGxPathType = @"unknown";
static BOOL gGxPathVpn = NO;
// held here: under ARC a monitor kept only by the dispatch_once block's local is released
// once the block returns, and the path would stay "unknown"
static nw_path_monitor_t gGxPathMonitor = nil;

static void GravixStartPathMonitor(void)
{
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    nw_path_monitor_t monitor = nw_path_monitor_create();
    gGxPathMonitor = monitor;
    dispatch_queue_t queue =
        dispatch_queue_create("com.gravitycompile.gravixrtc.path", DISPATCH_QUEUE_SERIAL);
    nw_path_monitor_set_queue(monitor, queue);
    nw_path_monitor_set_update_handler(monitor, ^(nw_path_t path) {
      NSString *type = @"unknown";
      BOOL vpn = NO;
      if (nw_path_get_status(path) != nw_path_status_satisfied) {
        type = @"none";
      } else if (nw_path_uses_interface_type(path, nw_interface_type_wifi)) {
        type = @"wifi";
      } else if (nw_path_uses_interface_type(path, nw_interface_type_wired)) {
        type = @"ethernet";
      } else if (nw_path_uses_interface_type(path, nw_interface_type_cellular)) {
        type = @"cellular";
      }
      // a VPN tunnel shows as an "other" interface (utun) next to the real link
      if (![type isEqualToString:@"none"] &&
          nw_path_uses_interface_type(path, nw_interface_type_other)) {
        vpn = YES;
      }
      os_unfair_lock_lock(&gGxPathLock);
      gGxPathType = type;
      gGxPathVpn = vpn;
      os_unfair_lock_unlock(&gGxPathLock);
    });
    nw_path_monitor_start(monitor);
    // kept for the process lifetime (gGxPathMonitor): never cancelled
  });
}

static NSDictionary *GravixNetworkState(void)
{
  GravixStartPathMonitor();
  os_unfair_lock_lock(&gGxPathLock);
  NSDictionary *state = @{ @"type" : gGxPathType, @"vpn" : @(gGxPathVpn) };
  os_unfair_lock_unlock(&gGxPathLock);
  return state;
}

@implementation GravixRtc


// Registers the bridge module (old architecture) and defines +moduleName; on the
// new architecture the TurboModule manager resolves the same name.
RCT_EXPORT_MODULE(GravixRtc)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

// The methods below are RCT_EXPORT_METHOD so the old architecture's bridge sees
// them; the selectors are the NativeGravixRtcSpec ones, so on the new
// architecture they are the same TurboModule methods as before.

#ifdef RCT_NEW_ARCH_ENABLED
- (NSDictionary *)getCapabilities
{
  return [self gravixCapabilities];
}
#else
// Synchronous in the spec (returns the map, not a promise).
RCT_EXPORT_BLOCKING_SYNCHRONOUS_METHOD(getCapabilities)
{
  return [self gravixCapabilities];
}
#endif

#ifdef RCT_NEW_ARCH_ENABLED
- (NSDictionary *)getNetworkState
{
  return GravixNetworkState();
}
#else
// Synchronous in the spec (returns the map, not a promise).
RCT_EXPORT_BLOCKING_SYNCHRONOUS_METHOD(getNetworkState)
{
  return GravixNetworkState();
}
#endif

- (NSDictionary *)gravixCapabilities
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

RCT_EXPORT_METHOD(configureAudio:(NSDictionary *)config
                  resolve:(RCTPromiseResolveBlock)resolve
                   reject:(RCTPromiseRejectBlock)reject)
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

RCT_EXPORT_METHOD(startAudioSession:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
{
  [self setSessionActive:YES resolve:resolve reject:reject];
}

RCT_EXPORT_METHOD(stopAudioSession:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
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

RCT_EXPORT_METHOD(getAudioOutputs:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
{
  resolve(@[ @"default", @"force_speaker" ]);
}

RCT_EXPORT_METHOD(selectAudioOutput:(NSString *)deviceId
                  resolve:(RCTPromiseResolveBlock)resolve
                   reject:(RCTPromiseRejectBlock)reject)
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

RCT_EXPORT_METHOD(showAudioRoutePicker:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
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

RCT_EXPORT_METHOD(setAppleAudioConfiguration:(NSDictionary *)configuration
                  resolve:(RCTPromiseResolveBlock)resolve
                   reject:(RCTPromiseRejectBlock)reject)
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

// Region cache of the gravix-rtc core (src/features/regionStore.ts).
static NSString *GravixRegionStoreKey(NSString *key)
{
  return [@"gravix.rtc.regionStore." stringByAppendingString:key ?: @""];
}

RCT_EXPORT_METHOD(regionStoreGet:(NSString *)key
                  resolve:(RCTPromiseResolveBlock)resolve
                   reject:(RCTPromiseRejectBlock)reject)
{
  NSString *value = [[NSUserDefaults standardUserDefaults] stringForKey:GravixRegionStoreKey(key)];
  resolve(value ?: [NSNull null]);
}

RCT_EXPORT_METHOD(regionStoreSet:(NSString *)key
                  value:(NSString *)value
                  resolve:(RCTPromiseResolveBlock)resolve
                   reject:(RCTPromiseRejectBlock)reject)
{
  [[NSUserDefaults standardUserDefaults] setObject:value ?: @"" forKey:GravixRegionStoreKey(key)];
  resolve(nil);
}

// Device facts for the per-device video tier (src/features/videoQuality.ts).
// thermalStatus = NSProcessInfoThermalState: 0 nominal, 1 fair, 2 serious, 3 critical.
RCT_EXPORT_METHOD(getDeviceInfo:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  NSProcessInfo *info = [NSProcessInfo processInfo];
  resolve(@{
    @"platform" : @"ios",
    @"totalRamMb" : @((double)info.physicalMemory / (1024.0 * 1024.0)),
    @"isLowRamDevice" : @NO,
    @"cpuCores" : @(info.processorCount),
    @"socManufacturer" : @"apple",
    @"socModel" : @"",
    @"hardware" : @"",
    @"sdkInt" : @0,
    @"hwAvcMax720p30" : @YES,
    @"thermalStatus" : @((NSInteger)info.thermalState),
  });
}

RCT_EXPORT_METHOD(setNativeLogLevel:(NSString *)level)
{
  // The SDK log level for this package's NSLog lines (0.6.3); starts at off.
  [GxAudioSetup setNativeLogLevel:level];
}

RCT_EXPORT_METHOD(setWebRTCAudioConfiguration:(NSDictionary *)configuration)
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

#ifdef RCT_NEW_ARCH_ENABLED
- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeGravixRtcSpecJSI>(params);
}
#endif

@end
