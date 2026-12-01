// Copyright (c) 2024-2026 Gravity Compile. MIT License; see LICENSE.

import AVFoundation
import Foundation

/// Room music on iOS, React Native port of the Flutter `GravixMusicMixer`
/// (gravix_rtc 0.12.2), post-effect route only.
///
/// The song is mixed AFTER noise suppression and the voice effect, inside the
/// APM capture post-processing slot (`GxMusicPost`), so the effect stays on the
/// voice while a song plays and `setMicVolume` / `setDucking` work. The host
/// hears the song through GxAudioDevice, which mixes `GxMusicPost.monitorRead`
/// into the playout block (the voice processing unit then cancels it from the mic).
///
/// Not ported: `postMix: false` (the 0.11 input-mixer route, a rollback path
/// in Flutter) answers `UNSUPPORTED`. A mic mute on iOS silences the song for
/// listeners too (iOS has no voice-only mute; see docs/IOS_NATIVE_HOOKS.md).
///
/// Methods: start {source, musicVolume, micVolume, ducking, duckLevel, monitor,
/// loop} -> {durationMs, mixRoute}, setLoop {on}, setMicVolume {volume},
/// setDucking {on, level}, pause / resume / stop, setVolume {volume},
/// seekTo {positionMs}, isActive -> Bool, getState -> map. Event: music.onCompleted.
@available(iOS 13.0, *)
final class GxMusicController: NSObject {
    static let shared = GxMusicController()

    private let lock = NSRecursiveLock()

    /// The post route keeps noise suppression and the voice effect ON while a
    /// song plays (the song joins after them): unlike the 0.11 input-mixer
    /// route, it never calls GxNoiseProcessor.musicSession (Flutter 0.12.0).
    private var post = false

    // MARK: - JS methods

    func handle(_ call: GxMethodCall, result: @escaping GxResult) {
        let args = (call.arguments as? [String: Any?]) ?? [:]
        switch call.method {
        case "start":
            guard let path = (args["source"] as? String) ?? (args["path"] as? String), !path.isEmpty else {
                result(GxError(code: "OPEN_FAILED", message: "no source", details: nil))
                return
            }
            if let postMix = args["postMix"] as? Bool, !postMix {
                result(GxError(code: "UNSUPPORTED", message: "postMix: false (input-mixer route) is not available in React Native", details: nil))
                return
            }
            let gain = ((args["musicVolume"] as? NSNumber) ?? (args["gain"] as? NSNumber))?.floatValue ?? 1.0
            do {
                let dur = try startPost(path: path, gain: gain,
                                        monitor: (args["monitor"] as? Bool) ?? true,
                                        loop: (args["loop"] as? Bool) ?? false,
                                        micGain: (args["micVolume"] as? NSNumber)?.floatValue ?? 1.0,
                                        ducking: (args["ducking"] as? Bool) ?? false,
                                        duckLevel: (args["duckLevel"] as? NSNumber)?.floatValue ?? 0.35)
                result(["durationMs": dur, "mixRoute": "post"])
            } catch {
                result(GxError(code: "OPEN_FAILED", message: error.localizedDescription, details: nil))
            }
        case "setLoop":
            GxMusicPost.shared.setLoop((args["on"] as? Bool) ?? false)
            result(nil)
        case "setMicVolume":
            GxMusicPost.shared.setMicGain(Self.clampGain((args["volume"] as? NSNumber)?.floatValue ?? 1.0))
            result(nil)
        case "setDucking":
            GxMusicPost.shared.setDucking((args["on"] as? Bool) ?? false,
                                          level: Self.clampDuck((args["level"] as? NSNumber)?.floatValue ?? 0.35))
            result(nil)
        case "pause":
            GxMusicPost.shared.pause(); result(nil)
        case "resume":
            GxMusicPost.shared.resume(); result(nil)
        case "stop":
            stopPost(); result(nil)
        case "setVolume", "setMusicVolume":
            let g = ((args["volume"] as? NSNumber) ?? (args["gain"] as? NSNumber))?.floatValue ?? 1.0
            GxMusicPost.shared.setMusicGain(Self.clampGain(g))
            result(nil)
        case "seekTo", "seek":
            GxMusicPost.shared.seek(toMs: (args["positionMs"] as? NSNumber)?.intValue ?? 0)
            result(nil)
        case "isActive":
            result(isPost)
        case "getState":
            var m = GxMusicPost.shared.state()
            let device = GxIosAudio.isDeviceActive
            m["monitorAttached"] = device && isPost && GxMusicPost.shared.monitorWanted
            m["graphHooked"] = device
            m["slotInstalled"] = GxNoiseProcessor.shared.isInstalled
            result(m)
        default:
            result(GxNotImplemented)
        }
    }

    /// 0...2 (Android parity: the C core amplifies up to 2x).
    static func clampGain(_ g: Float) -> Float { g.isFinite ? min(max(g, 0), 2) : 1 }
    static func clampDuck(_ g: Float) -> Float { g.isFinite ? min(max(g, 0), 1) : 0.35 }

    // MARK: - Post-effect route

    private var isPost: Bool {
        lock.lock(); defer { lock.unlock() }
        return post
    }

    private func startPost(path: String, gain: Float, monitor: Bool, loop: Bool,
                           micGain: Float, ducking: Bool, duckLevel: Float) throws -> Int
    {
        guard let url = Self.fileURL(path) else {
            throw NSError(domain: "GxMusicController", code: 2, userInfo: [NSLocalizedDescriptionKey: "invalid source path"])
        }
        let p = GxMusicPost.shared
        p.onCompleted = { [weak self] in
            guard let self else { return }
            self.lock.lock()
            let was = self.post
            self.post = false
            self.lock.unlock()
            if was { GxEvents.emitMusic("onCompleted", nil) }
        }
        let dur = try p.start(url: url, musicGain: Self.clampGain(gain), micGain: Self.clampGain(micGain),
                              ducking: ducking, duckLevel: Self.clampDuck(duckLevel), monitor: monitor, loop: loop)
        lock.lock()
        post = true
        lock.unlock()
        return dur
    }

    /// `file:///...` URL or a plain path. nil for other schemes (http and
    /// asset URLs must be downloaded / resolved by the app first).
    static func fileURL(_ path: String) -> URL? {
        if path.hasPrefix("file://") {
            if let u = URL(string: path), u.isFileURL { return u }
            // unescaped path (spaces): take it literally
            return URL(fileURLWithPath: String(path.dropFirst("file://".count)))
        }
        if path.contains("://") { return nil }
        return URL(fileURLWithPath: path)
    }

    private func stopPost() {
        lock.lock()
        let was = post
        post = false
        lock.unlock()
        if was { GxMusicPost.shared.stop() }
    }
}
