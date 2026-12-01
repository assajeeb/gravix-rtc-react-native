// Copyright (c) 2026 Gravity Compile. MIT License; see LICENSE.

/**
 * Minimal DOM `Event` / `EventTarget` for React Native. gravix-rtc checks
 * `x instanceof Event` in its signal dial / abort handlers; without a global
 * `Event` that line throws and `room.connect()` never settles (Fable M1).
 */
type Listener = ((e: unknown) => void) | { handleEvent(e: unknown): void };

class GravixEvent {
  static readonly NONE = 0;
  static readonly AT_TARGET = 2;
  readonly type: string;
  readonly bubbles: boolean;
  readonly cancelable: boolean;
  readonly timeStamp = Date.now();
  defaultPrevented = false;
  target: unknown = null;
  currentTarget: unknown = null;
  constructor(
    type: string,
    init: { bubbles?: boolean; cancelable?: boolean } = {}
  ) {
    if (arguments.length === 0) {
      throw new TypeError('Event: 1 argument required, but only 0 present.');
    }
    this.type = String(type);
    this.bubbles = init.bubbles === true;
    this.cancelable = init.cancelable === true;
  }
  preventDefault(): void {
    if (this.cancelable) this.defaultPrevented = true;
  }
  stopPropagation(): void {}
  stopImmediatePropagation(): void {
    (this as { stopped?: boolean }).stopped = true;
  }
}

class GravixEventTarget {
  private readonly listeners = new Map<
    string,
    Array<{ fn: Listener; once: boolean }>
  >();
  addEventListener(
    type: string,
    fn: Listener | null,
    options?: boolean | { once?: boolean }
  ): void {
    if (!fn) return;
    const list = this.listeners.get(type) ?? [];
    if (list.some((l) => l.fn === fn)) return;
    list.push({
      fn,
      once: typeof options === 'object' && options.once === true,
    });
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: Listener | null): void {
    const list = this.listeners.get(type);
    if (!list || !fn) return;
    this.listeners.set(
      type,
      list.filter((l) => l.fn !== fn)
    );
  }
  dispatchEvent(event: GravixEvent): boolean {
    const list = this.listeners.get(event.type);
    event.target = this;
    event.currentTarget = this;
    if (list) {
      for (const l of [...list]) {
        if (l.once) this.removeEventListener(event.type, l.fn);
        if (typeof l.fn === 'function') l.fn.call(this, event);
        else l.fn.handleEvent(event);
        if ((event as { stopped?: boolean }).stopped) break;
      }
    }
    event.currentTarget = null;
    return !event.defaultPrevented;
  }
}

export function installEvent(): void {
  const g = globalThis as { Event?: unknown; EventTarget?: unknown };
  if (typeof g.Event === 'undefined') g.Event = GravixEvent;
  if (typeof g.EventTarget === 'undefined') g.EventTarget = GravixEventTarget;
}
