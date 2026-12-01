// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Codegen spec of the Android-only `GravixAudio` TurboModule: the native audio
 * features (voice effects, noise suppression, room music, singer capture,
 * mute that releases the mic). One generic call keeps the spec stable while
 * the method set follows the Flutter SDK's channel methods
 * (`android/.../GravixNativeAudio.kt` lists them). Events go out as the
 * device event `GravixAudioEvent` ({ name, payload }).
 *
 * iOS does not register this module (`TurboModuleRegistry.get` returns null).
 * Keep this file free of imports other than `react-native`.
 */
import {
  TurboModuleRegistry,
  type CodegenTypes,
  type TurboModule,
} from 'react-native';

export interface Spec extends TurboModule {
  /** Resolves with the method's result wrapped as `{ value }`. */
  call(
    method: string,
    args: CodegenTypes.UnsafeObject
  ): Promise<CodegenTypes.UnsafeObject>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

export default TurboModuleRegistry.get<Spec>('GravixAudio');
