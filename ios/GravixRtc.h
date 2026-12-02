// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

// One module for both React Native architectures: the codegen TurboModule spec
// on the new architecture, a bridge module (RCT_EXPORT_METHOD) on the old one.
#ifdef RCT_NEW_ARCH_ENABLED
#import <GravixRtcSpec/GravixRtcSpec.h>

@interface GravixRtc : NSObject <NativeGravixRtcSpec>
#else
#import <React/RCTBridgeModule.h>

@interface GravixRtc : NSObject <RCTBridgeModule>
#endif

@end
