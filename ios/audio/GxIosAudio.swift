// Copyright (c) 2024-2026 Gravity Compile. MIT License; see LICENSE.

import AVFoundation
import Foundation
@_implementationOnly import gxns

/// Entry points for the Objective-C side (GravixRtcSetup, GxAudioDevice,
/// GravixRtcIosAudio). Swift never calls back into Objective-C, so the audio
/// sources need no React Native or react-native-webrtc headers.
@objc(GxIosAudio)
public final class GxIosAudio: NSObject {
    // MARK: install (GravixRtcSetup, main thread, before React Native starts)

    /// Creates the processor singletons off the audio thread (a `static let`
    /// is initialised lazily on first use, which may allocate).
    @objc public static func prepare() {
        _ = GxNoiseProcessor.shared
        _ = GxVoiceFx.shared
        if #available(iOS 13.0, *) { _ = GxMusicPost.shared }
    }

    /// GravixRtcSetup put the Gravix audio device into react-native-webrtc's
    /// options (`slot` names how).
    @objc public static func markInstalled(slot: String) { GxNoiseProcessor.shared.markInstalled(slot: slot) }

    @objc public static var isProcessingInstalled: Bool { GxNoiseProcessor.shared.isInstalled }

    // MARK: audio device (GxAudioDevice, WebRTC audio device thread)

    private static let deviceActive: OpaquePointer = gxns_flag_new(0)!

    /// The Gravix audio device runs a unit (capture or playout).
    @objc public static var isDeviceActive: Bool { gxns_flag_get(deviceActive) != 0 }
    @objc public static func setDeviceActive(_ on: Bool) { gxns_flag_set(deviceActive, on ? 1 : 0) }

    /// A capture stream starts at `rate` (unit start, route or rate change).
    @objc public static func captureStreamStarted(rate: Int, vpioAgc: String) {
        GxNoiseProcessor.shared.audioProcessingInitialize(sampleRate: rate, channels: 1)
        GxNoiseProcessor.shared.deviceConfiguredInput(rate: rate, vpioAgc: vpioAgc)
    }

    /// Whether the device should switch VPIO's AGC off (ours runs).
    @objc public static var wantsVpioAgcOff: Bool { GxNoiseProcessor.shared.wantsVpioAgcOff }

    // MARK: JS calls

    /// Methods that need the Gravix audio device; without it they answer `not_installed`.
    static let needsSlot: Set<String> = ["fxConfigure", "nsConfigure", "nsSetSingerMode", "music.start"]

    /// Calls `completion(value, nil)` or `completion(nil, [code, message])` on
    /// the main queue.
    @objc public static func call(_ method: String, args: [String: Any]?, completion: @escaping (Any?, [String]?) -> Void) {
        let done: GxResult = { value in
            let finish = {
                if let e = value as? GxError {
                    completion(nil, [e.code, e.message ?? e.code])
                } else {
                    completion(value, nil)
                }
            }
            if Thread.isMainThread { finish() } else { DispatchQueue.main.async(execute: finish) }
        }
        if needsSlot.contains(method), !isProcessingInstalled {
            done(GxError(code: "not_installed",
                         message: "Gravix audio processing is not installed: call GravixRtcSetup.setup() before React Native starts",
                         details: nil))
            return
        }
        if method.hasPrefix("music.") {
            guard #available(iOS 13.0, *) else { done(GxError(code: "UNSUPPORTED", message: "iOS 13+", details: nil)); return }
            GxMusicController.shared.handle(GxMethodCall(method: String(method.dropFirst(6)), arguments: args), result: done)
            return
        }
        let c = GxMethodCall(method: method, arguments: args)
        if GxNoiseProcessor.shared.handle(c, result: done) { return }
        if GxVoiceFx.shared.handle(c, result: done) { return }
        done(GxNotImplemented)
    }
}

// MARK: - Real-time entry points (GxAudioDevice IO threads, plain C calls)

/// One capture block, mono int16-scale floats in place: noise suppression ->
/// voice effect -> room music. No locks or logs; allocation-free except the
/// studio noise suppressor's Core ML prediction (as in the Flutter SDK).
@_cdecl("gx_ios_capture_process")
public func gx_ios_capture_process(_ samples: UnsafeMutablePointer<Float>, _ frames: Int32, _ rate: Int32) {
    GxNoiseProcessor.shared.processCapture(samples, frames: Int(frames), rate: rate)
}

/// The room-music monitor for one playout block (int16-scale floats).
/// Returns 1 when `dst` was filled, 0 when no song with monitor runs.
@_cdecl("gx_ios_monitor_read")
public func gx_ios_monitor_read(_ dst: UnsafeMutablePointer<Float>, _ frames: Int32) -> Int32 {
    if #available(iOS 13.0, *) {
        return GxMusicPost.shared.monitorRead(dst, frames: Int(frames)) ? 1 : 0
    }
    return 0
}
