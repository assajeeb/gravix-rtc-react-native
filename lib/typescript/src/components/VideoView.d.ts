import { type ElementInfo, type VideoTrack } from 'gravix-rtc';
import { type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import type { TrackReference } from '../hooks/types.js';
export type VideoViewProps = {
    /** The track to show: a track reference (from `useTracks`) or a video track. */
    trackRef?: TrackReference;
    videoTrack?: VideoTrack;
    style?: StyleProp<ViewStyle>;
    objectFit?: 'cover' | 'contain';
    /** Mirror horizontally (front camera self-view). */
    mirror?: boolean;
    zOrder?: number;
    /**
     * Whether the view is on screen. With adaptive stream on (the gravix-rtc
     * default for remote video), a hidden view lets the server pause that video;
     * pass false from list viewability callbacks. Default true.
     */
    visible?: boolean;
    /**
     * Whether this view is shown in picture-in-picture now. A remote video in
     * PiP is never paused, also while the app is in the background (Android
     * PiP pauses the activity, so the app reads as backgrounded). Pass it from
     * your PiP state; for Android's whole-activity PiP you can instead call
     * `setGravixPictureInPicture(true/false)` once. Default false.
     */
    pictureInPicture?: boolean;
};
/**
 * Renders a local or remote video track with `RTCView`, and reports its size
 * and visibility to the track so adaptive stream picks the right layer.
 */
export declare function VideoView({ trackRef, videoTrack: videoTrackProp, style, objectFit, mirror, zOrder, visible, pictureInPicture, }: VideoViewProps): import("react").JSX.Element;
/**
 * Run-time switches for `VideoView`. `remountOnTrackChange` (default true,
 * 0.8.0): remount the native view when the shown track changes, so a
 * resubscribe on the same stream id cannot leave a frozen or black picture.
 * `false` = no remount (rollback; the stream is still read at render time); also `registerGlobals({ videoViewRemount: false })`.
 * `renderPresence` (default true, 0.8.0): keep the `gravixRenderers` count on remote tracks
 * (see {@link gravixRenderersOf}); `false` = no count (rollback; also
 * `registerGlobals({ videoViewRenderPresence: false })`). Read when a view mounts or its
 * track / visibility changes.
 */
export declare const gravixVideoView: {
    remountOnTrackChange: boolean;
    renderPresence: boolean;
};
/**
 * Render presence (0.8.0): how many visible `VideoView`s show this remote track now, kept on
 * the track as `gravixRenderers`. gravix-rtc's receive watcher reads it the way it reads
 * `attachedElements` on the web: a track whose count went to 0 is drawn by nobody, so flat
 * frames there are not a stuck stream (with adaptive stream off nothing else tells it). A
 * track no VideoView ever showed (an app drawing its own RTCView) has no count and stays
 * watched. `undefined` = never counted.
 */
export declare function gravixRenderersOf(track: object | undefined): number | undefined;
/**
 * Tells every `VideoView` that the app is (or is no longer) in
 * picture-in-picture, e.g. from Android's `onPictureInPictureModeChanged`.
 * Remote videos in PiP are never paused, also while the app reads as
 * backgrounded. The per-view `pictureInPicture` prop does the same for one
 * view.
 */
export declare function setGravixPictureInPicture(on: boolean): void;
/** The adaptive-stream "element" of a native view (size + visibility). @internal */
export declare class VideoViewElementInfo implements ElementInfo {
    element: object;
    id?: string;
    private _width;
    private _height;
    private _observing;
    visible: boolean;
    visibilityChangedAt: number | undefined;
    pictureInPicture: boolean;
    handleResize?: () => void;
    handleVisibilityChanged?: () => void;
    width: () => number;
    height: () => number;
    observe(): void;
    stopObserving(): void;
    onLayout(event: LayoutChangeEvent): void;
    onPictureInPicture(on: boolean): void;
    onVisibility(isVisible: boolean): void;
}
//# sourceMappingURL=VideoView.d.ts.map