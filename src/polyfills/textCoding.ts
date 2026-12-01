// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * UTF-8 TextEncoder/TextDecoder for runtimes that lack them (older Hermes has
 * TextEncoder only; @bufbuild/protobuf in gravix-rtc decodes signalling strings
 * with TextDecoder). Installed only when missing.
 */

/* eslint-disable no-bitwise */
function encodeUtf8(input: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let c = input.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < input.length) {
      const d = input.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    } else if (c >= 0xd800 && c <= 0xdfff) {
      c = 0xfffd;
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000)
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else
      out.push(
        0xf0 | (c >> 18),
        0x80 | ((c >> 12) & 63),
        0x80 | ((c >> 6) & 63),
        0x80 | (c & 63)
      );
  }
  return new Uint8Array(out);
}

class FatalDecodeError extends TypeError {
  constructor() {
    super('TextDecoder: the encoded data was not valid utf-8');
  }
}

function decodeUtf8(bytes: Uint8Array, dropBom = true, fatal = false): string {
  let out = '';
  let i = 0;
  // A BOM at the start is dropped, as TextDecoder does by default.
  if (dropBom && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    i = 3;
  const chunk: number[] = [];
  const flush = () => {
    out += String.fromCharCode.apply(null, chunk);
    chunk.length = 0;
  };
  while (i < bytes.length) {
    const b = bytes[i]!;
    let cp = 0xfffd;
    let need = 0;
    if (b < 0x80) {
      cp = b;
    } else if (b >= 0xc2 && b < 0xe0) {
      need = 1;
      cp = b & 0x1f;
    } else if (b >= 0xe0 && b < 0xf0) {
      need = 2;
      cp = b & 0x0f;
    } else if (b >= 0xf0 && b < 0xf5) {
      need = 3;
      cp = b & 0x07;
    }
    i++;
    let ok = true;
    for (let k = 0; k < need; k++) {
      const n = bytes[i];
      if (n === undefined || (n & 0xc0) !== 0x80) {
        ok = false;
        break;
      }
      cp = (cp << 6) | (n & 0x3f);
      i++;
    }
    if (
      !ok ||
      (need === 2 && cp < 0x800) ||
      (need === 3 && (cp < 0x10000 || cp > 0x10ffff)) ||
      (cp >= 0xd800 && cp <= 0xdfff) ||
      (need === 0 && b >= 0x80)
    ) {
      if (fatal) throw new FatalDecodeError();
      cp = 0xfffd;
    }
    if (cp >= 0x10000) {
      cp -= 0x10000;
      chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      chunk.push(cp);
    }
    if (chunk.length > 4096) flush();
  }
  flush();
  return out;
}
/* eslint-enable no-bitwise */

class GravixTextEncoder {
  readonly encoding = 'utf-8';
  encode(input = ''): Uint8Array {
    return encodeUtf8(String(input));
  }
}

/**
 * Length of an incomplete UTF-8 sequence at the end of [b] (0..3): the bytes
 * a streaming decode keeps for the next chunk.
 */
function incompleteTail(b: Uint8Array): number {
  for (let back = 1; back <= Math.min(3, b.length); back++) {
    const x = b[b.length - back]!;
    if (x >= 0x80 && x < 0xc0) continue; // continuation: look further back
    const need = x >= 0xf0 && x < 0xf5 ? 3 : x >= 0xe0 ? 2 : x >= 0xc2 ? 1 : 0;
    return need >= back ? back : 0;
  }
  return 0;
}

/** WHATWG TextDecoder, utf-8 only, with `fatal`, `ignoreBOM` and `{stream}`. */
class GravixTextDecoder {
  readonly encoding = 'utf-8';
  readonly fatal: boolean;
  readonly ignoreBOM: boolean;
  private pending: Uint8Array = new Uint8Array(0);
  private started = false;
  constructor(
    label = 'utf-8',
    options: { fatal?: boolean; ignoreBOM?: boolean } = {}
  ) {
    const l = String(label).toLowerCase();
    if (l !== 'utf-8' && l !== 'utf8' && l !== 'unicode-1-1-utf-8') {
      throw new RangeError(
        `TextDecoder: only utf-8 is supported, got '${label}'`
      );
    }
    this.fatal = options.fatal === true;
    this.ignoreBOM = options.ignoreBOM === true;
  }
  decode(
    input?: ArrayBuffer | ArrayBufferView,
    options: { stream?: boolean } = {}
  ): string {
    let bytes = !input
      ? new Uint8Array(0)
      : input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (this.pending.length > 0) {
      const joined = new Uint8Array(this.pending.length + bytes.length);
      joined.set(this.pending, 0);
      joined.set(bytes, this.pending.length);
      bytes = joined;
    }
    const stream = options.stream === true;
    let keep = stream ? incompleteTail(bytes) : 0;
    // a stream start may still be a partial BOM
    if (stream && !this.started && bytes.length < 3) keep = bytes.length;
    const body = keep > 0 ? bytes.subarray(0, bytes.length - keep) : bytes;
    this.pending =
      keep > 0 ? bytes.slice(bytes.length - keep) : new Uint8Array(0);
    const dropBom = !this.ignoreBOM && !this.started;
    if (body.length > 0) this.started = true;
    let out: string;
    try {
      out = decodeUtf8(body, dropBom, this.fatal);
    } catch (e) {
      this.reset();
      throw e;
    }
    if (!stream) this.reset();
    return out;
  }
  private reset(): void {
    this.pending = new Uint8Array(0);
    this.started = false;
  }
}

export function installTextCoding(): void {
  const g = globalThis as { TextEncoder?: unknown; TextDecoder?: unknown };
  if (typeof g.TextEncoder === 'undefined') g.TextEncoder = GravixTextEncoder;
  if (typeof g.TextDecoder === 'undefined') g.TextDecoder = GravixTextDecoder;
}

export const __test = {
  encodeUtf8,
  decodeUtf8,
  GravixTextDecoder,
  GravixTextEncoder,
};
