"use strict";

// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

import { RTCView } from 'react-native-webrtc';
import { LocalVideoTrack, RemoteVideoTrack, TrackEvent } from 'gravix-rtc';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { jsx as _jsx } from "react/jsx-runtime";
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
  visible = true
}) {
  const videoTrack = videoTrackProp ?? trackRef?.publication?.track;
  const [elementInfo] = useState(() => new VideoViewElementInfo());
  useEffect(() => {
    elementInfo.id = videoTrack?.sid;
  }, [elementInfo, videoTrack]);
  const onLayout = useCallback(e => elementInfo.onLayout(e), [elementInfo]);
  useEffect(() => {
    elementInfo.onVisibility(visible);
  }, [elementInfo, visible]);
  const [mediaStream, setMediaStream] = useState(videoTrack?.mediaStream);
  useEffect(() => {
    setMediaStream(videoTrack?.mediaStream);
    if (videoTrack instanceof LocalVideoTrack) {
      const onRestarted = track => setMediaStream(track?.mediaStream);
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
  const streamURL = mediaStream?.toURL?.() ?? '';
  return /*#__PURE__*/_jsx(View, {
    style: [styles.container, style],
    onLayout: onLayout,
    children: /*#__PURE__*/_jsx(RTCView, {
      style: styles.video,
      streamURL: streamURL,
      objectFit: objectFit,
      zOrder: zOrder,
      mirror: mirror
    })
  });
}
const styles = StyleSheet.create({
  container: {
    overflow: 'hidden'
  },
  video: {
    flex: 1,
    width: '100%'
  }
});

/** The adaptive-stream "element" of a native view (size + visibility). @internal */
export class VideoViewElementInfo {
  element = {};
  _width = 0;
  _height = 0;
  _observing = false;
  visible = true;
  pictureInPicture = false;
  width = () => this._width;
  height = () => this._height;
  observe() {
    this._observing = true;
  }
  stopObserving() {
    this._observing = false;
  }
  onLayout(event) {
    const {
      width,
      height
    } = event.nativeEvent.layout;
    this._width = width;
    this._height = height;
    if (this._observing) this.handleResize?.();
  }
  onVisibility(isVisible) {
    if (this.visible !== isVisible) {
      this.visible = isVisible;
      this.visibilityChangedAt = Date.now();
      if (this._observing) this.handleVisibilityChanged?.();
    }
  }
}
//# sourceMappingURL=VideoView.js.map