import { type Spec } from './NativeGravixRtc.js';
export declare const LINKING_ERROR: string;
/** The native module, or null when it is not linked (tests, Expo Go, web). */
export declare function nativeModuleOrNull(): Spec | null;
/** The native module; throws a clear linking error when it is missing. */
export declare function nativeModule(): Spec;
//# sourceMappingURL=module.d.ts.map