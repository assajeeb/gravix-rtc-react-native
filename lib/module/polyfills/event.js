"use strict";

// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Minimal DOM `Event` / `EventTarget` for React Native. gravix-rtc checks
 * `x instanceof Event` in its signal dial / abort handlers; without a global
 * `Event` that line throws and `room.connect()` never settles (Fable M1).
 */

class GravixEvent {
  static NONE = 0;
  static AT_TARGET = 2;
  timeStamp = Date.now();
  defaultPrevented = false;
  target = null;
  currentTarget = null;
  constructor(type, init = {}) {
    if (arguments.length === 0) {
      throw new TypeError('Event: 1 argument required, but only 0 present.');
    }
    this.type = String(type);
    this.bubbles = init.bubbles === true;
    this.cancelable = init.cancelable === true;
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
  stopPropagation() {}
  stopImmediatePropagation() {
    this.stopped = true;
  }
}
class GravixEventTarget {
  listeners = new Map();
  addEventListener(type, fn, options) {
    if (!fn) return;
    const list = this.listeners.get(type) ?? [];
    if (list.some(l => l.fn === fn)) return;
    list.push({
      fn,
      once: typeof options === 'object' && options.once === true
    });
    this.listeners.set(type, list);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type);
    if (!list || !fn) return;
    this.listeners.set(type, list.filter(l => l.fn !== fn));
  }
  dispatchEvent(event) {
    const list = this.listeners.get(event.type);
    event.target = this;
    event.currentTarget = this;
    if (list) {
      for (const l of [...list]) {
        if (l.once) this.removeEventListener(event.type, l.fn);
        if (typeof l.fn === 'function') l.fn.call(this, event);else l.fn.handleEvent(event);
        if (event.stopped) break;
      }
    }
    event.currentTarget = null;
    return !event.defaultPrevented;
  }
}
export function installEvent() {
  const g = globalThis;
  if (typeof g.Event === 'undefined') g.Event = GravixEvent;
  if (typeof g.EventTarget === 'undefined') g.EventTarget = GravixEventTarget;
}
//# sourceMappingURL=event.js.map