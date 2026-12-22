import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InlinePositioner } from '../../../../../../src/components/modules/toolbar/inline/positioner';

describe('InlinePositioner: 16px past the selection\'s end', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('innerWidth', 1920);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    { name: 'narrow editor', selectionX: 666, contentRight: 928, wrapperX: 608, expectedLeft: '224px' },
    { name: 'selection near the content edge', selectionX: 850, contentRight: 1000, wrapperX: 400, expectedLeft: '616px' },
    { name: 'viewport-positioned toolbar', selectionX: 666, contentRight: 928, wrapperX: 0, expectedLeft: '832px' },
  ])('starts 16px past the selection end in a $name when the viewport has room', ({ selectionX, contentRight, wrapperX, expectedLeft }) => {
    const wrapper = document.createElement('div');

    new InlinePositioner(false).apply({
      wrapper,
      selectionRect: new DOMRect(selectionX, 200, 150, 24),
      wrapperOffset: new DOMRect(wrapperX, 100, 320, 500),
      contentRect: new DOMRect(600, 100, contentRight - 600, 500),
      popoverWidth: 450,
    });

    expect(wrapper.style.left).toBe(expectedLeft);
  });

  it('shifts left only as far as the viewport edge requires', () => {
    const wrapper = document.createElement('div');

    new InlinePositioner(false).apply({
      wrapper,
      selectionRect: new DOMRect(1600, 200, 150, 24),
      wrapperOffset: new DOMRect(1400, 100, 320, 500),
      contentRect: new DOMRect(1400, 100, 320, 500),
      popoverWidth: 450,
    });

    expect(wrapper.style.left).toBe('62px');
  });

  it('in RTL, ends 16px left of the selection\'s left edge, its end', () => {
    const wrapper = document.createElement('div');

    new InlinePositioner(false).apply({
      wrapper,
      selectionRect: new DOMRect(900, 200, 150, 24),
      wrapperOffset: new DOMRect(400, 100, 320, 500),
      contentRect: new DOMRect(400, 100, 700, 500),
      popoverWidth: 450,
      direction: 'rtl',
    });

    // right edge 900 - 16 = 884, minus width 450 = 434 viewport, minus wrapper x 400
    expect(wrapper.style.left).toBe('34px');
  });

  it('in RTL, shifts right only as far as the viewport edge requires', () => {
    const wrapper = document.createElement('div');

    new InlinePositioner(false).apply({
      wrapper,
      selectionRect: new DOMRect(100, 200, 150, 24),
      wrapperOffset: new DOMRect(0, 100, 320, 500),
      contentRect: new DOMRect(0, 100, 700, 500),
      popoverWidth: 450,
      direction: 'rtl',
    });

    expect(wrapper.style.left).toBe('8px');
  });

  describe('pinned to a point (the end of a text drag, as Notion)', () => {
    it('puts the card\'s top-left on the point, not under the selection', () => {
      const wrapper = document.createElement('div');

      vi.stubGlobal('innerHeight', 1000);
      new InlinePositioner(false).apply({
        wrapper,
        selectionRect: new DOMRect(100, 200, 500, 60),
        wrapperOffset: new DOMRect(50, 100, 320, 500),
        contentRect: new DOMRect(50, 100, 700, 500),
        popoverWidth: 190,
        popoverHeight: 120,
        at: { x: 598, y: 192 },
      });

      expect(wrapper.style.left).toBe('548px');
      expect(wrapper.style.top).toBe('92px');
    });

    it('in RTL, ends the card on the point', () => {
      const wrapper = document.createElement('div');

      vi.stubGlobal('innerHeight', 1000);
      new InlinePositioner(false).apply({
        wrapper,
        selectionRect: new DOMRect(100, 200, 500, 60),
        wrapperOffset: new DOMRect(0, 0, 320, 500),
        contentRect: new DOMRect(0, 0, 700, 500),
        popoverWidth: 190,
        popoverHeight: 120,
        direction: 'rtl',
        at: { x: 598, y: 192 },
      });

      expect(wrapper.style.left).toBe('408px');
    });

    it('stays inside the viewport', () => {
      const wrapper = document.createElement('div');

      vi.stubGlobal('innerHeight', 300);
      new InlinePositioner(false).apply({
        wrapper,
        selectionRect: new DOMRect(100, 200, 500, 60),
        wrapperOffset: new DOMRect(0, 0, 320, 500),
        contentRect: new DOMRect(0, 0, 700, 500),
        popoverWidth: 190,
        popoverHeight: 120,
        at: { x: 1900, y: 250 },
      });

      expect(wrapper.style.left).toBe('1722px');
      expect(wrapper.style.top).toBe('172px');
    });
  });
});

