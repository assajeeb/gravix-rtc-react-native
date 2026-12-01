// Copyright (c) 2024-2026 Gravity Compile. MIT License; see LICENSE.

import Foundation

// Shared types of the iOS audio bridge (GravixRtcIosAudio). The audio feature
// sources are ported from the Flutter SDK (gravix_rtc 0.12.2, ios/gravix_rtc);
// on react-native-webrtc 155 they run inside the Gravix audio device
// (GxAudioDevice, docs/IOS_NATIVE_HOOKS.md).

/// A call from JS (GravixRtcIosAudio): the Flutter method-call shape.
struct GxMethodCall {
    let method: String
    let arguments: Any?
}

/// A platform error answered to JS (rejects the promise with `code`).
final class GxError: NSObject {
    let code: String
    let message: String?
    let details: Any?
    init(code: String, message: String?, details: Any?) {
        self.code = code
        self.message = message
        self.details = details
    }
}

/// Answered for an unknown method.
let GxNotImplemented = GxError(code: "not_implemented", message: "method not implemented on iOS", details: nil)

/// The reply of a call: a value, nil, or a GxError.
typealias GxResult = (Any?) -> Void

/// Native -> JS events. GravixRtcIosAudio sets `sink` while JS listens; with
/// no listener the events are dropped (the state stays readable by getState).
@objc(GxEvents)
public final class GxEvents: NSObject {
    private static let lock = NSLock()
    private static var _sink: ((String, [String: Any]) -> Void)?

    @objc public static func setSink(_ sink: ((String, [String: Any]) -> Void)?) {
        lock.lock(); _sink = sink; lock.unlock()
    }

    /// `onNsEvent`, `onVoiceEffects`, `onAudioEngineState`, ...
    static func emit(_ name: String, _ body: Any?) {
        lock.lock(); let s = _sink; lock.unlock()
        s?(name, (body as? [String: Any]) ?? [:])
    }

    /// Music events (`onCompleted`) carry the `music.` prefix on the JS side.
    static func emitMusic(_ name: String, _ body: Any?) { emit("music." + name, body) }
}
