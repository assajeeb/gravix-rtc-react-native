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
};
/**
 * Renders a local or remote video track with `RTCView`, and reports its size
 * and visibility to the track so adaptive stream picks the right layer.
 */
export declare function VideoView({ trackRef, videoTrack: videoTrackProp, style, objectFit, mirror, zOrder, visible, }: VideoViewProps): import("react").JSX.Element;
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
    onVisibility(isVisible: boolean): void;
}
//# sourceMappingURL=VideoView.d.ts.map