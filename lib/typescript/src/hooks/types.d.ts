import type { Participant, Track, TrackPublication } from 'gravix-rtc';
/** A participant's track slot (published or not yet subscribed). */
export interface TrackReference {
    participant: Participant;
    publication: TrackPublication;
    source: Track.Source;
}
//# sourceMappingURL=types.d.ts.map