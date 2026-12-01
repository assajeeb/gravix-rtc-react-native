// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>
#import "GxAudioDevice.h"
#import "GxAudioSetup.h"
#import "gravix_rtc_react_native-Swift.h"

static NSString *const kGxEvent = @"GravixIosAudioEvent";

/// iOS-only audio features (voice effects, noise suppression, room music,
/// recorder state). A plain interop module, not part of the shared codegen
/// spec, so the Android build is unaffected; JS reaches it only from the iOS
/// branches (src/ios/). One generic `call(method, args)` keeps the native
/// surface identical to the Flutter method channels.
@interface GravixRtcIosAudio : RCTEventEmitter <RCTBridgeModule>
@end

@implementation GravixRtcIosAudio {
  BOOL _listening;
}


RCT_EXPORT_MODULE(GravixRtcIosAudio)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

/// Rollback (Info.plist boolean `GravixMuteStopsMicTrack` = YES): the JS policy
/// also stops the mic track on mute (`stopOnMute`, reacquired on unmute), the
/// 0.2.0-beta behaviour. Default NO: with the Gravix audio device the device's
/// mic close (`setCaptureClosed`) is the only mute path.
- (NSDictionary *)constantsToExport
{
  id v = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"GravixMuteStopsMicTrack"];
  BOOL stops = [v respondsToSelector:@selector(boolValue)] && [v boolValue];
  return @{ @"muteStopsMicTrack" : @(stops) };
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[ kGxEvent ];
}

- (void)startObserving
{
  _listening = YES;
  __weak GravixRtcIosAudio *weakSelf = self;
  [GxEvents setSink:^(NSString *name, NSDictionary<NSString *, id> *body) {
    GravixRtcIosAudio *strongSelf = weakSelf;
    if (strongSelf == nil) {
      return;
    }
    [strongSelf sendEventWithName:kGxEvent body:@{ @"name" : name, @"body" : body ?: @{} }];
  }];
}

- (void)stopObserving
{
  _listening = NO;
  [GxEvents setSink:nil];
}

- (void)invalidate
{
  [GxEvents setSink:nil];
  // JS reload / teardown: the JS mute state is gone; a mute close must not
  // outlive it (it opens once WebRTC stops recording, no flash before).
  if ([GxAudioSetup isChainLive]) {
    [[GxAudioDevice shared] releaseCaptureCloseOnStop];
  }
  [super invalidate];
}

/// Reports whether the Gravix chain is installed (the audio device in
/// react-native-webrtc's options). The JS layer calls it at
/// import and before each feature's first native call.
RCT_EXPORT_METHOD(attach : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
  BOOL live = [GxAudioSetup isChainLive];
  resolve(@{
    @"processingInstalled" : @(live),
    // The room-music monitor is mixed by the Gravix audio device itself.
    @"graphHooked" : @(live),
  });
}

/// The microphone recorder as the Gravix audio device sees it (mute releases
/// the mic: `recording` false, `microphoneMuted` true, playout-only unit).
RCT_EXPORT_METHOD(getRecorderState : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
  if (![GxAudioSetup isChainLive]) {
    reject(@"adm_unavailable", @"the Gravix audio device is not in use (GravixRtcSetup.setup not called before React "
                               @"Native started, an app audio device, or Info.plist GravixAudioDevice not YES: opt-in beta)", nil);
    return;
  }
  resolve([[GxAudioDevice shared] recorderState]);
}

/// Mute releases the mic (room mic policy, every local mic mute / unmute):
/// closes or reopens the microphone input of the Gravix audio device.
/// Resolves false when the device is not in use (nothing to close).
RCT_EXPORT_METHOD(setCaptureClosed
                  : (BOOL)closed resolve
                  : (RCTPromiseResolveBlock)resolve reject
                  : (RCTPromiseRejectBlock)reject)
{
  if (![GxAudioSetup isChainLive]) {
    resolve(@NO);
    return;
  }
  [[GxAudioDevice shared] setCaptureClosed:closed];
  resolve(@YES);
}

/// The muted mic's publication ended (final unpublish, room left): the mute
/// close lasts while WebRTC still records and ends when recording stops, so a
/// reconnect republish (which keeps the publication) never reopens the mic.
RCT_EXPORT_METHOD(releaseCaptureClose : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
  if (![GxAudioSetup isChainLive]) {
    resolve(@NO);
    return;
  }
  [[GxAudioDevice shared] releaseCaptureCloseOnStop];
  resolve(@YES);
}

RCT_EXPORT_METHOD(call
                  : (NSString *)method args
                  : (NSDictionary *)args resolve
                  : (RCTPromiseResolveBlock)resolve reject
                  : (RCTPromiseRejectBlock)reject)
{
  static NSSet<NSString *> *needsDevice;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    needsDevice = [NSSet setWithArray:@[ @"fxConfigure", @"nsConfigure", @"nsSetSingerMode", @"music.start" ]];
  });
  if ([needsDevice containsObject:method] && ![GxAudioSetup isChainLive]) {
    reject(@"unavailable", [NSString stringWithFormat:@"%@: the Gravix audio device is not in use", method], nil);
    return;
  }
  [GxIosAudio call:method
              args:args
        completion:^(id _Nullable value, NSArray<NSString *> *_Nullable error) {
          if (error != nil) {
            reject(error.firstObject ?: @"error", error.count > 1 ? error[1] : @"error", nil);
          } else {
            resolve(value ?: [NSNull null]);
          }
        }];
}

@end
