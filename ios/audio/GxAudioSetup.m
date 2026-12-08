// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

#import "GxAudioSetup.h"

#import <objc/message.h>
#import "GxAudioDevice.h"
#import "gravix_rtc_react_native-Swift.h"

/// react-native-webrtc's options singleton, by name: its pod defines no module,
/// so its headers are not imported (the class is linked into the app).
static id GxWebRTCModuleOptions(void)
{
  Class cls = NSClassFromString(@"WebRTCModuleOptions");
  SEL sel = NSSelectorFromString(@"sharedInstance");
  if (cls == Nil || ![cls respondsToSelector:sel]) {
    return nil;
  }
  id options = ((id(*)(id, SEL))objc_msgSend)(cls, sel);
  return [options respondsToSelector:NSSelectorFromString(@"audioDevice")] ? options : nil;
}

@implementation GxAudioSetup

+ (BOOL)isInSlot
{
  id options = GxWebRTCModuleOptions();
  return options != nil && [options valueForKey:@"audioDevice"] == [GxAudioDevice shared];
}

+ (BOOL)isChainLive
{
  // WebRTC 155 initialises the audio device lazily (first call / track), not when
  // the factory is built, so `isUsable` cannot gate the cached capability map.
  // The slot is read once in -[WebRTCModule init]; setup() runs before React
  // Native starts (documented contract), so a device in the slot is the one the
  // factory uses. The device logs `step=initialize` when WebRTC takes it.
  return GxIosAudio.isProcessingInstalled && [self isInSlot];
}

+ (BOOL)installProcessing
{
  // OPT-IN (beta, 2026-12-01): not yet verified on a real iPhone (docs/IOS_NATIVE_HOOKS.md 8b).
  // Info.plist boolean GravixAudioDevice = YES installs the Gravix device; absent or NO keeps
  // WebRTC's built-in audio device and the features report unavailable.
  id enabled = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"GravixAudioDevice"];
  if (![enabled respondsToSelector:@selector(boolValue)] || ![enabled boolValue]) {
    if ([GxNativeLog allows:GxNativeLog.info]) NSLog(@"[GravixAudio] step=install installed=0 reason=not_enabled (Info.plist GravixAudioDevice is not YES: "
          @"WebRTC's built-in audio device, no voice effects / noise suppression / room music; the Gravix "
          @"device is opt-in beta)");
    return NO;
  }
  id options = GxWebRTCModuleOptions();
  if (options == nil) {
    if ([GxNativeLog allows:GxNativeLog.warn]) NSLog(@"[GravixAudio] step=install installed=0 reason=no_webrtc_module_options (react-native-webrtc not linked)");
    return NO;
  }
  GxAudioDevice *device = [GxAudioDevice shared];
  id current = [options valueForKey:@"audioDevice"];
  if (current != nil && current != device) {
    if ([GxNativeLog allows:GxNativeLog.warn]) NSLog(@"[GravixAudio] step=install installed=0 reason=app_audio_device class=%@", NSStringFromClass([current class]));
    return NO;
  }
  [GxIosAudio prepare];
  [options setValue:device forKey:@"audioDevice"];
  [GxIosAudio markInstalledWithSlot:@"audio_device"];
  if ([GxNativeLog allows:GxNativeLog.info]) NSLog(@"[GravixAudio] step=install installed=1 slot=WebRTCModuleOptions.audioDevice device=GxAudioDevice");
  return YES;
}

+ (void)setNativeLogLevel:(NSString *)level
{
  [GxNativeLog setLevelName:level];
}

@end
