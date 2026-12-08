// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import Foundation
@_implementationOnly import gxns

/// The package's native log gate (0.6.3): every NSLog line of this package
/// checks it, at the SDK log level JS sets (`gravixSetLogLevel` /
/// `registerGlobals({ logLevel })` -> `setNativeLogLevel`).
///
/// off < error < warn < info < debug. Default off: nothing prints until JS
/// sets a level (JS applies `info` in a debug build, `off` in a release build).
/// The level is an atomic (gxns_flag): read from the audio threads.
@objc(GxNativeLog)
public final class GxNativeLog: NSObject {
    @objc public static let off = 0
    @objc public static let error = 1
    @objc public static let warn = 2
    @objc public static let info = 3
    @objc public static let debug = 4

    private static let current: OpaquePointer = gxns_flag_new(0)!

    /// `off` / `error` / `warn` / `info` / `debug` (case ignored); anything else = off.
    @objc public static func levelFromName(_ name: String?) -> Int {
        switch name?.trimmingCharacters(in: .whitespaces).lowercased() {
        case "error": return error
        case "warn": return warn
        case "info": return info
        case "debug": return debug
        default: return off
        }
    }

    @objc public static func setLevelName(_ name: String?) {
        gxns_flag_set(current, Int32(levelFromName(name)))
    }

    @objc public static var level: Int { Int(gxns_flag_get(current)) }

    /// Whether a line at `at` (error..debug) is printed at the current level.
    @objc public static func allows(_ at: Int) -> Bool {
        at > off && Int(gxns_flag_get(current)) >= at
    }

    /// NSLog(`message`) if the level allows `at`; the message is not built otherwise.
    static func log(_ at: Int, _ message: @autoclosure () -> String) {
        if allows(at) { NSLog("%@", message()) }
    }
}
