// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.
'use strict';

/**
 * Metro config helper for apps using gravix-rtc-react-native.
 *
 *   const { withGravixRtc } = require('gravix-rtc-react-native/metro');
 *   module.exports = withGravixRtc(getDefaultConfig(__dirname));
 *
 * gravix-rtc's web noise-suppression controller lazily does
 * `import('gravix-rtc/noise')` (AudioWorklet + WASM, uses `import.meta`).
 * Metro resolves dynamic imports at build time, and Hermes cannot compile
 * `import.meta`, so that module is swapped for a stub that rejects with a
 * clear error. Native noise suppression is `GravixNoiseSuppression`.
 */
const path = require('path');

const STUBBED = new Set(['gravix-rtc/noise']);
const STUB_PATH = path.join(__dirname, 'noise-stub.js');

function withGravixRtc(config) {
  const resolver = config.resolver || {};
  const upstream = resolver.resolveRequest;
  return {
    ...config,
    resolver: {
      ...resolver,
      resolveRequest(context, moduleName, platform) {
        if (STUBBED.has(moduleName) && platform !== 'web') {
          return { type: 'sourceFile', filePath: STUB_PATH };
        }
        if (upstream) return upstream(context, moduleName, platform);
        return context.resolveRequest(context, moduleName, platform);
      },
    },
  };
}

module.exports = { withGravixRtc, STUBBED_MODULES: [...STUBBED] };
