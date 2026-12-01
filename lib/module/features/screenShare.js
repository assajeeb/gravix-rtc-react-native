"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import { unsupportedAsync } from "../unsupported.js";

/**
 * Screen share needs a foreground service (Android MediaProjection) or a
 * broadcast upload extension (iOS). react-native-webrtc has the
 * capture parts; the Gravix wiring (service, extension, app-group setup) is
 * not done yet. `localParticipant.setScreenShareEnabled` may work on Android
 * when the app declares the media-projection service itself.
 */
export const GravixScreenShare = {
  start() {
    return unsupportedAsync('screenShareService', 'start');
  },
  stop() {
    return unsupportedAsync('screenShareService', 'stop');
  }
};
//# sourceMappingURL=screenShare.js.map