import { EventEmitter } from '@angular/core';

/**
 * An EventEmitter that remembers its subscribed handlers. Core's final save on
 * destroy settles after Angular has unsubscribed the template listeners when a
 * tool saves asynchronously, so the owner reads the handlers it saw at
 * destroy and calls them directly.
 */
export class SaveEmitter<T> extends EventEmitter<T> {
  private readonly handlers = new Set<(value: T) => void>();

  override subscribe(observerOrNext?: unknown, error?: unknown, complete?: unknown): ReturnType<EventEmitter<T>['subscribe']> {
    const subscription = super.subscribe(observerOrNext, error, complete);
    const next = typeof observerOrNext === 'function'
      ? observerOrNext
      : (observerOrNext as { next?: unknown } | null | undefined)?.next;

    if (typeof next === 'function') {
      const handler = (value: T): void => {
        next.call(observerOrNext, value);
      };

      this.handlers.add(handler);
      subscription.add(() => this.handlers.delete(handler));
    }

    return subscription;
  }

  liveHandlers(): Array<(value: T) => void> {
    return [...this.handlers];
  }
}

/**
 * Calls handlers read from `liveHandlers()`. Goes through an emitter, so one
 * that throws is reported and the rest still run, as before destroy.
 */
export function emitToHandlers<T>(handlers: Array<(value: T) => void>, value: T): void {
  const emitter = new EventEmitter<T>();

  handlers.forEach((handler) => emitter.subscribe(handler));
  emitter.emit(value);
}
