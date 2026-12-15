import { describe, it, expect } from 'vitest';
import { resolvePosition } from '../../../src/components/utils/popover/popover-position';

const rect = (overrides: Partial<DOMRect>): DOMRect => ({
  x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0,
  toJSON: () => ({}),
  ...overrides,
});

describe('resolvePosition', () => {
  describe('vertical placement', () => {
    it('places popover below anchor when space is available', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 50, right: 200 }),
        popoverSize: { width: 200, height: 300 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      expect(result.top).toBe(148); // anchor.bottom (140) + offset (8)
      expect(result.openTop).toBe(false);
    });

    it('places popover above anchor when no space below but space above', () => {
      const result = resolvePosition({
        anchor: rect({ top: 500, bottom: 540, left: 50, right: 200 }),
        popoverSize: { width: 200, height: 300 },
        scopeBounds: rect({ top: 0, bottom: 600, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 600 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      expect(result.top).toBe(192); // 500 - 8 - 300
      expect(result.openTop).toBe(true);
    });

    it('picks the side with more space when neither direction fits', () => {
      const result = resolvePosition({
        anchor: rect({ top: 200, bottom: 240, left: 50, right: 200 }),
        popoverSize: { width: 200, height: 400 },
        scopeBounds: rect({ top: 0, bottom: 500, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 500 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      // spaceBelow = 500 - 240 - 8 = 252, spaceAbove = 200 - 8 = 192
      expect(result.openTop).toBe(false);
      expect(result.top).toBe(248);
    });

    it('stays below when neither direction fits even if more space above', () => {
      const result = resolvePosition({
        anchor: rect({ top: 350, bottom: 390, left: 50, right: 200 }),
        popoverSize: { width: 200, height: 400 },
        scopeBounds: rect({ top: 0, bottom: 500, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 500 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      // spaceBelow = 102, spaceAbove = 342
      // Neither fits → stay below to remain adjacent to anchor
      expect(result.openTop).toBe(false);
      expect(result.top).toBe(398); // 390 + 8
    });

    it('stays below when neither direction fits in small viewport', () => {
      const result = resolvePosition({
        anchor: rect({ top: 150, bottom: 190, left: 50, right: 200 }),
        popoverSize: { width: 200, height: 500 },
        scopeBounds: rect({ top: 0, bottom: 300, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 300 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      // spaceBelow = 300 - 190 - 8 = 102, spaceAbove = 150 - 8 = 142
      // Neither fits → stay below to remain adjacent to anchor
      expect(result.openTop).toBe(false);
      expect(result.top).toBe(198); // 190 + 8
    });

    it('stays below with scroll offset when neither direction fits', () => {
      const result = resolvePosition({
        anchor: rect({ top: 150, bottom: 190, left: 50, right: 200 }),
        popoverSize: { width: 200, height: 500 },
        scopeBounds: rect({ top: 0, bottom: 300, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 300 },
        scrollOffset: { x: 0, y: 200 },
        offset: 8,
      });

      // spaceBelow = 102, spaceAbove = 142
      // Neither fits → stay below
      expect(result.openTop).toBe(false);
      expect(result.top).toBe(398); // 190 + 8 + 200
    });

    it('accounts for scroll offset in vertical positioning', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 50, right: 200 }),
        popoverSize: { width: 200, height: 300 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 500 },
        offset: 8,
      });

      expect(result.top).toBe(648); // 140 + 8 + 500
    });
  });

  describe('horizontal placement', () => {
    it('aligns to anchor left when space is available', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 200, right: 300 }),
        popoverSize: { width: 250, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      expect(result.left).toBe(200);
      expect(result.openLeft).toBe(false);
    });

    it('flips to left-aligned when popover overflows right boundary', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 800, right: 900 }),
        popoverSize: { width: 300, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1000, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      expect(result.openLeft).toBe(true);
      expect(result.left).toBe(600); // 900 - 300
    });

    it('clamps popover to not overflow right boundary even when opening right', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 850, right: 900 }),
        popoverSize: { width: 200, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1000, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      // spaceRight = 1000 - 850 = 150 < 200 → openLeft
      // left = 900 - 200 = 700
      expect(result.left).toBe(700);
    });

    it('uses leftAlignRect for horizontal positioning when provided', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 50, right: 90 }),
        popoverSize: { width: 200, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        leftAlignRect: rect({ left: 300 }),
      });

      expect(result.left).toBe(300);
      expect(result.openLeft).toBe(false);
    });

    it('accounts for scroll offset in horizontal positioning', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 200, right: 300 }),
        popoverSize: { width: 250, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 100, y: 0 },
        offset: 8,
      });

      expect(result.left).toBe(300); // 200 + 100
    });

    it('picks the side with more space when neither direction fits horizontally', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 100, right: 200 }),
        popoverSize: { width: 500, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 400 }),
        viewportSize: { width: 400, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      // spaceRight = 400 - 100 = 300; spaceLeft = 200 - 0 = 200
      // 300 > 200 → openLeft = false, left = 100
      // clamp: 100 + 500 > 400 → left = max(0, 400 - 500) = 0
      expect(result.openLeft).toBe(false);
      expect(result.left).toBe(0);
    });
  });


  describe('horizontal placement in RTL', () => {
    const base = {
      popoverSize: { width: 250, height: 100 },
      scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
      viewportSize: { width: 1000, height: 768 },
      scrollOffset: { x: 0, y: 0 },
      offset: 8,
      direction: 'rtl' as const,
    };

    it('aligns the popover right edge to the anchor right edge', () => {
      const result = resolvePosition({
        ...base,
        anchor: rect({ top: 100, bottom: 140, left: 500, right: 600 }),
      });

      expect(result.left + 250).toBe(600);
      expect(result.openLeft).toBe(true);
    });

    it('aligns to the right edge of leftAlignRect when provided', () => {
      const result = resolvePosition({
        ...base,
        anchor: rect({ top: 100, bottom: 140, left: 500, right: 540 }),
        leftAlignRect: rect({ left: 200, right: 800 }),
      });

      expect(result.left + 250).toBe(800);
    });

    it('flips to open rightward from the anchor left edge when the left side is too narrow', () => {
      const result = resolvePosition({
        ...base,
        anchor: rect({ top: 100, bottom: 140, left: 50, right: 150 }),
      });

      // spaceLeft = 150 < 250, spaceRight = 1000 - 50 = 950
      expect(result.openLeft).toBe(false);
      expect(result.left).toBe(50);
    });

    it('pins the right edge to the boundary when the popover is wider than the scope', () => {
      const result = resolvePosition({
        ...base,
        anchor: rect({ top: 100, bottom: 140, left: 200, right: 300 }),
        popoverSize: { width: 500, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 400 }),
        viewportSize: { width: 400, height: 768 },
      });

      // spaceLeft = 300, spaceRight = 200 -> stays leftward, clamps to keep the start (right) edge in view
      expect(result.openLeft).toBe(true);
      expect(result.left).toBe(-100);
    });

    it('accounts for horizontal scroll', () => {
      const result = resolvePosition({
        ...base,
        anchor: rect({ top: 100, bottom: 140, left: 500, right: 600 }),
        scrollOffset: { x: 100, y: 0 },
      });

      expect(result.left).toBe(450);
    });

    it('keeps LTR placement when direction is ltr', () => {
      const result = resolvePosition({
        ...base,
        direction: 'ltr',
        anchor: rect({ top: 100, bottom: 140, left: 500, right: 600 }),
      });

      expect(result.left).toBe(500);
      expect(result.openLeft).toBe(false);
    });
  });

  describe('fuzz: horizontal anchor fidelity with wide leftAlignRect', () => {
    // Matrix fuzz: for many realistic combinations of (caret position,
    // leftAlignRect width, popover width, viewport width, horizontal scroll),
    // when leftAlignRect is explicitly undefined (simulating the toolbox path
    // that passes a caret anchor), the popover's left must track the caret
    // and NEVER snap to 0 or to some wide container's left edge.
    const caretLefts = [10, 100, 400, 700, 900];
    const popoverWidths = [180, 240, 320];
    const viewportWidths = [800, 1024, 1440];
    const scrollXs = [0, 150, 600];

    const scenarios: Array<{ caretLeft: number; popoverWidth: number; viewportWidth: number; scrollX: number }> = [];

    caretLefts.forEach((caretLeft) => {
      popoverWidths.forEach((popoverWidth) => {
        viewportWidths.forEach((viewportWidth) => {
          scrollXs.forEach((scrollX) => {
            // Skip degenerate cases where the caret itself sits outside the
            // viewport — a real editor would scroll the caret into view first.
            if (caretLeft >= viewportWidth) {
              return;
            }
            scenarios.push({ caretLeft, popoverWidth, viewportWidth, scrollX });
          });
        });
      });
    });

    scenarios.forEach(({ caretLeft, popoverWidth, viewportWidth, scrollX }) => {
      const label = `caretLeft=${caretLeft} popoverW=${popoverWidth} vpW=${viewportWidth} scrollX=${scrollX}`;

      it(`tracks the caret anchor — ${label}`, () => {
        const result = resolvePosition({
          anchor: rect({
            top: 200,
            bottom: 216,
            left: caretLeft,
            right: caretLeft,
            width: 0,
            height: 16,
          }),
          popoverSize: { width: popoverWidth, height: 300 },
          scopeBounds: rect({ top: 0, bottom: 2000, left: 0, right: viewportWidth }),
          viewportSize: { width: viewportWidth, height: 900 },
          scrollOffset: { x: scrollX, y: 0 },
          offset: 8,
          // leftAlignRect intentionally undefined — mirrors toolbox path
          // where updatePosition(caretRect) was supplied.
        });

        const caretLeftDoc = caretLeft + scrollX;

        // Core invariant: popover is adjacent to the caret horizontally —
        // its left edge is at or before the caret, and its right edge
        // reaches the caret. Never snapped to the origin or to some
        // unrelated container's left edge.
        expect(result.left).toBeLessThanOrEqual(caretLeftDoc);
        expect(result.left + popoverWidth).toBeGreaterThanOrEqual(caretLeftDoc);
      });
    });
  });

  describe('fuzz: wide leftAlignRect does NOT snap popover when explicit anchor is on the right', () => {
    // Regression guard for the 3-column-table bug: even if callers accidentally
    // forward a wide leftAlignRect, they should get the caller-chosen anchor
    // when they explicitly mean to override — the toolbox achieves this by
    // passing leftAlignRect: undefined (see popover-desktop.calculatePosition).
    // This test locks in the behavior of resolvePosition when leftAlignRect
    // is undefined versus when it is defined.
    const cases = [
      { caretLeft: 500, wideContainer: { left: 10, right: 1200 }, popoverWidth: 220 },
      { caretLeft: 900, wideContainer: { left: 0, right: 1400 }, popoverWidth: 260 },
      { caretLeft: 300, wideContainer: { left: 50, right: 900 }, popoverWidth: 200 },
    ];

    for (const { caretLeft, wideContainer, popoverWidth } of cases) {
      it(`honors caret=${caretLeft} when leftAlignRect is undefined (container ${wideContainer.left}-${wideContainer.right})`, () => {
        const explicit = resolvePosition({
          anchor: rect({ top: 100, bottom: 116, left: caretLeft, right: caretLeft, width: 0, height: 16 }),
          popoverSize: { width: popoverWidth, height: 200 },
          scopeBounds: rect({ top: 0, bottom: 2000, left: 0, right: 1600 }),
          viewportSize: { width: 1600, height: 900 },
          scrollOffset: { x: 0, y: 0 },
          offset: 8,
        });

        // Should track caret, not container left
        expect(explicit.left).toBeGreaterThanOrEqual(Math.max(0, caretLeft - popoverWidth));
        expect(explicit.left).toBeLessThanOrEqual(caretLeft);
        expect(explicit.left).not.toBe(wideContainer.left);
      });

      it(`snaps to container left when leftAlignRect is defined (caret=${caretLeft})`, () => {
        const aligned = resolvePosition({
          anchor: rect({ top: 100, bottom: 116, left: caretLeft, right: caretLeft, width: 0, height: 16 }),
          popoverSize: { width: popoverWidth, height: 200 },
          scopeBounds: rect({ top: 0, bottom: 2000, left: 0, right: 1600 }),
          viewportSize: { width: 1600, height: 900 },
          scrollOffset: { x: 0, y: 0 },
          offset: 8,
          leftAlignRect: rect({ left: wideContainer.left }),
        });

        // When leftAlignRect is provided, horizontal override IS in effect.
        expect(aligned.left).toBe(wideContainer.left);
      });
    }
  });

  describe('placeLeftOfAnchor', () => {
    it('places popover to the left of anchor, vertically centered on the anchor', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
      });

      // horizontal: popover.right = anchor.left - offset → left = 400 - 8 - 250 = 142
      expect(result.left).toBe(142);
      // vertical: centered on the anchor — anchor center 120, popover half-height 50
      expect(result.top).toBe(70);
      expect(result.openLeft).toBe(true);
    });

    it('falls back to opening below the anchor when the popover cannot fully fit on its left', () => {
      // A clamped left placement would slide the menu over its own trigger
      // (the six-dots handle must stay visible), and the anchor's right side
      // is the block content. Opening below the anchor keeps the handle clear
      // and covers only content below — same as the context-menu placement.
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 200, right: 240 }),
        popoverSize: { width: 300, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
      });

      // space left of anchor = 200 - 8 = 192 < 300 → below: top = 140 + 8
      expect(result.top).toBe(148);
      expect(result.left).toBe(200);
      expect(result.openTop).toBe(false);
    });

    it('shifts down to the boundary when centering would overflow the top', () => {
      const result = resolvePosition({
        anchor: rect({ top: 20, bottom: 60, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 200 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
      });

      // centered would put top at 40 - 100 = -60 → clamped to the scope top (0)
      expect(result.top).toBe(0);
    });

    // notion-motion.md Round 38 §6: the Add view card stays on the fold menu's right with no room there,
    // slid in over its anchor until its right edge is 12.2 from the window.
    describe('asideStayMargin', () => {
      const input = (asideSide: 'left' | 'right', anchorLeft: number, anchorRight: number): Parameters<typeof resolvePosition>[0] => ({
        anchor: rect({ top: 478.2, bottom: 506.2, left: anchorLeft, right: anchorRight }),
        popoverSize: { width: 390, height: 233.9 },
        scopeBounds: rect({ top: 0, bottom: 717, left: 0, right: 800 }),
        viewportSize: { width: 800, height: 717 },
        scrollOffset: { x: 0, y: 0 },
        offset: 0,
        placeLeftOfAnchor: true,
        asideSide,
        viewportMargin: 11.8,
        asideStayMargin: 12.2,
      });

      it('keeps a right-side popover with no room on the right, its right edge the margin from the window', () => {
        const result = resolvePosition(input('right', 280.8, 562.8));

        expect(result.left).toBeCloseTo(397.8);
        expect(result.top).toBeCloseTo(492.2 - 233.9 / 2);
        expect(result.openLeft).toBe(false);
      });

      it('keeps a left-side popover with no room on the left, its left edge the margin from the window', () => {
        const result = resolvePosition(input('left', 200, 482));

        expect(result.left).toBeCloseTo(12.2);
        expect(result.openLeft).toBe(true);
      });

      it('changes nothing when the popover fits on its side', () => {
        const fits = { ...input('right', 100, 300) };
        const { asideStayMargin: _unused, ...plain } = fits;

        expect(resolvePosition(fits)).toEqual(resolvePosition(plain));
        expect(resolvePosition(fits).left).toBe(300);
      });
    });

    // notion-motion.md Round 33 §1 (r33-form-move-w1000.raw): the form's Move flyout opens left of
    // the Question options row, and flips to its right when the left has no room.
    describe('asideFlip', () => {
      const input = (windowWidth: number, rowLeft: number, flip: boolean): Parameters<typeof resolvePosition>[0] => ({
        anchor: rect({ top: 459.8, bottom: 487.8, left: rowLeft, right: rowLeft + 282 }),
        popoverSize: { width: 280, height: 123 },
        scopeBounds: rect({ top: 0, bottom: 717, left: 0, right: windowWidth }),
        viewportSize: { width: windowWidth, height: 717 },
        scrollOffset: { x: 0, y: 0 },
        offset: 0,
        placeLeftOfAnchor: true,
        asideSide: 'left',
        viewportMargin: 12,
        ...(flip ? { asideFlip: true } : {}),
      });

      it('opens on the right of the row, centred on it, when the left has no room', () => {
        const result = resolvePosition(input(1000, 96, true));

        expect(result.left).toBeCloseTo(378);
        expect(result.top).toBeCloseTo(412.3);
        expect(result.openLeft).toBe(false);
      });

      it('stays on the left when it fits there', () => {
        const result = resolvePosition(input(1512, 1213, true));

        expect(result.left).toBeCloseTo(933);
        expect(result.openLeft).toBe(true);
      });

      it('falls back below or above when neither side has room', () => {
        expect(resolvePosition(input(520, 96, true))).toEqual(resolvePosition(input(520, 96, false)));
      });

      it('flips a right-side popover to the left when only the left has room', () => {
        const result = resolvePosition({ ...input(1000, 600, true), asideSide: 'right' });

        expect(result.left).toBeCloseTo(320);
        expect(result.openLeft).toBe(true);
      });

      it('does not flip without the option', () => {
        expect(resolvePosition(input(1000, 96, false)).left).not.toBeCloseTo(378);
      });
    });

    // The table row grip's menu: beside the grip, its top 1.5px under the grip's top (user's Notion screenshot).
    describe('asideTopOffset', () => {
      const input = (gripTop: number, windowHeight: number): Parameters<typeof resolvePosition>[0] => ({
        anchor: rect({ top: gripTop, bottom: gripTop + 20, left: 60, right: 73.5 }),
        popoverSize: { width: 265, height: 300 },
        scopeBounds: rect({ top: 0, bottom: windowHeight, left: 0, right: 1000 }),
        viewportSize: { width: 1000, height: windowHeight },
        scrollOffset: { x: 0, y: 40 },
        offset: 2.5,
        placeLeftOfAnchor: true,
        asideSide: 'right',
        viewportMargin: 12,
        asideTopOffset: 1.5,
      });

      it('puts the top that far under the anchor top instead of centring on it', () => {
        const result = resolvePosition(input(100, 800));

        expect(result.top).toBeCloseTo(40 + 101.5);
        expect(result.left).toBeCloseTo(76);
      });

      it('still slides up to stay inside the window', () => {
        const result = resolvePosition(input(600, 800));

        expect(result.top).toBeCloseTo(40 + 800 - 12 - 300);
      });
    });

    describe("asideSide: 'right' (toolbarPosition: 'right')", () => {
      it('places the popover to the right of the anchor, vertically centered', () => {
        const result = resolvePosition({
          anchor: rect({ top: 100, bottom: 140, left: 600, right: 640 }),
          popoverSize: { width: 250, height: 100 },
          scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
          viewportSize: { width: 1024, height: 768 },
          scrollOffset: { x: 0, y: 0 },
          offset: 8,
          placeLeftOfAnchor: true,
          asideSide: 'right',
        });

        // horizontal: popover.left = anchor.right + offset → 640 + 8
        expect(result.left).toBe(648);
        // vertical: centered on the anchor — anchor center 120, popover half-height 50
        expect(result.top).toBe(70);
        expect(result.openLeft).toBe(false);
      });

      it('falls back to opening below when the popover cannot fully fit on the right', () => {
        const result = resolvePosition({
          anchor: rect({ top: 100, bottom: 140, left: 900, right: 940 }),
          popoverSize: { width: 300, height: 100 },
          scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
          viewportSize: { width: 1024, height: 768 },
          scrollOffset: { x: 0, y: 0 },
          offset: 8,
          placeLeftOfAnchor: true,
          asideSide: 'right',
        });

        // space right of the anchor = 1000 - 940 - 8 = 52 < 300 → below the anchor
        expect(result.top).toBe(148);
        expect(result.openTop).toBe(false);
      });

      it('keeps the historical left placement when asideSide is omitted', () => {
        const result = resolvePosition({
          anchor: rect({ top: 100, bottom: 140, left: 400, right: 440 }),
          popoverSize: { width: 250, height: 100 },
          scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
          viewportSize: { width: 1024, height: 768 },
          scrollOffset: { x: 0, y: 0 },
          offset: 8,
          placeLeftOfAnchor: true,
        });

        expect(result.left).toBe(142);
        expect(result.openLeft).toBe(true);
      });
    });

    it('respects scrollOffset when placeLeftOfAnchor is true', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 50, y: 200 },
        offset: 8,
        placeLeftOfAnchor: true,
      });

      expect(result.left).toBe(192); // 142 + 50
      expect(result.top).toBe(270); // anchor center doc (120 + 200) - half height (50)
    });

    it('clamps to the viewport-margin floor when centering would overflow the top', () => {
      const result = resolvePosition({
        anchor: rect({ top: 120, bottom: 160, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 400 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 50,
      });

      // Centered would put top at 140 - 200 = -60; shifted down to the
      // viewport-margin floor so the whole menu stays on screen. The anchor
      // (top 120) is below the floor, so the margin applies in full.
      expect(result.top).toBe(50);
    });

    it('regression: menu keeps the aesthetic gap from the screen top even when the handle touches it', () => {
      // The six-dots handle sits at the very top of the screen. The menu must
      // never touch the screen border: it stays at the small margin, and the
      // 24px-tall handle still overlaps the menu's span.
      const result = resolvePosition({
        anchor: rect({ top: 2, bottom: 26, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 200 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 8,
      });

      expect(result.top).toBe(8);
      // The handle still overlaps the menu span (pokes out by at most the margin).
      expect(result.top).toBeLessThan(26);
    });

    it('clamps to the viewport-margin floor in doc coords when page is scrolled', () => {
      const result = resolvePosition({
        anchor: rect({ top: 30, bottom: 70, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 300 },
        scopeBounds: rect({ top: -400, bottom: 1200, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 800 },
        scrollOffset: { x: 0, y: 400 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 50,
      });

      // Anchor center doc = 50 + 400 = 450, desired top = 450 - 150 = 300.
      // Viewport-margin floor = 400 + 50 = 450 → clamp to 450.
      expect(result.top).toBe(450);
    });

    it('keeps the whole popover inside viewport margins even when the anchor sits at the very top', () => {
      const result = resolvePosition({
        anchor: rect({ top: 5, bottom: 45, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 600 },
        scopeBounds: rect({ top: 0, bottom: 900, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 900 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 50,
      });

      // Centering is impossible; the menu shifts down just enough to fit —
      // the margin gap is unconditional so the menu never touches the border.
      expect(result.top).toBe(50);
      expect(result.top + 600).toBeLessThanOrEqual(900 - 50);
    });

    it('centers on the anchor when there is enough viewport room on both sides', () => {
      const result = resolvePosition({
        anchor: rect({ top: 400, bottom: 440, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 200 },
        scopeBounds: rect({ top: 0, bottom: 1000, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 800 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 50,
      });

      // Anchor center 420, half height 100 → top 320. Fits inside [50, 550].
      expect(result.top).toBe(320);
    });

    it('shifts up when centered position would overflow viewport bottom', () => {
      const result = resolvePosition({
        anchor: rect({ top: 700, bottom: 740, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 400 },
        scopeBounds: rect({ top: 0, bottom: 2000, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 800 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 50,
      });

      // Centered top = 720 - 200 = 520; bottom would be 920 > 750.
      // maxTop = 750 - 400 = 350. Clamp to 350.
      expect(result.top).toBe(350);
    });

    it('shifts up when page is scrolled and centered position overflows bottom', () => {
      const result = resolvePosition({
        anchor: rect({ top: 700, bottom: 740, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 400 },
        scopeBounds: rect({ top: -300, bottom: 1700, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 800 },
        scrollOffset: { x: 0, y: 300 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 50,
      });

      // Anchor center doc = 720 + 300 = 1020, desired top = 820.
      // maxTop = (300 + 800 - 50) - 400 = 650. Clamp to 650.
      expect(result.top).toBe(650);
    });

    it('regression: menu is vertically centered on the six-dots handle (goal spec)', () => {
      // Mirrors the real playground: toggler at (348, 220), 298x368 menu,
      // 1280x800 viewport. Centered placement fits (desired top 48 is only
      // 2px above the margin floor → clamped to 50, menu bottom 418 << 750).
      const result = resolvePosition({
        anchor: rect({ top: 220, bottom: 244, left: 348, right: 366, width: 18, height: 24 }),
        popoverSize: { width: 298, height: 368 },
        scopeBounds: rect({ top: 0, bottom: 2000, left: 0, right: 1280 }),
        viewportSize: { width: 1280, height: 800 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 50,
      });

      // Anchor center 232, half height 184 → desired 48, floor 50.
      expect(result.top).toBe(50);
      // And it must stay horizontally attached to the toggler.
      expect(result.left).toBe(348 - 8 - 298);
    });

    it('regression: playground gutter 21px short — menu opens below the handle, leaving the six-dots button fully visible', () => {
      // Mirrors the real playground: toggler at left=285, 298-wide menu. A
      // clamped left placement (menu at 0..298) would cover the toggler at
      // x=285; opening below keeps the handle visible above the menu.
      const result = resolvePosition({
        anchor: rect({ top: 166, bottom: 190, left: 285, right: 303, width: 18, height: 24 }),
        popoverSize: { width: 298, height: 400 },
        scopeBounds: rect({ top: 0, bottom: 2000, left: 0, right: 1280 }),
        viewportSize: { width: 1280, height: 800 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 50,
      });

      expect(result.top).toBe(190 + 8);
      expect(result.left).toBe(285);
      expect(result.openTop).toBe(false);
    });

    it('regression: menu keeps the aesthetic gap from the screen bottom even when the handle touches it', () => {
      // The six-dots handle sits at the very bottom of the screen. The menu
      // must never touch the screen border: its bottom stops at the margin
      // gap, and the handle still overlaps the menu's span.
      const result = resolvePosition({
        anchor: rect({ top: 776, bottom: 800, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 400 },
        scopeBounds: rect({ top: 0, bottom: 2000, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 800 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 8,
      });

      // Menu bottom = 800 - 8 = 792 → top = 392. Gap preserved.
      expect(result.top).toBe(392);
      // The handle still overlaps the menu span (pokes out by at most the margin).
      expect(result.top + 400).toBeGreaterThan(776);
    });

    it('regression: bottom gap is preserved in doc coords when page is scrolled', () => {
      const result = resolvePosition({
        anchor: rect({ top: 770, bottom: 794, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 400 },
        scopeBounds: rect({ top: -300, bottom: 1700, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 800 },
        scrollOffset: { x: 0, y: 300 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 8,
      });

      // Ceiling = 300 + 800 - 8 = 1092 → top = 1092 - 400 = 692.
      expect(result.top).toBe(692);
    });

    /**
     * LAW: exhaustive invariant sweep. Every regression this file pins was
     * first noticed by a user at an anchor position the hand-picked cases
     * missed (mid-viewport was tested, the extremes were not). This sweep
     * moves the anchor through every position — including past the screen
     * edges — and asserts the full USER-SPECIFIED contract at each one:
     *
     *   1. GAP: the menu never touches the screen border (>= margin away),
     *   2. ATTACHMENT: an on-screen handle always overlaps the menu's span,
     *   3. CENTERED: when centering violates nothing, the menu is centered.
     *
     * If a placement change breaks any of these for ANY anchor position,
     * this fails with the exact offending position in the message.
     */
    describe('LAW: gap/attachment/centering invariants hold for every anchor position', () => {
      const viewportSize = { width: 1280, height: 720 };
      const margin = 8;
      const popoverSize = { width: 298, height: 370 };
      const handleHeight = 24;
      const scrollOffsets = [0, 353];

      scrollOffsets.forEach((scrollY) => {
        it(`sweeps anchor top from offscreen-above to offscreen-below (scrollY=${scrollY})`, () => {
          for (let anchorTop = -handleHeight; anchorTop <= viewportSize.height; anchorTop += 7) {
            const anchor = rect({
              top: anchorTop,
              bottom: anchorTop + handleHeight,
              left: 400,
              right: 418,
              width: 18,
              height: handleHeight,
            });
            const result = resolvePosition({
              anchor,
              popoverSize,
              scopeBounds: rect({ top: -3000, bottom: 5000, left: 0, right: viewportSize.width }),
              viewportSize,
              scrollOffset: { x: 0, y: scrollY },
              offset: 8,
              placeLeftOfAnchor: true,
              viewportMargin: margin,
            });
            const label = `anchorTop=${anchorTop} scrollY=${scrollY}`;
            const menuTop = result.top - scrollY;
            const menuBottom = menuTop + popoverSize.height;

            // 1. GAP — the menu never touches the screen border.
            expect(menuTop, `${label}: menu touches screen top`).toBeGreaterThanOrEqual(margin);
            expect(menuBottom, `${label}: menu touches screen bottom`).toBeLessThanOrEqual(viewportSize.height - margin);

            // 2. ATTACHMENT — an on-screen handle overlaps the menu's span.
            if (anchorTop >= 0 && anchorTop + handleHeight <= viewportSize.height) {
              expect(anchor.bottom, `${label}: handle fully above the menu`).toBeGreaterThan(menuTop);
              expect(anchor.top, `${label}: handle fully below the menu`).toBeLessThan(menuBottom);
            }

            // 3. CENTERED — when centering violates nothing, the menu is centered.
            const desiredTop = anchorTop + handleHeight / 2 - popoverSize.height / 2;

            if (desiredTop >= margin && desiredTop + popoverSize.height <= viewportSize.height - margin) {
              expect(menuTop, `${label}: menu not centered on the handle`).toBe(desiredTop);
            }

            // The menu always stays fully left of the handle (never covers it).
            expect(result.left - 0 + popoverSize.width, `${label}: menu covers the handle`).toBeLessThanOrEqual(anchor.left);
          }
        });
      });
    });

    it('pins to the viewport-margin floor when popover is taller than viewport minus margins', () => {
      const result = resolvePosition({
        anchor: rect({ top: 300, bottom: 340, left: 400, right: 440 }),
        popoverSize: { width: 250, height: 900 },
        scopeBounds: rect({ top: 0, bottom: 2000, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 800 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
        placeLeftOfAnchor: true,
        viewportMargin: 50,
      });

      // viewport window = 800 - 100 = 700 < popover height 900. Align to top floor.
      expect(result.top).toBe(50);
    });
  });

  describe('scope boundary', () => {
    it('uses scope bottom instead of viewport when scope is smaller', () => {
      const result = resolvePosition({
        anchor: rect({ top: 300, bottom: 340, left: 50, right: 200 }),
        popoverSize: { width: 200, height: 200 },
        scopeBounds: rect({ top: 0, bottom: 400, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      // spaceBelow = min(768, 400) - 340 - 8 = 52 (not enough for 200)
      // spaceAbove = 300 - 8 = 292 (enough)
      expect(result.openTop).toBe(true);
      expect(result.top).toBe(92); // 300 - 8 - 200
    });

    it('uses scope right instead of viewport when scope is smaller', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 300, right: 400 }),
        popoverSize: { width: 250, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 500 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
        offset: 8,
      });

      // spaceRight = min(1024, 500) - 300 = 200 (not enough for 250)
      // spaceLeft = 400 - 0 = 400 (enough)
      expect(result.openLeft).toBe(true);
      expect(result.left).toBe(150); // 400 - 250
    });

    it('defaults offset to 8 when not provided', () => {
      const result = resolvePosition({
        anchor: rect({ top: 100, bottom: 140, left: 50, right: 200 }),
        popoverSize: { width: 200, height: 100 },
        scopeBounds: rect({ top: 0, bottom: 800, left: 0, right: 1000 }),
        viewportSize: { width: 1024, height: 768 },
        scrollOffset: { x: 0, y: 0 },
      });

      expect(result.top).toBe(148); // 140 + 8 (default)
    });

    it('stays below anchor when neither direction fits to keep popover adjacent to trigger', () => {
      // Regression: drawer scenario where the trigger is near the bottom of the viewport.
      // When neither direction fits, the popover should stay below (preferred direction)
      // instead of flipping above and getting clamped to the boundary top — which
      // would detach the popover from the trigger.
      const result = resolvePosition({
        anchor: rect({ top: 384, bottom: 408, left: 762, right: 786 }),
        popoverSize: { width: 291, height: 400 },
        scopeBounds: rect({ top: 0, bottom: 720, left: 0, right: 1280 }),
        viewportSize: { width: 1280, height: 720 },
        scrollOffset: { x: 0, y: 3165 },
        offset: 8,
      });

      // spaceBelow = 720 - 408 - 8 = 304, spaceAbove = 384 - 8 = 376
      // Neither fits 400px → stay below to keep popover adjacent to trigger
      expect(result.openTop).toBe(false);
      expect(result.top).toBe(3581); // 408 + 8 + 3165 = viewport 416
    });
  });
  // notion-motion.md Round 38 §4 (r38-manage-sources.raw): the data source ⋯ menu's right edge is on the button's.
  describe('cover placement with alignEnd', () => {
    const base = {
      anchor: rect({ top: 404.1, bottom: 404.1, left: 1470, right: 1494, width: 24, height: 0 }),
      scopeBounds: rect({ top: 0, bottom: 717, left: 0, right: 1512 }),
      viewportSize: { width: 1512, height: 717 },
      scrollOffset: { x: 0, y: 0 },
      viewportMargin: 12,
      cover: true,
      alignEnd: true,
      popoverSize: { width: 200, height: 65 },
    };

    it('puts its right edge on the anchor\'s right edge', () => {
      expect(resolvePosition(base).left).toBe(1294);
    });

    it('puts its left edge on the anchor\'s left edge in RTL', () => {
      expect(resolvePosition({ ...base, direction: 'rtl' as const, anchor: rect({ top: 404.1, bottom: 404.1, left: 18, right: 42, width: 24, height: 0 }) }).left).toBe(18);
    });

    // notion-motion.md Round 87 §2 (r87-n-calas-open-mo.raw): a menu hung from the anchor's end grows from that corner (origin 250px 0).
    it('reports the end side, so the open motion grows from the anchor\'s corner', () => {
      expect(resolvePosition(base).openLeft).toBe(true);
      expect(resolvePosition({ ...base, direction: 'rtl' as const, anchor: rect({ top: 404.1, bottom: 404.1, left: 18, right: 42, width: 24, height: 0 }) }).openLeft).toBe(false);
    });
  });

  // notion-motion.md Round 21 §1: a database colour flyout that does not fit below opens above its button,
  // bottom = button top - 4 (r21-cc-date-val.raw, r21-cc-add3.raw).
  describe('cover placement that flips above', () => {
    // A button 28 tall at y 578 in a 717 window; the flyout is placed 4 under it, the flip 4 over it.
    const base = {
      anchor: rect({ top: 610, bottom: 610, left: 1226, right: 1484, width: 258, height: 0 }),
      scopeBounds: rect({ top: 0, bottom: 717, left: 0, right: 1512 }),
      viewportSize: { width: 1512, height: 717 },
      scrollOffset: { x: 0, y: 0 },
      viewportMargin: 12,
      cover: true,
      coverFlipOffset: 36,
    };

    it('opens above, its bottom 4 over the button, when it fits there and not below', () => {
      const result = resolvePosition({ ...base, popoverSize: { width: 258, height: 403 } });

      expect(result.top).toBe(574 - 403);
      expect(result.openTop).toBe(true);
    });

    it('stays below when it fits below', () => {
      const result = resolvePosition({ ...base, popoverSize: { width: 258, height: 84 } });

      expect(result.top).toBe(610);
      expect(result.openTop).toBe(false);
    });

    it('keeps its bottom when it shrinks after opening above', () => {
      const result = resolvePosition({ ...base, popoverSize: { width: 258, height: 84 }, coverStayAbove: true });

      expect(result.top).toBe(574 - 84);
      expect(result.openTop).toBe(true);
    });

    it('slides as before when it fits neither side', () => {
      const result = resolvePosition({ ...base, popoverSize: { width: 258, height: 600 } });

      expect(result.top).toBe(717 - 12 - 600);
      expect(result.openTop).toBe(false);
    });

    // notion-motion.md Round 23 §1 (r23-flipH-*.raw): the Date filter popover under a chip at 277-301, 4 under it;
    // 8 from the window top and bottom, 12 sideways. Below when it fits, else above, else it slides up over its chip.
    describe('with coverVerticalMargin', () => {
      const chip = {
        ...base,
        anchor: rect({ top: 305, bottom: 305, left: 539, right: 799, width: 260, height: 0 }),
        coverFlipOffset: 32,
        coverVerticalMargin: 8,
      };
      const at = (height: number, innerHeight: number): ReturnType<typeof resolvePosition> => resolvePosition({
        ...chip,
        scopeBounds: rect({ top: 0, bottom: innerHeight, left: 0, right: 1512 }),
        viewportSize: { width: 1512, height: innerHeight },
        popoverSize: { width: 260, height },
      });

      it.each([
        [626, 313, 305, false],
        [624, 312, 304, false],
        [622, 311, 303, false],
        [600, 300, 292, false],
        [560, 280, 272, false],
        [530, 265, 8, true],
      ])('in a %s-tall window, a %s-tall popover sits at %s', (innerHeight, height, top, above) => {
        const result = at(height, innerHeight);

        expect(result.top).toBe(top);
        expect(result.openTop).toBe(above);
      });

      it('keeps 12 sideways', () => {
        const result = resolvePosition({ ...chip, anchor: rect({ top: 305, bottom: 305, left: 1400, right: 1660, width: 260, height: 0 }), popoverSize: { width: 260, height: 100 } });

        expect(result.left).toBe(1512 - 12 - 260);
      });
    });
  });

  // notion-motion.md Round 30 §3: the Load more menu's right edge sits on the ⋯'s right edge.
  describe('alignEnd', () => {
    const input = {
      anchor: rect({ top: 300, bottom: 324, left: 651.4, right: 675.4 }),
      popoverSize: { width: 200, height: 153 },
      scopeBounds: rect({ top: 0, bottom: 717, left: 0, right: 1512 }),
      viewportSize: { width: 1512, height: 717 },
      scrollOffset: { x: 0, y: 0 },
      offset: 8,
    };

    it('puts the popover\'s end edge on the anchor\'s end edge', () => {
      expect(resolvePosition({ ...input, alignEnd: true }).left).toBeCloseTo(475.4, 5);
      expect(resolvePosition(input).left).toBeCloseTo(651.4, 5);
    });

    it('still keeps the popover inside the window', () => {
      expect(resolvePosition({ ...input, anchor: rect({ top: 300, bottom: 324, left: 20, right: 44 }), alignEnd: true }).left).toBe(0);
    });
  });

  // notion-motion.md Round 55 §5: the peek mode menu sits centred under its button.
  describe('alignCenter', () => {
    const input = {
      anchor: rect({ top: 10, bottom: 34, left: 827.5, right: 851.5 }),
      popoverSize: { width: 220, height: 160 },
      scopeBounds: rect({ top: 0, bottom: 717, left: 0, right: 1512 }),
      viewportSize: { width: 1512, height: 717 },
      scrollOffset: { x: 0, y: 0 },
      offset: 0,
    };

    it('centres the popover under the anchor', () => {
      expect(resolvePosition({ ...input, alignCenter: true })).toMatchObject({ left: 729.5, top: 34 });
    });

    it('still keeps the popover inside the window', () => {
      expect(resolvePosition({ ...input, anchor: rect({ top: 10, bottom: 34, left: 1480, right: 1504 }), alignCenter: true }).left).toBe(1292);
      expect(resolvePosition({ ...input, anchor: rect({ top: 10, bottom: 34, left: 8, right: 32 }), alignCenter: true }).left).toBe(0);
    });
  });
});

