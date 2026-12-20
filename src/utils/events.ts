export type Listener<T> = (payload: T) => void;

/**
 * EventBus — minimal typed pub/sub. Used for state change notification
 * without pulling in a framework. Listeners fire synchronously.
 */
export class EventBus<EventMap> {
  private listeners: Partial<Record<keyof EventMap, Set<Listener<any>>>> = {};

  on<K extends keyof EventMap>(event: K, fn: Listener<EventMap[K]>): () => void {
    if (!this.listeners[event]) this.listeners[event] = new Set();
    this.listeners[event]!.add(fn as Listener<any>);
    return () => this.off(event, fn);
  }

  off<K extends keyof EventMap>(event: K, fn: Listener<EventMap[K]>): void {
    this.listeners[event]?.delete(fn as Listener<any>);
  }

  emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    const set = this.listeners[event];
    if (!set) return;
    for (const fn of set) {
      try { (fn as Listener<EventMap[K]>)(payload); }
      catch (err) { console.error('[EventBus]', err); }
    }
  }
}
