/**
 * Singer mode, native half. The publish half (processing off, DTX off,
 * 96 kbps) is gravix-rtc's `room.setSingerMode(on, options)` and works in React
 * Native today. What needs native code is the recorder source switch and the
 * level normaliser (Flutter `GravixSingerCaptureSource`, `GxSingerSource.kt`).
 *
 * iOS (as in Flutter): there is no recorder source switch (the voice
 * processing unit belongs to the audio session); singer mode bypasses the
 * Gravix noise suppression chain instead. Any source other than `keep`
 * turns that bypass on, `keep` turns it off. The level normaliser is Android
 * only.
 */
export type GravixSingerCaptureSource = 'keep' | 'mic' | 'voiceRecognition' | 'unprocessed';
export declare const GravixSingerCapture: {
    /** Switches the Android/iOS recorder source while singer mode is on. */
    setCaptureSource(source: GravixSingerCaptureSource): Promise<void>;
    /** Singer level normaliser (makeup gain, pause guard) in the capture chain. Android only. */
    setLevelNormaliser(on: boolean): Promise<void>;
};
//# sourceMappingURL=singerMode.d.ts.map