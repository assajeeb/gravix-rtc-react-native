"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Side-effect module, imported by src/index.tsx BEFORE the gravix-rtc core is
 * re-exported: the core uses `new TextDecoder()` and `extends DOMException` at
 * module scope and `instanceof Event` in its connect path, and Hermes / React
 * Native 0.83 have none of them (Fable B1, M1). Each install keeps a
 * runtime-provided global. The rest of the polyfills stay in registerGlobals().
 */
import { installDOMException } from "./DOMException.js";
import { installEvent } from "./event.js";
import { installTextCoding } from "./textCoding.js";
installDOMException();
installTextCoding();
installEvent();
//# sourceMappingURL=early.js.map