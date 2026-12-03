import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { PasteMenuController } from '../../../../src/tools/link/paste-menu/controller';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';

const createRect = (overrides: Partial<DOMRect>): DOMRect => ({
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  toJSON: () => ({}),
  ...overrides,
});

describe('PasteMenuController virtual anchor lifecycle', () => {
  let rafSpy: MockInstance<(callback: FrameRequestCallback) => number> | undefined;

  beforeEach(() => {
    document.body.innerHTML = '';

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
    Object.defineProperty(window, 'scrollX', { configurable: true, value: 0 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });

    if (typeof window.requestAnimationFrame !== 'function') {
      window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
        callback(0);

        return 0;
      });
    }

    rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback) => {
      callback(0);

      return 0;
    });
  });

  afterEach(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    rafSpy?.mockRestore();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('opens at its table width, in the editor locale', () => {
    for (const code of ['en', 'fil'] as const) {
      const controller = new PasteMenuController({ t: (key) => key, getLocale: () => code });

      controller.open({
        url: 'https://example.com/article',
        hasSelection: false,
        position: createRect({ top: 110, bottom: 126, left: 80, right: 80, width: 0, height: 16 }),
        onSelect: vi.fn(),
        onDismiss: vi.fn(),
      });

      expect(document.querySelector<HTMLElement>('[data-blok-popover-opened]')?.style.getPropertyValue('--width')).toBe(menuWidthPx('paste-url-menu', code));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }
    expect(menuWidthPx('paste-url-menu', 'fil')).not.toBe('240px');
  });

  it('keeps the menu attached to its link block when a nested scroller moves', () => {
    const scroller = document.createElement('div');
    const trigger = document.createElement('div');

    scroller.appendChild(trigger);
    document.body.appendChild(scroller);

    const triggerRectSpy = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
      createRect({ top: 90, bottom: 290, left: 40, right: 440, width: 400, height: 200 })
    );
    const controller = new PasteMenuController({ t: (key) => key });

    controller.open({
      url: 'https://example.com/article',
      hasSelection: false,
      position: createRect({ top: 110, bottom: 126, left: 80, right: 80, width: 0, height: 16 }),
      trigger,
      onSelect: vi.fn(),
      onDismiss: vi.fn(),
    });

    const openPopover = document.querySelector<HTMLElement>('[data-blok-popover-opened]');

    expect(openPopover?.style.top).toBe('134px');

    triggerRectSpy.mockReturnValue(
      createRect({ top: 50, bottom: 250, left: 40, right: 440, width: 400, height: 200 })
    );
    scroller.dispatchEvent(new Event('scroll'));

    expect(document.querySelector<HTMLElement>('[data-blok-popover-opened]')?.style.top).toBe('94px');
  });

  it('uses explicit editor direction for a source-less virtual menu instead of the host body', () => {
    document.body.style.direction = 'ltr';
    const controller = new PasteMenuController({ t: (key) => key });

    controller.open({
      url: 'https://example.com/article',
      hasSelection: false,
      position: createRect({ top: 110, bottom: 126, left: 80, right: 80, width: 0, height: 16 }),
      direction: 'rtl',
      onSelect: vi.fn(),
      onDismiss: vi.fn(),
    });

    const openPopover = document.querySelector<HTMLElement>('[data-blok-popover-opened]');

    expect(openPopover).toHaveAttribute('dir', 'rtl');
    expect(openPopover?.style.getPropertyValue('direction')).toBe('rtl');
    expect(openPopover?.style.getPropertyPriority('direction')).toBe('important');
  });
});

describe('PasteMenuController teardown', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('closes an open menu on destroy without treating it as a dismissal', () => {
    const trigger = document.createElement('div');

    document.body.appendChild(trigger);

    const controller = new PasteMenuController({ t: (key) => key });
    const onDismiss = vi.fn();

    controller.open({
      url: 'https://example.com/article',
      hasSelection: false,
      position: createRect({ top: 10, bottom: 26, left: 10, right: 10, height: 16 }),
      trigger,
      onSelect: vi.fn(),
      onDismiss,
    });

    expect(document.body).toHaveAttribute('data-blok-scroll-locked', 'true');

    controller.destroy();

    expect(document.body).not.toHaveAttribute('data-blok-scroll-locked');
    expect(document.querySelector('[data-blok-popover-opened]')).toBeNull();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

describe('PasteMenuController generic embed gate', () => {
  afterEach(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    document.body.innerHTML = '';
  });

  const openFor = (url: string, allowedEmbedOrigins: string[]): void => {
    new PasteMenuController({ t: (key) => key }).open({
      url,
      hasSelection: false,
      allowedEmbedOrigins,
      position: null,
      onSelect: vi.fn(),
      onDismiss: vi.fn(),
    });
  };

  const menuText = (): string =>
    document.querySelector('[data-blok-popover-opened]')?.textContent ?? '';

  it('offers an embed for a URL on an allowed embed origin', () => {
    openFor('https://dash.example.org/x', ['dash.example.org']);

    expect(menuText()).toContain('tools.linkPaste.embed');
  });

  it('offers no embed for a URL off the allowed embed origins', () => {
    openFor('https://other.example.org/x', ['dash.example.org']);

    expect(menuText()).toContain('tools.linkPaste.bookmark');
    expect(menuText()).not.toContain('tools.linkPaste.embed');
  });
});
