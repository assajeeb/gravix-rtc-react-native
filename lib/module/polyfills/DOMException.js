"use strict";

// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

/** DOMException is missing in some React Native runtimes; gravix-rtc and fetch/AbortController use it. */
export function installDOMException() {
  const g = globalThis;
  if (typeof g.DOMException !== 'undefined') return;
  class GravixDOMException extends Error {
    constructor(message = '', name) {
      super(message);
      this.message = message;
      this.name = name ?? 'Error';
      this.code = 0;
      Object.setPrototypeOf(this, GravixDOMException.prototype);
    }
  }
  g.DOMException = GravixDOMException;
}
//# sourceMappingURL=DOMException.js.map