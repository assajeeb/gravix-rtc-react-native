/**
 * Native-only Gravix features (Flutter gravix_rtc parity). Each one is gated
 * on a per-platform capability the native module reports; while it is false,
 * every call of that feature throws {@link GravixUnsupportedError}.
 *
 * Keep in sync with `NATIVE_FEATURES` in the Android `GravixRtcModule.kt` and
 * `GravixNativeFeatures()` in the iOS `GravixRtc.mm`.
 */
export declare const NATIVE_FEATURES: readonly ["voiceEffects", "roomMusic", "muteReleasesMic", "noiseSuppression", "singerMode", "audioScenario", "screenShareService"];
export type GravixNativeFeature = (typeof NATIVE_FEATURES)[number];
export interface GravixCapabilities {
    /** 'android' | 'ios' | another `Platform.OS`. */
    platform: string;
    /** Version of the linked native module, or null when it is not linked. */
    nativeVersion: string | null;
    /** Whether `GravixRtc.setup` (Android) / `GravixRtcSetup.setup` (iOS) ran. */
    setUp: boolean;
    features: Record<GravixNativeFeature, boolean>;
}
/** Thrown by a native-only feature on a platform where it is not implemented yet. */
export declare class GravixUnsupportedError extends Error {
    readonly code: "not_supported_on_platform";
    readonly feature: GravixNativeFeature;
    readonly operation: string;
    readonly platform: string;
    constructor(feature: GravixNativeFeature, operation: string, platform: string);
}
/** The native capability map (read once, then cached). Without the native module every feature is false. */
export declare function getCapabilities(): GravixCapabilities;
/** Whether a native-only feature is available on this platform. */
export declare function isFeatureSupported(feature: GravixNativeFeature): boolean;
/**
 * Throws {@link GravixUnsupportedError} while `feature` is not supported here.
 * When the native side reports it supported but this JS layer has no binding
 * for `operation` yet, that is an SDK bug, reported as a plain Error.
 */
export declare function unsupported(feature: GravixNativeFeature, operation: string): never;
/** Async form of {@link unsupported} for promise-returning APIs. */
export declare function unsupportedAsync(feature: GravixNativeFeature, operation: string): Promise<never>;
/** Test hook. @internal */
export declare function __resetCapabilitiesForTests(): void;
//# sourceMappingURL=unsupported.d.ts.map