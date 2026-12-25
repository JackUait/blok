import { vi } from 'vitest';

/** A stand-in IntersectionObserver the test drives. Every instance is kept. */
export class FakeObserver {
  static all: FakeObserver[] = [];
  readonly targets: Element[] = [];
  readonly disconnect = vi.fn(() => {
    this.targets.length = 0;
  });

  constructor(private readonly callback: IntersectionObserverCallback, readonly options: IntersectionObserverInit = {}) {
    FakeObserver.all.push(this);
  }

  /** The observers that still watch something. */
  static live(): FakeObserver[] {
    return FakeObserver.all.filter((observer) => observer.targets.length > 0);
  }

  observe(target: Element): void {
    this.targets.push(target);
  }

  unobserve(target: Element): void {
    const at = this.targets.indexOf(target);

    if (at !== -1) this.targets.splice(at, 1);
  }

  /** Report targets `from`..`to` (1-based) on screen and every other one off it. */
  show(from: number, to: number): void {
    this.report(this.targets.map((target, i) => ({ target, isIntersecting: i + 1 >= from && i + 1 <= to })));
  }

  /** Deliver these entries as one batch, watched or not: a browser delivers a queued batch late. */
  report(entries: Array<{ target: Element; isIntersecting: boolean }>): void {
    this.callback(entries as unknown as IntersectionObserverEntry[], this as unknown as IntersectionObserver);
  }
}
