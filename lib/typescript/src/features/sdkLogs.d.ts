/** off < error < warn < info < debug. */
export type GravixLogLevel = 'off' | 'error' | 'warn' | 'info' | 'debug';
/** true in a debug (Metro / `__DEV__`) build; false in a release build. */
export declare function gravixIsDebugBuild(): boolean;
/** The optional effects package's log gate (react-native-gravix-effects 1.6.1+). */
type EffectsLogApi = {
    GravixEffects?: {
        setLogLevel?: (level: string) => Promise<boolean>;
    };
};
/** Test seam: replaces the effects package (null = not installed; undefined = the real one). @internal */
export declare function setSdkLogsEffectsModuleForTesting(m: EffectsLogApi | null | undefined): void;
/** The SDK's log level now. */
export declare function gravixLogLevel(): GravixLogLevel;
/** Whether a line at `at` is printed at the current level. */
export declare function gravixLogAllows(at: Exclude<GravixLogLevel, 'off'>): boolean;
/** Prints one SDK line at `at` (console.log / warn / error) if the level allows it. */
export declare function gravixLog(at: Exclude<GravixLogLevel, 'off'>, message: string): void;
/**
 * Sets the SDK's log level: `off` (nothing), `error`, `warn`, `info` (the
 * SDK's step lines) or `debug` (also react-native-webrtc's own debug lines).
 */
export declare function gravixSetLogLevel(level: GravixLogLevel): void;
/** Applies the level for this build unless the app set one. Called when the package loads. */
export declare function applyDefaultSdkLogs(): void;
export {};
//# sourceMappingURL=sdkLogs.d.ts.map