/**
 * Puts a ResizeObserver in place whose reports the test sends itself.
 * Call `restore` in afterEach.
 */
export const fakeResizeObserver = (): { report: (target: Element) => void; watched: () => number; restore: () => void } => {
  const before = window.ResizeObserver;
  const observers = new Set<{ callback: ResizeObserverCallback; targets: Set<Element>; self: ResizeObserver }>();

  window.ResizeObserver = class implements ResizeObserver {
    private readonly entry: { callback: ResizeObserverCallback; targets: Set<Element>; self: ResizeObserver };

    constructor(callback: ResizeObserverCallback) {
      this.entry = { callback, targets: new Set(), self: this };
      observers.add(this.entry);
    }

    observe(target: Element): void {
      this.entry.targets.add(target);
    }

    unobserve(target: Element): void {
      this.entry.targets.delete(target);
    }

    disconnect(): void {
      this.entry.targets.clear();
    }
  };

  return {
    report: (target) => {
      const entry = { target, contentRect: target.getBoundingClientRect(), borderBoxSize: [], contentBoxSize: [], devicePixelContentBoxSize: [] };

      observers.forEach(({ callback, targets, self }) => {
        if (targets.has(target)) {
          callback([entry], self);
        }
      });
    },
    watched: () => [...observers].reduce((total, { targets }) => total + targets.size, 0),
    restore: () => {
      window.ResizeObserver = before;
    },
  };
};
