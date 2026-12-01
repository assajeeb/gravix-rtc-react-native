import { ConnectionQuality, ConnectionState, type LocalParticipant, type Participant, type RemoteParticipant, type Room, Track } from 'gravix-rtc';
import type { TrackReference } from './types.js';
/** The room's connection state. */
export declare function useConnectionState(room?: Room): ConnectionState;
/** Remote participants, in join order. */
export declare function useRemoteParticipants(room?: Room): RemoteParticipant[];
/** The local participant first, then the remote ones. */
export declare function useParticipants(room?: Room): Participant[];
/** The local participant (re-renders on its mic/camera changes). */
export declare function useLocalParticipant(room?: Room): LocalParticipant;
/**
 * The local mic is muted: the core mute OR an Android voice-only music mute
 * (`GravixRoomMusic.setMicMuted`), which leaves `track.isMuted` false. Use it
 * for the mic button instead of `isMicrophoneEnabled`.
 */
export declare function useMicMuted(room?: Room): boolean;
/** Participants speaking now, loudest first (server `ActiveSpeakersChanged`). */
export declare function useActiveSpeakers(room?: Room): Participant[];
export interface UseTracksOptions {
    /** Default: camera, microphone, screen share. */
    sources?: Track.Source[];
    /** Only remote tracks that are subscribed (local ones are always included). Default false. */
    onlySubscribed?: boolean;
}
/** Track references of every participant, filtered by source. */
export declare function useTracks(options?: UseTracksOptions, room?: Room): TrackReference[];
/** @internal exported for tests */
export declare function collectTracks(room: Room, sources: Track.Source[], onlySubscribed: boolean): TrackReference[];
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
/** One participant's speaking/mic/camera/quality state (Flutter `onUserMuteAudio` & co). */
export declare function useParticipant(participant: Participant): ParticipantState;
export interface UseRoomResult {
    room: Room;
    connectionState: ConnectionState;
    isConnected: boolean;
    participants: Participant[];
    activeSpeakers: Participant[];
    tracks: TrackReference[];
}
/** Everything a simple room screen needs, in one hook. */
export declare function useRoom(room?: Room, options?: UseTracksOptions): UseRoomResult;
//# sourceMappingURL=hooks.d.ts.map