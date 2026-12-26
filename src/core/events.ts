/**
 * Minimal typed event bus decoupling core simulation updates from React UI layers.
 */
export type EventListener<T> = (payload: T) => void;

export class TypedEventBus<EventMap extends Record<string, unknown>> {
  private listeners = new Map<keyof EventMap, Set<EventListener<unknown>>>();

  on<K extends keyof EventMap>(event: K, listener: EventListener<EventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as EventListener<unknown>);
    return () => {
      set?.delete(listener as EventListener<unknown>);
    };
  }

  emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      (listener as EventListener<EventMap[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
