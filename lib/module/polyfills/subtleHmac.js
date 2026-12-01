"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { hmacSha256 } from "./sha256.js";

/**
 * A `crypto.subtle` stand-in for Hermes that supports exactly what
 * gravix-rtc's `createToken` (local HS256 join tokens) needs:
 * `importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, ...)` and
 * `sign('HMAC', key, data)`. Every other call rejects with NotSupportedError,
 * so E2EE (which needs AES-GCM/HKDF) still reports itself unsupported.
 *
 * Installed by `registerGlobals()` only when `globalThis.crypto.subtle` is
 * missing; a real WebCrypto (e.g. a native polyfill) always wins.
 */

const KEY_BYTES = Symbol('gravixHmacKey');
function toBytes(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  throw new TypeError('Expected a BufferSource');
}
function notSupported(op) {
  const Err = globalThis.DOMException;
  const msg = `crypto.subtle.${op} is not available in React Native (gravix-rtc-react-native ships only HMAC-SHA256)`;
  return Promise.reject(Err ? new Err(msg, 'NotSupportedError') : new Error(msg));
}
function algName(alg) {
  return typeof alg === 'string' ? alg : String(alg?.name ?? '');
}
function hashName(alg) {
  const hash = alg?.hash;
  return typeof hash === 'string' ? hash : String(hash?.name ?? '');
}
export const gravixSubtleHmac = {
  __gravixShim: true,
  importKey(format, keyData, algorithm, _extractable, _usages) {
    if (format !== 'raw' || algName(algorithm).toUpperCase() !== 'HMAC' || hashName(algorithm).toUpperCase() !== 'SHA-256') {
      return notSupported(`importKey(${format}, ${algName(algorithm)})`);
    }
    // Copy: the caller may reuse its buffer.
    const bytes = new Uint8Array(toBytes(keyData));
    return Promise.resolve({
      type: 'secret',
      algorithm: {
        name: 'HMAC'
      },
      [KEY_BYTES]: bytes
    });
  },
  sign(algorithm, key, data) {
    if (algName(algorithm).toUpperCase() !== 'HMAC' || !key || !(KEY_BYTES in key)) {
      return notSupported(`sign(${algName(algorithm)})`);
    }
    const sig = hmacSha256(key[KEY_BYTES], toBytes(data));
    return Promise.resolve(sig.buffer.slice(sig.byteOffset, sig.byteOffset + sig.byteLength));
  },
  verify: () => notSupported('verify'),
  digest: () => notSupported('digest'),
  encrypt: () => notSupported('encrypt'),
  decrypt: () => notSupported('decrypt'),
  deriveKey: () => notSupported('deriveKey'),
  deriveBits: () => notSupported('deriveBits'),
  generateKey: () => notSupported('generateKey'),
  exportKey: () => notSupported('exportKey'),
  wrapKey: () => notSupported('wrapKey'),
  unwrapKey: () => notSupported('unwrapKey')
};

/** Installs the shim when there is no `crypto.subtle`. Returns whether it did. */
export function installSubtleHmacShim() {
  const g = globalThis;
  if (!g.crypto) {
    g.crypto = {};
  }
  if (g.crypto.subtle) return false;
  try {
    g.crypto.subtle = gravixSubtleHmac;
  } catch {
    Object.defineProperty(g.crypto, 'subtle', {
      value: gravixSubtleHmac,
      configurable: true
    });
  }
  return true;
}
//# sourceMappingURL=subtleHmac.js.map