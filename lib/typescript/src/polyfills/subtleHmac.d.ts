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
declare const KEY_BYTES: unique symbol;
type ShimKey = {
    type: 'secret';
    algorithm: {
        name: 'HMAC';
    };
    [KEY_BYTES]: Uint8Array;
};
export declare const gravixSubtleHmac: {
    __gravixShim: true;
    importKey(format: string, keyData: unknown, algorithm: unknown, _extractable: boolean, _usages: string[]): Promise<ShimKey>;
    sign(algorithm: unknown, key: ShimKey, data: unknown): Promise<ArrayBuffer>;
    verify: () => Promise<never>;
    digest: () => Promise<never>;
    encrypt: () => Promise<never>;
    decrypt: () => Promise<never>;
    deriveKey: () => Promise<never>;
    deriveBits: () => Promise<never>;
    generateKey: () => Promise<never>;
    exportKey: () => Promise<never>;
    wrapKey: () => Promise<never>;
    unwrapKey: () => Promise<never>;
};
/** Installs the shim when there is no `crypto.subtle`. Returns whether it did. */
export declare function installSubtleHmacShim(): boolean;
export {};
//# sourceMappingURL=subtleHmac.d.ts.map