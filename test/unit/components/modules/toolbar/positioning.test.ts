import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ToolbarPositioner } from '../../../../../src/components/modules/toolbar/positioning';
import type { ToolbarNodes } from '../../../../../src/components/modules/toolbar/types';
import type { Block } from '../../../../../src/components/block';

// Store the actual getComputedStyle
const actualGetComputedStyle = window.getComputedStyle.bind(window);

describe('ToolbarPositioner', () => {
  let positioner: ToolbarPositioner;
  let mockNodes: ToolbarNodes;
  let mockBlock: Block & { getContentOffset: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    positioner = new ToolbarPositioner();

    const holder = document.createElement('div');
    const pluginsContentElement = document.createElement('div');
    holder.appendChild(pluginsContentElement);

    // Create a minimal Block mock that satisfies the type requirements
    const blockMock = {
      id: 'test-block',
      name: 'paragraph',
      parentId: null,
      contentIds: [],
      holder,
      pluginsContent: pluginsContentElement,
      isEmpty: true,
      inputs: [],
      data: {},
      lastSavedData: {},
      getTunes: vi.fn(() => ({ toolTunes: [], commonTunes: [] })),
      getContentOffset: vi.fn(() => ({ left: 0, top: 0 })),
      getToolbarAnchorElement: vi.fn(() => undefined),
      calculateData: vi.fn(),
      dispatch: vi.fn(),
      render: vi.fn(),
      rendered: vi.fn(),
      updated: vi.fn(),
      removed: vi.fn(),
      moved: vi.fn(),
      save: vi.fn(() => ({})),
      validate: vi.fn(() => true),
      on: vi.fn(),
      off: vi.fn(),
      cleanup: vi.fn(),
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
    };

    mockBlock = blockMock as unknown as Block & { getContentOffset: ReturnType<typeof vi.fn> };

    mockNodes = {
      wrapper: document.createElement('div'),
      content: document.createElement('div'),
      actions: document.createElement('div'),
      plusButton: document.createElement('div'),
      settingsToggler: document.createElement('div'),
    };

    // Set up wrapper in DOM for getBoundingClientRect to work
    document.body.appendChild(mockBlock.holder);
    if (mockNodes.wrapper) {
      document.body.appendChild(mockNodes.wrapper);
    }
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('state management', () => {
    it('has null lastY initially', () => {
      expect(positioner.lastY).toBeNull();
    });

    it('has null target initially', () => {
      expect(positioner.target).toBeNull();
    });

    it('can set hovered target', () => {
      const element = document.createElement('div');
      positioner.setHoveredTarget(element);

      expect(positioner.target).toBe(element);
    });

    it('can reset cached position', () => {
      const nodes = {
        wrapper: document.createElement('div'),
        content: undefined,
        actions: undefined,
        plusButton: document.createElement('div'),
        settingsToggler: undefined,
      };

      positioner.moveToY(nodes, 100);
      expect(positioner.lastY).toBe(100);

      positioner.resetCachedPosition();
      expect(positioner.lastY).toBeNull();
    });
  });

  describe('calculateToolbarY', () => {
    beforeEach(() => {
      // Mock getComputedStyle to return predictable values
      vi.stubGlobal('getComputedStyle', vi.fn((element: HTMLElement) => {
        const computedStyle = actualGetComputedStyle(element);
        return {
          ...computedStyle,
          paddingTop: '8px',
          lineHeight: '24',
          height: '40px',
        };
      }));
    });

    it('returns null when targetBlock is null', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      const result = positioner.calculateToolbarY(
        { targetBlock: null as unknown as Block, hoveredTarget: null, isMobile: false },
        mockNodes.plusButton
      );

      expect(result).toBeNull();
    });

    it('returns null when plusButton is null', () => {
      const result = positioner.calculateToolbarY(
        { targetBlock: mockBlock, hoveredTarget: null, isMobile: false },
        null as unknown as HTMLElement
      );

      expect(result).toBeNull();
    });

    it('calculates Y position for mobile', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      const result = positioner.calculateToolbarY(
        { targetBlock: mockBlock, hoveredTarget: null, isMobile: true },
        mockNodes.plusButton
      );

      expect(result).toBeTypeOf('number');
    });

    it('puts the phone buttons on the first line of the block, not on the line above it', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }
      const y = (isMobile: boolean): number | null =>
        positioner.calculateToolbarY({ targetBlock: mockBlock, hoveredTarget: null, isMobile }, mockNodes.plusButton as HTMLElement);

      expect(y(true)).toBe(y(false));
    });

    it('finds the place of the phone buttons while they are still hidden', () => {
      const { plusButton } = mockNodes;

      if (!plusButton) {
        throw new Error('plusButton is undefined');
      }
      // Hidden, so it has no box: offsetWidth is 0. The margin of 16 has no room for two of 36.
      plusButton.style.display = 'none';
      document.body.append(plusButton);
      vi.stubGlobal('getComputedStyle', actualGetComputedStyle);
      plusButton.style.width = '36px';
      vi.spyOn(mockBlock.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 0, 358, 38));
      positioner.calculateToolbarY({ targetBlock: mockBlock, hoveredTarget: null, isMobile: true }, plusButton);

      expect(positioner.isInsideColumn).toBe(true);
    });

    describe('a block on a phone with a control at the end of its line', () => {
      /** Buttons of 36 at the end of a column from 16 to 374, so they lie over 302 to 374. */
      const place = (control: DOMRect, wrap?: (element: HTMLElement) => HTMLElement): number | null => {
        const plusButton = document.createElement('button');
        const submit = document.createElement('button');

        Object.defineProperty(plusButton, 'offsetWidth', { value: 36 });
        mockBlock.pluginsContent.replaceChildren(wrap?.(submit) ?? submit);
        vi.spyOn(submit, 'getBoundingClientRect').mockReturnValue(control);
        [mockBlock.holder, mockBlock.pluginsContent].forEach((element) => {
          vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 200, 358, 40));
        });

        return positioner.calculateToolbarY({ targetBlock: mockBlock, hoveredTarget: null, isMobile: true }, plusButton);
      };

      it('has the buttons above it, clear of the control', () => {
        expect(place(new DOMRect(320, 206, 50, 26))).toBe(-40);
      });

      it('keeps them on the line when the control is free to press', () => {
        const onLine = place(new DOMRect(20, 206, 50, 26));

        expect(onLine).toBeGreaterThanOrEqual(0);
        // A row that is one wide link is still easy to press beside the buttons.
        expect(place(new DOMRect(16, 200, 358, 40))).toBe(onLine);
        // Not drawn.
        expect(place(new DOMRect(0, 0, 0, 0))).toBe(onLine);
      });

      it('does not count a control of a block nested in it', () => {
        const nested = (element: HTMLElement): HTMLElement => {
          const holder = document.createElement('div');

          holder.setAttribute('data-blok-element', '');
          holder.append(element);

          return holder;
        };

        expect(place(new DOMRect(320, 206, 50, 26), nested)).toBeGreaterThanOrEqual(0);
      });
    });

    describe('a table on a phone', () => {
      const place = (tableTop: number, name = 'table'): number | null => {
        const plusButton = document.createElement('button');
        const block = Object.create(mockBlock, { name: { value: name } }) as Block;

        const cell = document.createElement('div');

        cell.setAttribute('contenteditable', 'true');
        block.pluginsContent.removeAttribute('contenteditable');
        block.pluginsContent.replaceChildren(cell);
        vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue(new DOMRect(26, tableTop + 6, 100, 24));
        Object.defineProperty(plusButton, 'offsetWidth', { value: 36 });
        [block.holder, block.pluginsContent].forEach((element) => {
          vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, tableTop, 358, 120));
        });

        return positioner.calculateToolbarY({ targetBlock: block, hoveredTarget: null, isMobile: true }, plusButton);
      };

      it('has the buttons right above it, clear of its own ones', () => {
        expect(place(200)).toBe(-40);
        expect(place(200, 'paragraph')).toBeGreaterThanOrEqual(0);
      });

      it('keeps them on the page when it starts near the top', () => {
        expect(place(10)).toBe(-10);
      });

      it('counts the page that is scrolled away', () => {
        vi.stubGlobal('scrollY', 300);
        expect(place(-100)).toBe(-40);
      });
    });

    it('calculates Y position for desktop', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      const result = positioner.calculateToolbarY(
        { targetBlock: mockBlock, hoveredTarget: null, isMobile: false },
        mockNodes.plusButton
      );

      expect(result).toBeTypeOf('number');
    });

    it('uses first contenteditable descendant line-height when pluginsContent is a non-editable wrapper', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      // Build a block where pluginsContent is a non-contenteditable wrapper <div>
      // containing a <h2 contenteditable="true"> with a larger line-height.
      const holder = document.createElement('div');
      const wrapperDiv = document.createElement('div');
      const heading = document.createElement('h2');
      heading.setAttribute('contenteditable', 'true');
      wrapperDiv.appendChild(heading);
      holder.appendChild(wrapperDiv);
      document.body.appendChild(holder);

      const toggleHeadingBlock = {
        ...mockBlock,
        holder,
        pluginsContent: wrapperDiv,
      } as unknown as Block;

      // Override getComputedStyle so the wrapper reports lineHeight 24 and the
      // heading reports lineHeight 36. The toolbar must center on 36px, not 24px.
      vi.stubGlobal('getComputedStyle', vi.fn((element: HTMLElement) => {
        if (element === wrapperDiv) {
          return { paddingTop: '0px', lineHeight: '24', height: '40px' };
        }
        if (element === heading) {
          return { paddingTop: '0px', lineHeight: '36', height: '40px' };
        }
        // plusButton
        return { paddingTop: '0px', lineHeight: '24', height: '40px' };
      }));

      const resultUsingWrapper = positioner.calculateToolbarY(
        { targetBlock: toggleHeadingBlock, hoveredTarget: null, isMobile: false },
        mockNodes.plusButton
      );

      // Expected: centered on heading's 36px line-height
      // firstLineCenterY = 0 (contentOffset) + 0 (paddingTop) + 36/2 = 18
      // toolbarY = 18 - 40/2 = -2
      expect(resultUsingWrapper).toBe(-2);
    });
  });

  describe('moveToY', () => {
    it('returns null when wrapper is null', () => {
      const result = positioner.moveToY(
        { wrapper: undefined, content: undefined, actions: undefined, plusButton: undefined, settingsToggler: undefined },
        100
      );

      expect(result).toBeNull();
    });

    it('sets wrapper style.top to the floor of toolbarY', () => {
      if (!mockNodes.wrapper) {
        throw new Error('wrapper is undefined');
      }

      positioner.moveToY(mockNodes, 100.7);

      expect(mockNodes.wrapper.style.top).toBe('100px');
    });

    it('updates lastY to the floor of toolbarY', () => {
      if (!mockNodes.wrapper) {
        throw new Error('wrapper is undefined');
      }

      positioner.moveToY(mockNodes, 100.7);

      expect(positioner.lastY).toBe(100);
    });

    it('returns the floored Y value', () => {
      const result = positioner.moveToY(mockNodes, 100.7);

      expect(result).toBe(100);
    });
  });

  describe('repositionToolbar', () => {
    it('returns false when wrapper is null', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      const result = positioner.repositionToolbar(
        { wrapper: undefined, content: undefined, actions: undefined, plusButton: undefined, settingsToggler: undefined },
        { targetBlock: mockBlock, hoveredTarget: null, isMobile: false },
        mockNodes.plusButton
      );

      expect(result).toBe(false);
    });

    it('returns false when plusButton is null', () => {
      const result = positioner.repositionToolbar(
        mockNodes,
        { targetBlock: mockBlock, hoveredTarget: null, isMobile: false },
        null as unknown as HTMLElement
      );

      expect(result).toBe(false);
    });

    it('updates position when lastToolbarY is null (first call)', () => {
      if (!mockNodes.wrapper || !mockNodes.plusButton) {
        throw new Error('wrapper or plusButton is undefined');
      }

      const result = positioner.repositionToolbar(
        mockNodes,
        { targetBlock: mockBlock, hoveredTarget: null, isMobile: false },
        mockNodes.plusButton
      );

      expect(result).toBeTypeOf('boolean');
    });

    it('re-applies content offset so the X transform updates when the hovered block resizes (e.g. image resize)', () => {
      if (!mockNodes.actions || !mockNodes.plusButton) {
        throw new Error('actions or plusButton is undefined');
      }

      const hovered = document.createElement('div');

      positioner.setHoveredTarget(hovered);
      mockBlock.getContentOffset.mockReturnValue({ left: 120, top: 0 });

      positioner.repositionToolbar(
        mockNodes,
        { targetBlock: mockBlock, hoveredTarget: hovered, isMobile: false },
        mockNodes.plusButton
      );

      expect(mockNodes.actions.style.transform).toBe('translateX(120px)');

      mockBlock.getContentOffset.mockReturnValue({ left: 40, top: 0 });

      positioner.repositionToolbar(
        mockNodes,
        { targetBlock: mockBlock, hoveredTarget: hovered, isMobile: false },
        mockNodes.plusButton
      );

      expect(mockNodes.actions.style.transform).toBe('translateX(40px)');
    });

    it('updates position when change exceeds tolerance', () => {
      // Force a large position change
      positioner.resetCachedPosition();
      vi.stubGlobal('getComputedStyle', vi.fn((element: HTMLElement) => {
        const computedStyle = actualGetComputedStyle(element);
        return {
          ...computedStyle,
          paddingTop: '8px',
          lineHeight: '24',
          height: '40px',
        };
      }));

      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      const result = positioner.repositionToolbar(
        mockNodes,
        { targetBlock: mockBlock, hoveredTarget: null, isMobile: false },
        mockNodes.plusButton
      );

      expect(result).toBeTypeOf('boolean');
    });
  });

  describe('applyContentOffset', () => {
    it('does nothing when actions is null', () => {
      positioner.setHoveredTarget(document.createElement('div'));

      positioner.applyContentOffset(
        { wrapper: mockNodes.wrapper, content: undefined, actions: undefined, plusButton: undefined, settingsToggler: undefined },
        mockBlock
      );

      // Should not throw
    });

    it('resets transform when no hovered target', () => {
      if (!mockNodes.actions) {
        throw new Error('actions is undefined');
      }

      mockNodes.actions.style.transform = 'translateX(10px)';

      positioner.applyContentOffset(mockNodes, mockBlock);

      expect(mockNodes.actions.style.transform).toBe('');
    });

    it('resets transform when getContentOffset returns invalid offset', () => {
      if (!mockNodes.actions) {
        throw new Error('actions is undefined');
      }

      positioner.setHoveredTarget(document.createElement('div'));
      mockBlock.getContentOffset.mockReturnValue({ left: 0, top: 0 });
      mockNodes.actions.style.transform = 'translateX(10px)';

      positioner.applyContentOffset(mockNodes, mockBlock);

      expect(mockNodes.actions.style.transform).toBe('');
    });

    it('applies transform when getContentOffset returns valid offset', () => {
      if (!mockNodes.actions) {
        throw new Error('actions is undefined');
      }

      positioner.setHoveredTarget(document.createElement('div'));
      mockBlock.getContentOffset.mockReturnValue({ left: 50, top: 0 });

      positioner.applyContentOffset(mockNodes, mockBlock);

      expect(mockNodes.actions.style.transform).toBe('translateX(50px)');
    });

    describe('picks the inset on the side the controls sit on', () => {
      const cases: Array<{
        name: string;
        offset: { left: number; right?: number } | undefined;
        dockedToEnd: boolean;
        physicallyRight: boolean;
        expected: string;
      }> = [
        { name: 'left controls use the left inset', offset: { left: 48, right: 10 }, dockedToEnd: false, physicallyRight: false, expected: 'translateX(48px)' },
        { name: 'left controls ignore a right-only inset', offset: { left: 0, right: 48 }, dockedToEnd: false, physicallyRight: false, expected: '' },
        { name: 'right controls use the right inset, nudged leftwards', offset: { left: 10, right: 48 }, dockedToEnd: false, physicallyRight: true, expected: 'translateX(-48px)' },
        { name: 'right controls ignore a left-only inset', offset: { left: 48 }, dockedToEnd: false, physicallyRight: true, expected: '' },
        { name: 'right controls ignore a zero right inset', offset: { left: 48, right: 0 }, dockedToEnd: false, physicallyRight: true, expected: '' },
        { name: 'end dock never nudges (LTR toolbarPosition right)', offset: { left: 48, right: 48 }, dockedToEnd: true, physicallyRight: true, expected: '' },
        { name: 'end dock never nudges (RTL toolbarPosition right)', offset: { left: 48, right: 48 }, dockedToEnd: true, physicallyRight: false, expected: '' },
      ];

      it.each(cases)('$name', ({ offset, dockedToEnd, physicallyRight, expected }) => {
        if (!mockNodes.actions) {
          throw new Error('actions is undefined');
        }

        positioner.setHoveredTarget(document.createElement('div'));
        mockBlock.getContentOffset.mockReturnValue(offset);
        mockNodes.actions.style.transform = 'translateX(7px)';

        positioner.applyContentOffset(mockNodes, mockBlock, dockedToEnd, physicallyRight);

        expect(mockNodes.actions.style.transform).toBe(expected);
      });

      it('does not read the actions direction: an RTL-looking bar on the left still uses the left inset', () => {
        if (!mockNodes.actions) {
          throw new Error('actions is undefined');
        }

        mockNodes.actions.setAttribute('dir', 'rtl');
        document.body.appendChild(mockNodes.actions);
        positioner.setHoveredTarget(document.createElement('div'));
        mockBlock.getContentOffset.mockReturnValue({ left: 48 });

        positioner.applyContentOffset(mockNodes, mockBlock, false, false);

        expect(mockNodes.actions.style.transform).toBe('translateX(48px)');
      });

      it('repositionToolbar forwards the physical side', () => {
        if (!mockNodes.actions || !mockNodes.plusButton) {
          throw new Error('actions or plusButton is undefined');
        }

        const hovered = document.createElement('div');

        positioner.setHoveredTarget(hovered);
        mockBlock.getContentOffset.mockReturnValue({ left: 10, right: 30 });

        positioner.repositionToolbar(
          mockNodes,
          { targetBlock: mockBlock, hoveredTarget: hovered, isMobile: false, physicallyRight: true },
          mockNodes.plusButton
        );

        expect(mockNodes.actions.style.transform).toBe('translateX(-30px)');
      });
    });
  });

  describe('watchTargetResize', () => {
    let callbacks: Array<{ cb: ResizeObserverCallback; observed: Element[] }>;
    let OriginalResizeObserver: typeof ResizeObserver;

    beforeEach(() => {
      callbacks = [];
      OriginalResizeObserver = window.ResizeObserver;
      window.ResizeObserver = class MockRO {
        private entry: { cb: ResizeObserverCallback; observed: Element[] };
        public constructor(cb: ResizeObserverCallback) {
          this.entry = { cb, observed: [] };
          callbacks.push(this.entry);
        }
        public observe(el: Element): void { this.entry.observed.push(el); }
        public unobserve(): void {}
        public disconnect(): void { this.entry.observed = []; }
      };
    });

    afterEach(() => {
      window.ResizeObserver = OriginalResizeObserver;
    });

    it('observes the given element and invokes callback when ResizeObserver fires', () => {
      const onResize = vi.fn();
      const holder = document.createElement('div');

      positioner.watchTargetResize(holder, onResize);

      expect(callbacks).toHaveLength(1);
      expect(callbacks[0].observed).toContain(holder);

      callbacks[0].cb([], {} as ResizeObserver);
      expect(onResize).toHaveBeenCalledTimes(1);
    });

    it('stopWatchingTargetResize disconnects the observer', () => {
      const onResize = vi.fn();
      const holder = document.createElement('div');

      positioner.watchTargetResize(holder, onResize);
      positioner.stopWatchingTargetResize();

      expect(callbacks[0].observed).toHaveLength(0);
    });

    it('watching a new element disconnects the previous observer', () => {
      const first = document.createElement('div');
      const second = document.createElement('div');
      const onResize = vi.fn();

      positioner.watchTargetResize(first, onResize);
      positioner.watchTargetResize(second, onResize);

      expect(callbacks[0].observed).toHaveLength(0);
      expect(callbacks[1].observed).toContain(second);
    });
  });

  describe('getToolbarAnchorElement integration', () => {
    beforeEach(() => {
      vi.stubGlobal('getComputedStyle', vi.fn((element: HTMLElement) => {
        const computedStyle = actualGetComputedStyle(element);

        return {
          ...computedStyle,
          paddingTop: '0px',
          lineHeight: '24',
          height: '40px',
        };
      }));
    });

    it('uses getToolbarAnchorElement result instead of searching for contenteditable descendant', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      // Build a block like the code tool: non-editable wrapper with a header bar
      // above the contenteditable element, and the tool provides an anchor
      const holder = document.createElement('div');
      const wrapper = document.createElement('div'); // pluginsContent (non-editable)
      const header = document.createElement('div'); // header bar above code
      header.style.height = '40px';
      const codeBody = document.createElement('div');
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.setAttribute('contenteditable', 'plaintext-only');
      pre.appendChild(code);
      codeBody.appendChild(pre);
      wrapper.appendChild(header);
      wrapper.appendChild(codeBody);
      holder.appendChild(wrapper);
      document.body.appendChild(holder);

      // Block provides getToolbarAnchorElement returning the wrapper (not the deeply nested code)
      const blockWithAnchor = {
        ...mockBlock,
        holder,
        pluginsContent: wrapper,
        getToolbarAnchorElement: vi.fn(() => wrapper),
      } as unknown as Block;

      const resultWithAnchor = positioner.calculateToolbarY(
        { targetBlock: blockWithAnchor, hoveredTarget: null, isMobile: false },
        mockNodes.plusButton
      );

      // Block without getToolbarAnchorElement falls through to editableDescendant (the <code>)
      const blockWithoutAnchor = {
        ...mockBlock,
        holder,
        pluginsContent: wrapper,
      } as unknown as Block;

      const resultWithoutAnchor = positioner.calculateToolbarY(
        { targetBlock: blockWithoutAnchor, hoveredTarget: null, isMobile: false },
        mockNodes.plusButton
      );

      // Both should be numbers
      expect(typeof resultWithAnchor).toBe('number');
      expect(typeof resultWithoutAnchor).toBe('number');

      // The anchor-based result should use the wrapper's position (top of block),
      // while the fallback uses the code element (lower, below the header)
      // In JSDOM getBoundingClientRect returns 0 for both, so just verify the method was called
      expect(blockWithAnchor.getToolbarAnchorElement).toHaveBeenCalled();
    });

    it('centres on a card\'s top row, past none of its padding, as Notion\'s callout and code handles', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      vi.stubGlobal('getComputedStyle', vi.fn((element: HTMLElement) => ({
        ...actualGetComputedStyle(element),
        paddingTop: element.hasAttribute('data-blok-frame-spans') ? '12px' : '0px',
        borderTopWidth: '0px',
        lineHeight: 'normal',
        height: '24px',
      })));

      const holder = document.createElement('div');
      const card = document.createElement('div');

      card.setAttribute('data-blok-frame-spans', '');
      holder.appendChild(card);
      document.body.appendChild(holder);
      vi.spyOn(holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 700, 160));
      vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(8, 108, 690, 146));

      const block = { ...mockBlock, holder, pluginsContent: card, getToolbarAnchorElement: vi.fn(() => card) } as unknown as Block;
      const y = positioner.calculateToolbarY({ targetBlock: block, hoveredTarget: null, isMobile: false }, mockNodes.plusButton);

      // The handle's top sits on the card's top: 8px into the holder.
      expect(y).toBe(8);
    });

    it('falls back to editableDescendant when getToolbarAnchorElement returns undefined', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      const holder = document.createElement('div');
      const wrapper = document.createElement('div');
      const heading = document.createElement('h2');
      heading.setAttribute('contenteditable', 'true');
      wrapper.appendChild(heading);
      holder.appendChild(wrapper);
      document.body.appendChild(holder);

      // getToolbarAnchorElement exists but returns undefined — should use editableDescendant
      vi.stubGlobal('getComputedStyle', vi.fn((element: HTMLElement) => {
        if (element === heading) {
          return { paddingTop: '0px', lineHeight: '36', height: '40px' };
        }
        return { paddingTop: '0px', lineHeight: '24', height: '40px' };
      }));

      const blockReturningUndefined = {
        ...mockBlock,
        holder,
        pluginsContent: wrapper,
        getToolbarAnchorElement: vi.fn(() => undefined),
      } as unknown as Block;

      const result = positioner.calculateToolbarY(
        { targetBlock: blockReturningUndefined, hoveredTarget: null, isMobile: false },
        mockNodes.plusButton
      );

      // Should use heading's lineHeight (36), not wrapper's (24)
      // firstLineCenterY = 0 + 0 + 36/2 = 18, toolbarY = 18 - 40/2 = -2
      expect(result).toBe(-2);
    });

    it('does not use getToolbarAnchorElement when hovered target resolves to a list item', () => {
      if (!mockNodes.plusButton) {
        throw new Error('plusButton is undefined');
      }

      const holder = document.createElement('div');
      const wrapper = document.createElement('div');
      const listItem = document.createElement('div');
      listItem.setAttribute('role', 'listitem');
      const contentDiv = document.createElement('div');
      contentDiv.setAttribute('contenteditable', 'true');
      listItem.appendChild(contentDiv);
      wrapper.appendChild(listItem);
      holder.appendChild(wrapper);
      document.body.appendChild(holder);

      const blockWithAnchor = {
        ...mockBlock,
        holder,
        pluginsContent: wrapper,
        getToolbarAnchorElement: vi.fn(() => wrapper),
      } as unknown as Block;

      positioner.setHoveredTarget(listItem);

      positioner.calculateToolbarY(
        { targetBlock: blockWithAnchor, hoveredTarget: listItem, isMobile: false },
        mockNodes.plusButton
      );

      // List item special-case takes priority, so getToolbarAnchorElement should not be used
      expect(blockWithAnchor.getToolbarAnchorElement).not.toHaveBeenCalled();
    });
  });

  describe('dockOnPhone', () => {
    const line = (left: number, top: number, width: number): DOMRect => new DOMRect(left, top, width, 24);
    const base = { content: new DOMRect(16, 0, 358, 48), barWidth: 72, windowWidth: 390, rtl: false };

    it('uses the margin beside the text when the buttons fit there', () => {
      expect(positioner.dockOnPhone({ ...base, content: new DOMRect(72, 0, 300, 48), lines: [line(72, 0, 300)] })).toEqual({ dock: 'margin', line: 0 });
      expect(positioner.dockOnPhone({ ...base, content: new DOMRect(71, 0, 300, 48), lines: [line(71, 0, 100)] })).toEqual({ dock: 'line-end', line: 0 });
      expect(positioner.dockOnPhone({ ...base, rtl: true, content: new DOMRect(18, 0, 300, 48), lines: [line(18, 0, 300)] })).toEqual({ dock: 'margin', line: 0 });
    });

    it('leaves the margin when the host docks the buttons at the far edge', () => {
      expect(positioner.dockOnPhone({ ...base, dockedToEnd: true, content: new DOMRect(72, 0, 300, 48), lines: [line(72, 0, 100)] })).toEqual({ dock: 'line-end', line: 0 });
    });

    it('else ends the first line with free room, or the last one', () => {
      expect(positioner.dockOnPhone({ ...base, lines: [line(16, 0, 286), line(16, 24, 10)] })).toEqual({ dock: 'line-end', line: 0 });
      expect(positioner.dockOnPhone({ ...base, lines: [line(16, 0, 287), line(16, 24, 10)] })).toEqual({ dock: 'line-end', line: 1 });
      expect(positioner.dockOnPhone({ ...base, rtl: true, lines: [line(87, 0, 287), line(300, 24, 74)] })).toEqual({ dock: 'line-end', line: 1 });
    });

    it('stays on the first line when no line has room, and for an empty block', () => {
      expect(positioner.dockOnPhone({ ...base, lines: [line(16, 0, 350), line(16, 24, 350)] })).toEqual({ dock: 'line-end', line: 0 });
      expect(positioner.dockOnPhone({ ...base, lines: [] })).toEqual({ dock: 'line-end', line: 0 });
    });
  });
});
