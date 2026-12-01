import 'well-known-symbols/Symbol.asyncIterator/auto';
import 'well-known-symbols/Symbol.iterator/auto';
import { type IOSAudioSessionPolicy } from './audio/AudioManager.js';
export interface RegisterGlobalsOptions {
    /**
     * iOS: let the audio engine configure and activate the AVAudioSession as
     * playout/recording start and stop (see `setupIOSAudioManagement`).
     * Default true. No effect on Android.
     */
    autoConfigureAudioSession?: boolean;
    /** iOS: prefer the loudspeaker while publishing the mic. Default true. */
    preferSpeakerOutput?: boolean;
    /** iOS: a custom per-engine-state session policy. */
    iosAudioSessionPolicy?: IOSAudioSessionPolicy;
    /**
     * Install the HMAC-SHA256-only `crypto.subtle` stand-in when the runtime has
     * no WebCrypto, so local join tokens (`createToken`,
     * `GravixTokenProvider.local`) work on Hermes. Default true.
     */
    cryptoHmacShim?: boolean;
    /**
     * Mute releases the microphone on every Room (Flutter 0.12.1+ default):
     * iOS (Gravix audio device) closes the mic input on mute, Android mics published while muted get their
     * recorder closed. Default true; `false` is the one-flag rollback (no room
     * hook installed, the plain core mute).
     */
    muteReleasesMic?: boolean;
}
/** What the gravix-rtc core reads to tell it runs in React Native (`getReactNativeOs`). */
export type GravixReactNativeGlobal = {
    platform: string;
    devicePixelRatio: number;
};
/**
 * Installs WebRTC and the web APIs gravix-rtc needs into the React Native
 * runtime. Call once, at app start, before any `Room` is created.
 * Safe to call more than once.
 */
export declare function registerGlobals(options?: RegisterGlobalsOptions): void;
/** Test hook: lets a test call `registerGlobals` again. @internal */
export declare function __resetRegisterGlobalsForTests(): void;
//# sourceMappingURL=registerGlobals.d.ts.map