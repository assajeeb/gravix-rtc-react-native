// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.
'use strict';

// Stands in for gravix-rtc/noise (browser AudioWorklet + WASM) in React Native
// bundles; see ./index.js. Importing it fails, which gravix-rtc treats as
// "web noise suppression unavailable".
throw new Error(
  'gravix-rtc/noise (web WASM noise suppression) is not available in React Native; ' +
    'use GravixNoiseSuppression from gravix-rtc-react-native'
);
