import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InlinePositioner } from '../../../../../../src/components/modules/toolbar/inline/positioner';

// USER 2026-12-22: the text card sits where Notion's does, for every text selection.
// Numbers: dnd-lab research/r6-notion-b.md item 26 (raw 26-range-b.json) and r5-notion.md §5A.
describe('InlinePositioner: Notion\'s place for the text card', () => {
  const place = (options: Partial<Parameters<InlinePositioner['apply']>[0]> & { selectionRect: DOMRect }, isMobile = false): { left: number; top: number; side: 'below' | 'above' } => {
    const wrapper = document.createElement('div');
    const side = new InlinePositioner(isMobile).apply({
      wrapper,
      wrapperOffset: new DOMRect(0, 0, 0, 0),
      contentRect: new DOMRect(0, 0, 0, 0),
      popoverWidth: 192,
      popoverHeight: 317,
      ...options,
    });

    return { left: parseFloat(wrapper.style.left), top: parseFloat(wrapper.style.top), side };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('innerWidth', 1470);
    vi.stubGlobal('innerHeight', 1000);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens 16px right of a one-line selection and 16px under it', () => {
    // Notion: "some words" 652..739.9 x 230.5..249.5, card at 755.89, 265.5.
    const selection = new DOMRect(652, 230.5, 87.9, 19);

    expect(place({ selectionRect: selection, endRect: selection })).toEqual({ left: 755, top: 265, side: 'below' });
  });

  it('opens beside the end of a range over several lines in one block', () => {
    expect(place({
      selectionRect: new DOMRect(503, 231, 297, 59),
      endRect: new DOMRect(503, 271, 214, 19),
    })).toEqual({ left: 733, top: 306, side: 'below' });
  });

  it('across blocks, sits 16px right of the column, 3px above the range', () => {
    // Notion: column 495..1215, range 503..800 x 231..290, card at 1231, 228.
    expect(place({
      selectionRect: new DOMRect(503, 231, 297, 59),
      endRect: new DOMRect(503, 271, 214, 19),
      column: { left: 495, right: 1215 },
    })).toEqual({ left: 1231, top: 228, side: 'below' });
  });

  it('across blocks with no room right of the column, ends 16px inside it, under the range', () => {
    vi.stubGlobal('innerWidth', 1200);
    // Notion at 1200 wide: column 375..1095, card from 887 (r5 §5A rows at 895 with 8px padding).
    expect(place({
      selectionRect: new DOMRect(383, 231, 400, 150),
      endRect: new DOMRect(383, 359.5, 60, 19),
      column: { left: 375, right: 1095 },
    })).toEqual({ left: 887, top: 397, side: 'below' });
  });

  it('beside the column near the window bottom, slides up instead of jumping over the range', () => {
    vi.stubGlobal('innerHeight', 400);
    expect(place({
      selectionRect: new DOMRect(503, 231, 297, 59),
      column: { left: 495, right: 1215 },
    })).toEqual({ left: 1231, top: 75, side: 'below' });
  });

  it('keeps 8px from the window edge when the selection ends near it', () => {
    vi.stubGlobal('innerWidth', 1200);
    const selection = new DOMRect(1000, 200, 150, 19);

    expect(place({ selectionRect: selection, endRect: selection }).left).toBe(1000);
  });

  it('in RTL, ends 16px left of the selection\'s end', () => {
    const selection = new DOMRect(700, 200, 150, 19);

    expect(place({ selectionRect: selection, endRect: selection, direction: 'rtl' }).left).toBe(700 - 16 - 192);
  });

  it('in RTL across blocks, ends 16px left of the column, or starts 16px inside it', () => {
    const selection = new DOMRect(600, 231, 300, 59);

    expect(place({ selectionRect: selection, endRect: selection, direction: 'rtl', column: { left: 495, right: 1215 } }).left).toBe(495 - 16 - 192);
    expect(place({ selectionRect: selection, endRect: selection, direction: 'rtl', column: { left: 100, right: 820 } }).left).toBe(116);
  });

  it('on a phone stays under the selection start', () => {
    const selection = new DOMRect(100, 200, 150, 19);

    expect(place({ selectionRect: selection, endRect: selection }, true)).toEqual({ left: 100, top: 239, side: 'below' });
  });

  // The USER's 2026-12-22 choice covers the text card, not a tool's own menu.
  it('puts a tool\'s own menu right under the selection start, also across blocks', () => {
    const selection = new DOMRect(652, 230, 88, 19);

    expect(place({ selectionRect: selection, endRect: selection, underSelection: true })).toEqual({ left: 652, top: 255, side: 'below' });
    expect(place({ selectionRect: selection, column: { left: 495, right: 1215 }, underSelection: true }).left).toBe(652);
    expect(place({ selectionRect: selection, endRect: selection, underSelection: true, direction: 'rtl' }).left).toBe(740 - 192);
  });
});
