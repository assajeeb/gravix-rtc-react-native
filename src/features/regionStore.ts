// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Persistent store for the gravix-rtc core's region cache (the measured
 * nearest region), so a cold app start joins the right region without a new
 * measurement. Backed by the `GravixRtc` native module: SharedPreferences on
 * Android, NSUserDefaults on iOS. No extra dependency.
 *
 * The core takes it through `setGravixRegionStore` (the auto-region release).
 * An older core has no such export: `installRegionStore` is then a no-op and
 * the core keeps its in-memory cache.
 */
import { nativeModuleOrNull } from '../native/module';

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
export function createNativeRegionStore(): GravixRegionStore | null {
  const native = nativeModuleOrNull();
  if (
    !native ||
    typeof native.regionStoreGet !== 'function' ||
    typeof native.regionStoreSet !== 'function'
  ) {
    return null;
  }
  return {
    async get(key) {
      try {
        const value = await native.regionStoreGet(key);
        return typeof value === 'string' ? value : null;
      } catch {
        return null;
      }
    },
    async set(key, value) {
      try {
        await native.regionStoreSet(key, value);
      } catch {
        // a lost cache write only costs one more measurement
      }
    },
  };
}

/**
 * Hands the native store to the core. Returns true when it was installed;
 * false when the core has no `setGravixRegionStore` (gravix-rtc <= 0.11) or
 * the native module has no store.
 */
export function installRegionStore(core: unknown): boolean {
  const setStore = (
    core as {
      setGravixRegionStore?: (store: GravixRegionStore | null) => void;
    } | null
  )?.setGravixRegionStore;
  if (typeof setStore !== 'function') return false;
  const store = createNativeRegionStore();
  if (!store) return false;
  setStore(store);
  return true;
}
