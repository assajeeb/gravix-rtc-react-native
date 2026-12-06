/** Same shape as `GravixRegionStore` in gravix-rtc (declared here so this package also builds against a core without it). */
export interface GravixRegionStore {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
}
/**
 * The native-backed store, or null when the native module is not linked or is
 * an older build without the store methods. It never rejects: a failed read
 * is a miss (null), a failed write is dropped.
 */
export declare function createNativeRegionStore(): GravixRegionStore | null;
/**
 * Hands the native store to the core. Returns true when it was installed;
 * false when the core has no `setGravixRegionStore` (gravix-rtc <= 0.11) or
 * the native module has no store.
 */
export declare function installRegionStore(core: unknown): boolean;
//# sourceMappingURL=regionStore.d.ts.map