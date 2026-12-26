import type { ProgressionEvent } from './ProgressionTypes';

export type ProgressionEventListener = (event: ProgressionEvent) => void;

/**
 * Lightweight typed event bus for progression state changes.
 * Keeps UI and engine integration decoupled from simulation internals.
 */
export class ProgressionEvents {
  private readonly listeners = new Set<ProgressionEventListener>();

  subscribe(listener: ProgressionEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: ProgressionEvent): void {
    this.listeners.forEach((listener) => {
      listener(event);
    });
  }

  clear(): void {
    this.listeners.clear();
  }
}
