/** @internal GravixRoomCamera: its effect camera is open (true) or closed (false). */
export declare function gravixMarkEffectCamera(owner: object, room: unknown, open: boolean): void;
/** Whether a Gravix effect camera holds the device camera now. */
export declare function gravixEffectCameraOpen(): boolean;
/** @internal diagnostics: called with the room of each open effect camera on a block. */
export declare function onGravixCameraGuardBlocked(fn: (room: unknown) => void): () => void;
/** Turns the guard on or off (default on). */
export declare function gravixSetCameraGuard(on: boolean): void;
/** Pure decision: block a request for video while an effect camera is open. */
export declare function gravixCameraGuardBlocks(constraints: unknown, effectCameraOpen: boolean, on?: boolean): boolean;
export declare const GRAVIX_CAMERA_GUARD_MESSAGE = "Camera request refused: GravixRoomCamera is live with an effect (beauty) camera, and a second camera request would take the camera away from the live. Use the GravixRoomCamera (its published camera track, switchCamera(), setCameraEnabled()) instead of getUserMedia({ video }), or turn this off with registerGlobals({ cameraGuard: false }).";
/**
 * Wraps `navigator.mediaDevices.getUserMedia` (outermost) and
 * react-native-webrtc's own `mediaDevices.getUserMedia` (apps that import it
 * directly). Idempotent. Returns whether the navigator one is installed.
 */
export declare function installGravixCameraGuard(): boolean;
/** @internal tests: forget every open mark. */
export declare function gravixResetCameraGuardForTesting(): void;
//# sourceMappingURL=cameraGuard.d.ts.map