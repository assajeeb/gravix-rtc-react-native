/**
 * UTF-8 TextEncoder/TextDecoder for runtimes that lack them (older Hermes has
 * TextEncoder only; @bufbuild/protobuf in gravix-rtc decodes signalling strings
 * with TextDecoder). Installed only when missing.
 */
declare function encodeUtf8(input: string): Uint8Array;
declare function decodeUtf8(bytes: Uint8Array, dropBom?: boolean, fatal?: boolean): string;
declare class GravixTextEncoder {
    readonly encoding = "utf-8";
    encode(input?: string): Uint8Array;
}
/** WHATWG TextDecoder, utf-8 only, with `fatal`, `ignoreBOM` and `{stream}`. */
declare class GravixTextDecoder {
    readonly encoding = "utf-8";
    readonly fatal: boolean;
    readonly ignoreBOM: boolean;
    private pending;
    private started;
    constructor(label?: string, options?: {
        fatal?: boolean;
        ignoreBOM?: boolean;
    });
    decode(input?: ArrayBuffer | ArrayBufferView, options?: {
        stream?: boolean;
    }): string;
    private reset;
}
export declare function installTextCoding(): void;
export declare const __test: {
    encodeUtf8: typeof encodeUtf8;
    decodeUtf8: typeof decodeUtf8;
    GravixTextDecoder: typeof GravixTextDecoder;
    GravixTextEncoder: typeof GravixTextEncoder;
};
export {};
//# sourceMappingURL=textCoding.d.ts.map