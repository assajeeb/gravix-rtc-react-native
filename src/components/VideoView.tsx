// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

import { RTCView } from 'react-native-webrtc';
import {
  type ElementInfo,
  LocalVideoTrack,
  RemoteVideoTrack,
  type Track,
  TrackEvent,
  type VideoTrack,
} from 'gravix-rtc';
import { useCallback, useEffect, useState } from 'react';
import {
  type LayoutChangeEvent,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import type { TrackReference } from '../hooks/types';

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
export function VideoView({
  trackRef,
  videoTrack: videoTrackProp,
  style,
  objectFit = 'cover',
  mirror,
  zOrder,
  visible = true,
}: VideoViewProps) {
  const videoTrack = (videoTrackProp ?? trackRef?.publication?.track) as
    VideoTrack | undefined;
  const [elementInfo] = useState(() => new VideoViewElementInfo());

  useEffect(() => {
    elementInfo.id = videoTrack?.sid;
  }, [elementInfo, videoTrack]);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => elementInfo.onLayout(e),
    [elementInfo]
  );

  useEffect(() => {
    elementInfo.onVisibility(visible);
  }, [elementInfo, visible]);

  const [mediaStream, setMediaStream] = useState(videoTrack?.mediaStream);
  useEffect(() => {
    setMediaStream(videoTrack?.mediaStream);
    if (videoTrack instanceof LocalVideoTrack) {
      const onRestarted = (track: Track | null) =>
        setMediaStream(track?.mediaStream);
      videoTrack.on(TrackEvent.Restarted, onRestarted);
      return () => {
        videoTrack.off(TrackEvent.Restarted, onRestarted);
      };
    }
    return undefined;
  }, [videoTrack]);

  useEffect(() => {
    if (videoTrack instanceof RemoteVideoTrack && videoTrack.isAdaptiveStream) {
      videoTrack.observeElementInfo(elementInfo);
      return () => videoTrack.stopObservingElementInfo(elementInfo);
    }
    return undefined;
  }, [videoTrack, elementInfo]);

  const streamURL =
    (
      mediaStream as unknown as { toURL?: () => string } | undefined
    )?.toURL?.() ?? '';
  return (
    <View style={[styles.container, style]} onLayout={onLayout}>
      <RTCView
        style={styles.video}
        streamURL={streamURL}
        objectFit={objectFit}
        zOrder={zOrder}
        mirror={mirror}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden' },
  video: { flex: 1, width: '100%' },
});

/** The adaptive-stream "element" of a native view (size + visibility). @internal */
export class VideoViewElementInfo implements ElementInfo {
  element: object = {};
  id?: string;
  private _width = 0;
  private _height = 0;
  private _observing = false;
  visible = true;
  visibilityChangedAt: number | undefined;
  pictureInPicture = false;
  handleResize?: () => void;
  handleVisibilityChanged?: () => void;
  width = () => this._width;
  height = () => this._height;

  observe(): void {
    this._observing = true;
  }

  stopObserving(): void {
    this._observing = false;
  }

  onLayout(event: LayoutChangeEvent) {
    const { width, height } = event.nativeEvent.layout;
    this._width = width;
    this._height = height;
    if (this._observing) this.handleResize?.();
  }

  onVisibility(isVisible: boolean) {
    if (this.visible !== isVisible) {
      this.visible = isVisible;
      this.visibilityChangedAt = Date.now();
      if (this._observing) this.handleVisibilityChanged?.();
    }
  }
}
