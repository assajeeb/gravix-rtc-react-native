/** Sets the volume (0..10) for remote audio tracks subscribed after this call. */
export declare function setDefaultRemoteVolume(volume: number): void;
export declare function getDefaultRemoteVolume(): number;
/** Applies the default volume to one subscribed track. Never throws. */
export declare function applyDefaultRemoteVolume(track: unknown): void;
/** Taps [RoomClass]'s `emit` for `trackSubscribed`. Idempotent; the original emit always runs. */
export declare function installRemoteVolumeHook(RoomClass: unknown): boolean;
//# sourceMappingURL=remoteVolume.d.ts.map