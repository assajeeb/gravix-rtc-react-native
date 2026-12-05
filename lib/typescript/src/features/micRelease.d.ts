import type { Room } from 'gravix-rtc';
import { type GravixRecorderState } from '../ios/iosAudio.js';
export type { GravixRecorderState } from '../ios/iosAudio.js';
export declare const GravixMicRelease: {
    /**
     * Android: with this on, a mute through `GravixRoomMusic.setMicMuted(true)`
     * while music plays zeroes only the voice and releases the recorder
     * (`continueWhileMicReleased`), and the song keeps reaching the room. Off
     * gives a released recorder back. iOS: a mute closes the mic in the Gravix
     * audio device.
     */
    setMuteReleasesMic(on: boolean): Promise<void>;
    /**
     * Android: while a mute holds the recorder closed (no song), WebRTC gets no audio
     * frames at all (its echo canceller / gain control pause, as when Flutter stops
     * the track) instead of clocked silence. Default true; false = 0.3.0 behaviour.
     * Resolves false where it does not apply (iOS, no native module).
     */
    setHoldWhileMuted(on: boolean): Promise<boolean>;
    /** Whether a mute releases the mic (default true, as Flutter 0.12.1+). */
    readonly muteReleasesMic: boolean;
    /** The local mic is muted: the core mute or an Android voice-only music mute. */
    isMicMuted(room: Room): boolean;
    /** Voice-only mute changes (pair with the core's TrackMuted / TrackUnmuted). */
    onMicMuteChanged(fn: () => void): () => void;
    /**
     * Applies the setting to the room's published microphone (`stopOnMute`) now.
     * Not needed for new publishes (the room hook does it); kept for a mic
     * published before `setMuteReleasesMic` changed. Returns the count.
     */
    attach(room: Room): number;
    /** iOS: the recorder as WebRTC's audio engine sees it. */
    getRecorderState(): Promise<GravixRecorderState>;
};
//# sourceMappingURL=micRelease.d.ts.map