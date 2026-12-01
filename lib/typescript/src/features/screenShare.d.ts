/**
 * Screen share needs a foreground service (Android MediaProjection) or a
 * broadcast upload extension (iOS). react-native-webrtc has the
 * capture parts; the Gravix wiring (service, extension, app-group setup) is
 * not done yet. `localParticipant.setScreenShareEnabled` may work on Android
 * when the app declares the media-projection service itself.
 */
export declare const GravixScreenShare: {
    start(): Promise<void>;
    stop(): Promise<void>;
};
//# sourceMappingURL=screenShare.d.ts.map