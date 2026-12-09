// Copyright 2023-2026 LiveKit, Inc.
// Modifications Copyright 2026 Gravity Compile.
// Licensed under the Apache License, Version 2.0; see LICENSES/Apache-2.0.txt.

import { RTCView } from 'react-native-webrtc';
import {
  type ElementInfo,
  LocalVideoTrack,
  RemoteVideoTrack,
  TrackEvent,
  type VideoTrack,
} from 'gravix-rtc';
import {
  useCallback,
  useEffect,
  useReducer,
  useState,
  useSyncExternalStore,
} from 'react';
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
export function VideoView({
  trackRef,
  videoTrack: videoTrackProp,
  style,
  objectFit = 'cover',
  mirror,
  zOrder,
  visible = true,
  pictureInPicture = false,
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

  const appPip = useSyncExternalStore(subscribePip, readPip, readPip);
  useEffect(() => {
    elementInfo.onPictureInPicture(pictureInPicture || appPip);
  }, [elementInfo, pictureInPicture, appPip]);

  // Read the stream at render time instead of mirroring it into state: the
  // state copy lagged one render behind a track swap, so a new view could be
  // handed the previous track's stream URL first. A local restart swaps the
  // track's MediaStream in place, so it only needs a re-render.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (videoTrack instanceof LocalVideoTrack) {
      const onRestarted = () => rerender();
      videoTrack.on(TrackEvent.Restarted, onRestarted);
      return () => {
        videoTrack.off(TrackEvent.Restarted, onRestarted);
      };
    }
    return undefined;
  }, [videoTrack]);
  const mediaStream = videoTrack?.mediaStream;

  useEffect(() => {
    if (videoTrack instanceof RemoteVideoTrack && videoTrack.isAdaptiveStream) {
      videoTrack.observeElementInfo(elementInfo);
      return () => videoTrack.stopObservingElementInfo(elementInfo);
    }
    return undefined;
  }, [videoTrack, elementInfo]);

  // render presence for the core's receive watcher (see gravixRenderersOf)
  useEffect(() => {
    if (
      gravixVideoView.renderPresence &&
      visible &&
      videoTrack instanceof RemoteVideoTrack
    ) {
      return markRendered(videoTrack);
    }
    return undefined;
  }, [videoTrack, visible]);

  const streamURL =
    (
      mediaStream as unknown as { toURL?: () => string } | undefined
    )?.toURL?.() ?? '';
  return (
    <View style={[styles.container, style]} onLayout={onLayout}>
      <RTCView
        // Remount the native view whenever the track changes. The SFU reuses
        // the stream id on a resubscribe, react-native-webrtc reuses the
        // MediaStream (and its URL) by that id, and the native WebRTCView
        // returns early from setStreamURL when the URL is unchanged, so a
        // surviving view stayed bound to the removed track: frozen last frame
        // or black until a rejoin (2026-12-09 QudaLive report). A fresh view
        // binds the stream's current video track. Size and visibility live on
        // the outer View, so adaptive stream sees no 0x0 or hidden blip.
        key={videoTrackKey(videoTrack)}
        style={styles.video}
        streamURL={streamURL}
        objectFit={objectFit}
        zOrder={zOrder}
        mirror={mirror}
      />
    </View>
  );
}

// Object identity, not ids: a new RemoteVideoTrack (each subscribe) remounts
// even if an id repeats; the same objects re-rendering do not. A local restart
// (new MediaStreamTrack) also remounts: it changes the URL anyway, so the only
// cost is one native view recreate on the self-view. @internal
const objectKeys = new WeakMap<object, number>();
let nextObjectKey = 0;
function objectKey(o: object | undefined): string {
  if (!o) return '-';
  let k = objectKeys.get(o);
  if (k === undefined) {
    k = ++nextObjectKey;
    objectKeys.set(o, k);
  }
  return String(k);
}

function videoTrackKey(track: VideoTrack | undefined): string {
  if (!gravixVideoView.remountOnTrackChange) return 'rtc';
  return `${objectKey(track)}:${objectKey(track?.mediaStreamTrack)}`;
}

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
export const gravixVideoView = {
  remountOnTrackChange: true,
  renderPresence: true,
};

/**
 * Render presence (0.8.0): how many visible `VideoView`s show this remote track now, kept on
 * the track as `gravixRenderers`. gravix-rtc's receive watcher reads it the way it reads
 * `attachedElements` on the web: a track whose count went to 0 is drawn by nobody, so flat
 * frames there are not a stuck stream (with adaptive stream off nothing else tells it). A
 * track no VideoView ever showed (an app drawing its own RTCView) has no count and stays
 * watched. `undefined` = never counted.
 */
export function gravixRenderersOf(
  track: object | undefined
): number | undefined {
  const n = (track as { gravixRenderers?: unknown } | undefined)
    ?.gravixRenderers;
  return typeof n === 'number' ? n : undefined;
}

/** +1 on [track]; returns the matching -1 (runs once). @internal */
function markRendered(track: object): () => void {
  const t = track as { gravixRenderers?: number };
  t.gravixRenderers = (t.gravixRenderers ?? 0) + 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    t.gravixRenderers = Math.max(0, (t.gravixRenderers ?? 1) - 1);
  };
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden' },
  video: { flex: 1, width: '100%' },
});

// App-wide picture-in-picture (Android PiP shows the whole activity).
let appPictureInPicture = false;
const pipListeners = new Set<() => void>();
function subscribePip(l: () => void): () => void {
  pipListeners.add(l);
  return () => {
    pipListeners.delete(l);
  };
}
function readPip(): boolean {
  return appPictureInPicture;
}

/**
 * Tells every `VideoView` that the app is (or is no longer) in
 * picture-in-picture, e.g. from Android's `onPictureInPictureModeChanged`.
 * Remote videos in PiP are never paused, also while the app reads as
 * backgrounded. The per-view `pictureInPicture` prop does the same for one
 * view.
 */
export function setGravixPictureInPicture(on: boolean): void {
  if (appPictureInPicture === on) return;
  appPictureInPicture = on;
  for (const l of Array.from(pipListeners)) l();
}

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

  onPictureInPicture(on: boolean) {
    if (this.pictureInPicture !== on) {
      this.pictureInPicture = on;
      // leaving PiP counts as a visibility change (the core's hidden delay applies)
      this.visibilityChangedAt = Date.now();
      if (this._observing) this.handleVisibilityChanged?.();
    }
  }

  onVisibility(isVisible: boolean) {
    if (this.visible !== isVisible) {
      this.visible = isVisible;
      this.visibilityChangedAt = Date.now();
      if (this._observing) this.handleVisibilityChanged?.();
    }
  }
}
