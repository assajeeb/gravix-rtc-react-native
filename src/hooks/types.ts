// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import type { Participant, Track, TrackPublication } from 'gravix-rtc';

/** A participant's track slot (published or not yet subscribed). */
export interface TrackReference {
  participant: Participant;
  publication: TrackPublication;
  source: Track.Source;
}
