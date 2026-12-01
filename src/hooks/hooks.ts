// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import {
  ConnectionQuality,
  ConnectionState,
  type LocalParticipant,
  type Participant,
  ParticipantEvent,
  type RemoteParticipant,
  type Room,
  RoomEvent,
  Track,
} from 'gravix-rtc';
import { useEffect, useMemo, useReducer } from 'react';
import { gravixRoomMicPolicy } from '../micPolicy';
import { useEnsureRoom } from './context';
import type { TrackReference } from './types';
import { type Emitter, useRoomEvents } from './useRoomEvents';

const PARTICIPANT_EVENTS: readonly RoomEvent[] = [
  RoomEvent.Connected,
  RoomEvent.Disconnected,
  RoomEvent.Reconnected,
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.ParticipantNameChanged,
  RoomEvent.ParticipantMetadataChanged,
  RoomEvent.ParticipantAttributesChanged,
];

const TRACK_EVENTS: readonly RoomEvent[] = [
  ...PARTICIPANT_EVENTS,
  RoomEvent.TrackPublished,
  RoomEvent.TrackUnpublished,
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
  RoomEvent.LocalTrackPublished,
  RoomEvent.LocalTrackUnpublished,
  RoomEvent.TrackSubscriptionStatusChanged,
];

/** The room's connection state. */
export function useConnectionState(room?: Room): ConnectionState {
  const r = useEnsureRoom(room);
  useRoomEvents(r, [RoomEvent.ConnectionStateChanged]);
  return r.state;
}

/** Remote participants, in join order. */
export function useRemoteParticipants(room?: Room): RemoteParticipant[] {
  const r = useEnsureRoom(room);
  const v = useRoomEvents(r, PARTICIPANT_EVENTS);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => Array.from(r.remoteParticipants.values()), [r, v]);
}

/** The local participant first, then the remote ones. */
export function useParticipants(room?: Room): Participant[] {
  const r = useEnsureRoom(room);
  const remotes = useRemoteParticipants(r);
  return useMemo(
    () => [r.localParticipant as Participant, ...remotes],
    [r, remotes]
  );
}

/** The local participant (re-renders on its mic/camera changes). */
export function useLocalParticipant(room?: Room): LocalParticipant {
  const r = useEnsureRoom(room);
  useRoomEvents(r, [
    RoomEvent.LocalTrackPublished,
    RoomEvent.LocalTrackUnpublished,
    RoomEvent.TrackMuted,
    RoomEvent.TrackUnmuted,
    RoomEvent.Connected,
  ]);
  return r.localParticipant;
}

/**
 * The local mic is muted: the core mute OR an Android voice-only music mute
 * (`GravixRoomMusic.setMicMuted`), which leaves `track.isMuted` false. Use it
 * for the mic button instead of `isMicrophoneEnabled`.
 */
export function useMicMuted(room?: Room): boolean {
  const r = useEnsureRoom(room);
  useRoomEvents(r, [
    RoomEvent.LocalTrackPublished,
    RoomEvent.LocalTrackUnpublished,
    RoomEvent.TrackMuted,
    RoomEvent.TrackUnmuted,
    RoomEvent.Disconnected,
  ]);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => gravixRoomMicPolicy.onMicMuteChanged(bump), []);
  return gravixRoomMicPolicy.isMicMuted(r as never);
}

/** Participants speaking now, loudest first (server `ActiveSpeakersChanged`). */
export function useActiveSpeakers(room?: Room): Participant[] {
  const r = useEnsureRoom(room);
  useRoomEvents(r, [RoomEvent.ActiveSpeakersChanged, RoomEvent.Disconnected]);
  return r.activeSpeakers;
}

export interface UseTracksOptions {
  /** Default: camera, microphone, screen share. */
  sources?: Track.Source[];
  /** Only remote tracks that are subscribed (local ones are always included). Default false. */
  onlySubscribed?: boolean;
}

const DEFAULT_SOURCES = [
  Track.Source.Camera,
  Track.Source.Microphone,
  Track.Source.ScreenShare,
];

