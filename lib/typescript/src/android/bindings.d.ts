import { type GravixNativeFeature } from '../unsupported.js';
import { type GravixAndroidAudioBridge } from './nativeAudio.js';
/** Device event of `GravixAudioModule.kt`: `{ name, payload }`. */
export declare const GRAVIX_AUDIO_EVENT = "GravixAudioEvent";
/** Installs the bridge over the `GravixAudio` TurboModule (Android). Idempotent; false when absent. */
export declare function installGravixAndroidAudioBridge(): boolean;
/** The bridge, installed on first use. Null off Android or without the module. */
export declare function androidAudio(): GravixAndroidAudioBridge | null;
/**
 * The bridge when [feature] runs natively here (Android, `GravixRtc.setup` done,
 * capability flag on), else null: the caller then keeps its `unsupported*()` path.
 */
export declare function androidAudioFor(feature: GravixNativeFeature): GravixAndroidAudioBridge | null;
//# sourceMappingURL=bindings.d.ts.map