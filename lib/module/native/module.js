"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { Platform } from 'react-native';
import NativeGravixRtc from "./NativeGravixRtc.js";
export const LINKING_ERROR = "The package 'gravix-rtc-react-native' doesn't seem to be linked. Make sure:\n\n" + Platform.select({
  ios: "- You have run 'pod install'\n",
  default: ''
}) + '- You rebuilt the app after installing the package\n' + '- You are not using Expo Go (a development build works)\n';

/** The native module, or null when it is not linked (tests, Expo Go, web). */
export function nativeModuleOrNull() {
  return NativeGravixRtc ?? null;
}

/** The native module; throws a clear linking error when it is missing. */
export function nativeModule() {
  const m = nativeModuleOrNull();
  if (!m) throw new Error(LINKING_ERROR);
  return m;
}
//# sourceMappingURL=module.js.map