/** Track references of every participant, filtered by source. */
export function useTracks(
  options: UseTracksOptions = {},
  room?: Room
): TrackReference[] {
  const r = useEnsureRoom(room);
  const v = useRoomEvents(r, TRACK_EVENTS);
  const sources = options.sources ?? DEFAULT_SOURCES;
  const sourcesKey = sources.join(',');
  const onlySubscribed = options.onlySubscribed ?? false;
  return useMemo(
    () => collectTracks(r, sources, onlySubscribed),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [r, v, sourcesKey, onlySubscribed]
  );
}

/** @internal exported for tests */
export function collectTracks(
  room: Room,
  sources: Track.Source[],
  onlySubscribed: boolean
): TrackReference[] {
  const out: TrackReference[] = [];
  const participants: Participant[] = [
    room.localParticipant,
    ...room.remoteParticipants.values(),
  ];
  for (const participant of participants) {
    for (const publication of participant.trackPublications.values()) {
      if (!sources.includes(publication.source)) continue;
      const isLocal = participant === room.localParticipant;
      if (onlySubscribed && !isLocal && !publication.isSubscribed) continue;
      out.push({ participant, publication, source: publication.source });
    }
  }
  return out;
}

export interface ParticipantState {
  identity: string;
  name: string | undefined;
  metadata: string | undefined;
  isSpeaking: boolean;
  audioLevel: number;
  isMicrophoneEnabled: boolean;
  isCameraEnabled: boolean;
  isScreenShareEnabled: boolean;
  connectionQuality: ConnectionQuality;
  cameraTrack: TrackReference | undefined;
  microphoneTrack: TrackReference | undefined;
}

const PARTICIPANT_STATE_EVENTS: readonly ParticipantEvent[] = [
  ParticipantEvent.IsSpeakingChanged,
  ParticipantEvent.TrackMuted,
  ParticipantEvent.TrackUnmuted,
  ParticipantEvent.TrackPublished,
  ParticipantEvent.TrackUnpublished,
  ParticipantEvent.TrackSubscribed,
  ParticipantEvent.TrackUnsubscribed,
  ParticipantEvent.LocalTrackPublished,
  ParticipantEvent.LocalTrackUnpublished,
  ParticipantEvent.ConnectionQualityChanged,
  ParticipantEvent.ParticipantMetadataChanged,
  ParticipantEvent.ParticipantNameChanged,
];

/** One participant's speaking/mic/camera/quality state (Flutter `onUserMuteAudio` & co). */
export function useParticipant(participant: Participant): ParticipantState {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const h = () => bump();
    const emitter = participant as unknown as Emitter;
    for (const e of PARTICIPANT_STATE_EVENTS) emitter.on(e, h);
    bump();
    return () => {
      for (const e of PARTICIPANT_STATE_EVENTS) emitter.off(e, h);
    };
  }, [participant]);
  const ref = (source: Track.Source): TrackReference | undefined => {
    const publication = participant.getTrackPublication(source);
    return publication ? { participant, publication, source } : undefined;
  };
  return {
    identity: participant.identity,
    name: participant.name,
    metadata: participant.metadata,
    isSpeaking: participant.isSpeaking,
    audioLevel: participant.audioLevel,
    isMicrophoneEnabled: participant.isMicrophoneEnabled,
    isCameraEnabled: participant.isCameraEnabled,
    isScreenShareEnabled: participant.isScreenShareEnabled,
    connectionQuality: participant.connectionQuality,
    cameraTrack: ref(Track.Source.Camera),
    microphoneTrack: ref(Track.Source.Microphone),
  };
}

export interface UseRoomResult {
  room: Room;
  connectionState: ConnectionState;
  isConnected: boolean;
  participants: Participant[];
  activeSpeakers: Participant[];
  tracks: TrackReference[];
}

/** Everything a simple room screen needs, in one hook. */
export function useRoom(
  room?: Room,
  options?: UseTracksOptions
): UseRoomResult {
  const r = useEnsureRoom(room);
  const connectionState = useConnectionState(r);
  const participants = useParticipants(r);
  const activeSpeakers = useActiveSpeakers(r);
  const tracks = useTracks(options, r);
  return {
    room: r,
    connectionState,
    isConnected: connectionState === ConnectionState.Connected,
    participants,
    activeSpeakers,
    tracks,
  };
}
