// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

import {
  GravixJoin,
  type GravixJoinOptions,
  type GravixPageLifecycle,
} from 'gravix-rtc';
import { AppState } from 'react-native';

/**
 * The app lifecycle in the shape gravix-rtc's join guard expects
 * (`GravixPageLifecycle`): "hidden" = the app went to the background
 * (`AppState` 'background'; iOS 'inactive', e.g. Control Center, is not
 * hidden), "visible frame" = the next frame drawn while the app is active.
 *
 * In a browser GravixJoin uses `document.visibilityState`; in React Native
 * there is no document, so without this the join has no lifecycle guard.
 */
export function gravixAppStateLifecycle(): GravixPageLifecycle {
  return {
    hidden: () => AppState.currentState === 'background',
    onHide(listener) {
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'background') listener('hidden');
      });
      return () => sub.remove();
    },
    onVisibleFrame(listener) {
      if (AppState.currentState === 'active') {
        const id = requestAnimationFrame(() => listener());
        return () => cancelAnimationFrame(id);
      }
      let rafId: number | undefined;
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          sub.remove();
          rafId = requestAnimationFrame(() => listener());
        }
      });
      return () => {
        sub.remove();
        if (rafId !== undefined) cancelAnimationFrame(rafId);
      };
    },
  };
}

/** `new GravixJoin(options)` with the React Native app lifecycle as the join guard. */
export function createGravixJoin(options: GravixJoinOptions): GravixJoin {
  // an explicit `lifecycle: undefined` must not drop the AppState guard
  return new GravixJoin({
    ...options,
    lifecycle: options.lifecycle ?? gravixAppStateLifecycle(),
  });
}
