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