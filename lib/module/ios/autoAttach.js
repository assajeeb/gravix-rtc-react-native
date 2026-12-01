"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { iosAttach, iosAudioModule } from "./iosAudio.js";

// iOS: put the audio engine graph hook in place as soon as the SDK is
// imported, before any mic or connect, so the room-music monitor sees the
// first engine configure. No-op elsewhere; errors are left to the first
// feature call, which attaches again.
if (iosAudioModule()) {
  iosAttach().catch(() => {});
}
//# sourceMappingURL=autoAttach.js.map