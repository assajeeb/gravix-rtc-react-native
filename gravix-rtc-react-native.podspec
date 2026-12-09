require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "gravix-rtc-react-native"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]

  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/assajeeb/gravix-rtc-react-native.git", :tag => "v#{s.version}" }

  # iOS audio (voice effects, noise suppression, room music): Swift + Obj-C in
  # ios/audio, and the C/C++ cores vendored from the Flutter SDK in ios/gxcore,
  # compiled only through the forwarders in ios/gxcore/apple/units so the
  # third-party headers never land in a flat header map (rnnoise and speexdsp
  # both have an arch.h). See docs/IOS_NATIVE_HOOKS.md.
  # The capture features run inside the Gravix RTCAudioDevice
  # (ios/audio/GxAudioDevice.m), installed as WebRTCModuleOptions.audioDevice:
  # react-native-webrtc 155's WebRTC build (JitsiWebRTC) has no capture
  # processing slot.
  s.source_files = "ios/**/*.{h,m,mm,swift}", "ios/gxcore/apple/*.c", "ios/gxcore/apple/units/*.{c,cpp}"
  s.exclude_files = "ios/gxcore/**/*.h", "ios/tests/**/*"
  s.preserve_paths = "ios/gxcore/**/*", "native/**/*"
  s.public_header_files  = "ios/GravixRtcSetup.h"
  s.private_header_files = "ios/GravixRtc.h", "ios/audio/*.h"
  s.swift_version = "5.0"
  # Noise suppression studio model (DeepFilterNet3, precompiled Core ML, ~2.7 MB) + licences.
  s.resource_bundles = { "gravix_rtc_ns" => ["ios/resources/ns/*"] }
  s.pod_target_xcconfig  = {
    "DEFINES_MODULE" => "YES",
    "HEADER_SEARCH_PATHS" => '"$(PODS_TARGET_SRCROOT)/ios/gxcore/apple/include" "$(PODS_TARGET_SRCROOT)/ios/gxcore/apple/shim"',
    "SWIFT_INCLUDE_PATHS" => '"$(PODS_TARGET_SRCROOT)/ios/gxcore/apple/include"',
    # The audio cores run on the real-time capture thread: optimised in Debug too.
    "GCC_OPTIMIZATION_LEVEL" => "2",
  }
  s.frameworks   = "AVFAudio", "AVKit", "AVFoundation", "AudioToolbox", "CoreML", "Accelerate", "Network"

  # The WebRTC framework react-native-webrtc 155 links (RTCAudioSession,
  # RTCAudioSessionConfiguration), same constraint as its podspec. Not the
  # react-native-webrtc pod itself: it defines no module, and nothing here
  # imports its headers.
  s.dependency "JitsiWebRTC", "~> 155.0.0"

  install_modules_dependencies(s)
end
