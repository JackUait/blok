import { expect } from 'vitest';
import * as matchers from '@testing-library/jest-dom/matchers';
import { vi } from 'vitest';
import { configure } from '@testing-library/dom';

// Coverage transforms can delay lazy UI on two-core CI runners.
configure({
  asyncUtilTimeout: 5000,
  testIdAttribute: 'data-blok-testid',
});

// Extend Vitest's expect with jest-dom matchers
expect.extend(matchers);

// Mock window.matchMedia for responsive components
// jsdom 28+ has native matchMedia — configurable: true allows per-test overrides
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  configurable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Mock IntersectionObserver
class MockIntersectionObserver {
  root: Element | null = null;
  rootMargin: string = '';
  thresholds: ReadonlyArray<number> = [];
  callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
  }

  observe() {}
  unobserve() {}
  disconnect() {}
}
global.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver;

// jsdom has no ResizeObserver. Since jsdom 31, canvas.getContext('2d') is real
// when @napi-rs/canvas resolves (the root install has it via pdfjs-dist), so
// HalftoneDots reaches its ResizeObserver. A native one, if jsdom adds it, wins.
if (!('ResizeObserver' in globalThis)) {
  class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  global.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

// Mock requestAnimationFrame
global.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
  return setTimeout(cb, 16) as unknown as number;
});

// Mock cancelAnimationFrame
global.cancelAnimationFrame = vi.fn(clearTimeout);

// Mock scrollIntoView
HTMLElement.prototype.scrollIntoView = vi.fn();

// Mock scrollTo for elements (used by ApiSidebar)
HTMLElement.prototype.scrollTo = vi.fn();
