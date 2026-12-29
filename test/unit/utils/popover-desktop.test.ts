import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi, type MockInstance, type Mock } from 'vitest';



type SearchPayload = { query: string; items: unknown[] };

type MockFlipperShape = {
  activate: Mock<(items?: HTMLElement[]) => void>;
  deactivate: Mock<() => void>;
  focusFirst: Mock<() => void>;
  focusItem: Mock<(position: number, options?: { skipNextTab?: boolean }) => void>;
  onFlip: Mock<(callback: () => void) => void>;
  removeOnFlip: Mock<(callback: () => void) => void>;
  getHandleContentEditableTargets: Mock<() => boolean>;
  setActiveDescendantHost: Mock<(host: HTMLElement | null) => void>;
  triggerFlip: () => void;
  lastActivatedWith: HTMLElement[] | undefined;
  readonly isActivated: boolean;
  hasFocus: () => boolean;
};

type MockSearchInputShape = {
  on: Mock<(event: string, handler: (payload: SearchPayload) => void) => void>;
  getElement: Mock<() => HTMLElement>;
  getInput: Mock<() => HTMLInputElement>;
  setValue: Mock<(value: string) => void>;
  focus: Mock<() => void>;
  clear: Mock<() => void>;
  destroy: Mock<() => void>;
  emitSearch: (payload: SearchPayload) => void;
  element: HTMLElement;
  input: HTMLInputElement;
  items: unknown[];
  placeholder: string | undefined;
  label: string | undefined;
  controlsId: string | undefined;
};

const flipperRegistry = vi.hoisted(() => ({
  instances: [] as unknown[],
  reset(): void {
    this.instances.length = 0;
  },
}));

vi.mock('../../../src/components/flipper', () => {
  class MockFlipper {
    public readonly onFlip = vi.fn((callback: () => void) => {
      this.flipCallbacks.add(callback);
    });

    public readonly removeOnFlip = vi.fn((callback: () => void) => {
      this.flipCallbacks.delete(callback);
    });

    public readonly activate = vi.fn((items?: HTMLElement[]) => {
      this.activated = true;
      this.lastActivatedWith = items;
    });

    public readonly deactivate = vi.fn(() => {
      this.activated = false;
    });

    public readonly focusFirst = vi.fn(() => {});

    public readonly focusItem = vi.fn((_position: number, _options?: { skipNextTab?: boolean }) => {});

    public readonly hasFocus = vi.fn(() => this.activated);

    public readonly getHandleContentEditableTargets = vi.fn(() => false);

    public readonly setActiveDescendantHost = vi.fn((_host: HTMLElement | null) => {});

    public lastActivatedWith: HTMLElement[] | undefined;

    private activated = false;

    private readonly flipCallbacks = new Set<() => void>();

    constructor(_options: unknown) {
      flipperRegistry.instances.push(this);
    }

    public get isActivated(): boolean {
      return this.activated;
    }

    public triggerFlip(): void {
      this.flipCallbacks.forEach(callback => callback());
    }
  }

  return {
    ['__esModule']: true,
    Flipper: MockFlipper,
  };
});

const loadSheet = vi.hoisted(() => vi.fn((): Promise<void> => Promise.resolve()));

vi.mock('../../../src/components/utils/lazy-styles', () => ({
  isSheetLoaded: () => true,
  loadSheet,
}));

const searchInputRegistry = vi.hoisted(() => ({
  instances: [] as unknown[],
  reset(): void {
    this.instances.length = 0;
  },
}));

vi.mock('../../../src/components/utils/popover/components/search-input', async (importOriginal) => {
  // Import the real matchesSearchQuery and scoreSearchMatch so filterItems() works in tests
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- importOriginal returns unknown, assertion needed for property access
  const actual = await importOriginal() as {
    matchesSearchQuery: (item: unknown, query: string) => boolean;
    scoreSearchMatch: (item: unknown, query: string) => number;
    scoreTitleMatch: (item: unknown, query: string) => number;
  };

  const SearchInputEvent = {
    Search: 'search' as const,
  };

  class MockSearchInput {
    public readonly on = vi.fn((event: string, handler: (payload: SearchPayload) => void) => {
      const handlers = this.handlers.get(event) ?? [];

      handlers.push(handler);
      this.handlers.set(event, handlers);
    });

    public readonly getElement = vi.fn(() => this.element);

    public readonly getInput = vi.fn(() => this.input);

    public readonly setValue = vi.fn((value: string) => {
      this.input.value = value;
    });

    public readonly focus = vi.fn(() => {});

    public readonly clear = vi.fn(() => {});

    public readonly destroy = vi.fn(() => {});

    public readonly element: HTMLElement;

    public readonly input: HTMLInputElement;

    public readonly items: unknown[];

    public readonly placeholder: string | undefined;

    public readonly label: string | undefined;

    public readonly controlsId: string | undefined;

    private readonly handlers = new Map<string, Array<(payload: SearchPayload) => void>>();

    constructor({ items, placeholder, label, controlsId }: { items: unknown[]; placeholder?: string; label?: string; controlsId?: string }) {
      this.items = items;
      this.placeholder = placeholder;
      this.label = label;
      this.controlsId = controlsId;
      this.element = document.createElement('div');
      this.element.setAttribute('data-blok-testid', 'mock-search-input');
      this.input = document.createElement('input');

      searchInputRegistry.instances.push(this);
    }

    public emitSearch(payload: SearchPayload): void {
      this.handlers.get(SearchInputEvent.Search)?.forEach(handler => handler(payload));
    }
  }

  return {
    ['__esModule']: true,
    SearchInput: MockSearchInput,
    SearchInputEvent,
    matchesSearchQuery: actual.matchesSearchQuery,
    scoreSearchMatch: actual.scoreSearchMatch,
    scoreTitleMatch: actual.scoreTitleMatch,
  };
});

const getMockFlipper = (index = 0): MockFlipperShape => {
  return flipperRegistry.instances[index] as MockFlipperShape;
};

const getMockSearchInput = (index = 0): MockSearchInputShape => {
  return searchInputRegistry.instances[index] as MockSearchInputShape;
};

import { PopoverDesktop } from '../../../src/components/utils/popover/popover-desktop';
import { PopoverItemType } from '@/types/utils/popover/popover-item-type';
import type { PopoverParams, PopoverParamsBase } from '@/types/utils/popover/popover';
import { PopoverEvent } from '@/types/utils/popover/popover-event';
import { CSSVariables } from '../../../src/components/utils/popover/popover.const';
import { DATA_ATTR } from '../../../src/components/constants/data-attributes';
import { PopoverItemDefault, PopoverItemSeparator } from '../../../src/components/utils/popover/components/popover-item';
import { Flipper } from '../../../src/components/flipper';

type PopoverDesktopInternal = PopoverDesktop & {
  flippableElements: HTMLElement[];
  size: { height: number; width: number };
  setTriggerItemPosition: (nestedPopoverEl: HTMLElement, item: PopoverItemDefault) => void;
  showNestedPopoverForItem: (item: PopoverItemDefault) => PopoverDesktop;
  destroyNestedPopoverIfExists: (restoreFocus?: boolean) => void;
  handleHover: (event: Event) => void;
  handleMouseLeave: (event: Event) => void;
  showNestedItems: (item: PopoverItemDefault) => void;
  readonly itemsDefault: PopoverItemDefault[];
  readonly items: Array<PopoverItemDefault | PopoverItemSeparator>;
  nodes: {
    popover: HTMLElement;
    popoverContainer: HTMLElement;
    items: HTMLElement;
    nothingFoundMessage: HTMLElement;
    scrollbarThumb: HTMLElement;
  };
  nestedPopover: PopoverDesktop | null | undefined;
  nestedPopoverTriggerItem: PopoverItemDefault | null;
  scrollThumb: { update: () => void };
};

/**
 * Drives the layout metrics of a scroll container in jsdom (which reports 0
 * for every geometry read) so the scrollbar math can be exercised.
 * @param el - the scroll container element
 * @param metrics - the fake scroll metrics to report
 */
const stubScrollMetrics = (
  el: HTMLElement,
  metrics: { clientHeight: number; scrollHeight: number; scrollTop: number; offsetTop?: number }
): void => {
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => metrics.clientHeight });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => metrics.scrollHeight });
  Object.defineProperty(el, 'offsetTop', { configurable: true, get: () => metrics.offsetTop ?? 0 });
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => metrics.scrollTop });
};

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

const createDefaultItems = (): PopoverParams['items'] => [
  {
    title: 'First',
    name: 'first',
    onActivate: vi.fn(),
  },
  {
    title: 'Second',
    name: 'second',
    onActivate: vi.fn(),
  },
];

const createPopover = (params: Partial<PopoverParamsBase> & { positionContext?: HTMLElement } = {}): PopoverDesktop => {
  const scopeElement = params.scopeElement ?? document.createElement('div');

  document.body.appendChild(scopeElement);

  // In jsdom, elements have zero-size getBoundingClientRect.
  // Mock it to span the full viewport so scope bounds don't artificially constrain positioning.
  if (!params.scopeElement) {
    vi.spyOn(scopeElement, 'getBoundingClientRect').mockReturnValue(
      createRect({ top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight, width: window.innerWidth, height: window.innerHeight })
    );
  }

  const popoverParams: PopoverParams = {
    items: params.items ?? createDefaultItems(),
    scopeElement,
    ...params,
  };

  return new PopoverDesktop(popoverParams);
};

let rafSpy: MockInstance<(callback: FrameRequestCallback) => number> | undefined;

beforeEach(() => {
  document.body.innerHTML = '';

  flipperRegistry.reset();
  searchInputRegistry.reset();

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
  rafSpy?.mockRestore();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('PopoverDesktop', () => {
  describe('constructor', () => {
    it('adds nested class when instantiated with nesting level greater than zero', () => {
      const popover = createPopover({ nestingLevel: 1 });

      expect(popover.nestingLevel).toBe(1);
      expect(popover.getElement()).toHaveAttribute(DATA_ATTR.nested);
    });

    it('reuses provided flipper instance and attaches flip handler', () => {
      const reusableFlipper = new Flipper({});
      const popover = createPopover({ flipper: reusableFlipper });

      // Verify the popover uses the provided flipper instance
      expect((popover as unknown as PopoverDesktopInternal).flipper).toBe(reusableFlipper);

      // Verify flipper state reflects the attachment (deactivated initially, not activated)
      expect(reusableFlipper.isActivated).toBe(false);
    });
  });

  describe('accessors', () => {
    it('reflects flipper focus state when available', () => {
      const popover = createPopover();
      const flipper = getMockFlipper();

      expect(popover.hasFocus()).toBe(false);

      flipper.activate();

      expect(popover.hasFocus()).toBe(true);

      const nonFlippablePopover = createPopover({ flippable: false });

      expect(nonFlippablePopover.hasFocus()).toBe(false);
    });

    it('exposes scroll position of the items container', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;

      instance.nodes.items.scrollTop = 24;

      expect(popover.scrollTop).toBe(24);

      instance.nodes.items = null as unknown as HTMLElement;

      expect(popover.scrollTop).toBe(0);
    });

    it('returns zero offset when popover container is missing', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;
      const container = document.createElement('div');

      Object.defineProperty(container, 'offsetTop', {
        configurable: true,
        get: () => 120,
      });

      instance.nodes.popoverContainer = container;

      expect(popover.offsetTop).toBe(120);

      instance.nodes.popoverContainer = null as unknown as HTMLElement;

      expect(popover.offsetTop).toBe(0);
    });
  });

  describe('destroy', () => {
    it('hides popover and cleans up DOM when destroyed', () => {
      const popover = createPopover();

      // Show the popover first to verify hiding actually happens
      popover.show();

      expect(popover.getElement()).toHaveAttribute('data-blok-popover-opened');

      // Destroy should hide the popover and clean up
      popover.destroy();

      // Verify the popover is no longer visible
      expect(popover.getElement()).not.toHaveAttribute('data-blok-popover-opened');

      // Verify flipper is deactivated as part of cleanup
      const flipper = getMockFlipper();
      expect(flipper.deactivate).toHaveBeenCalled();
    });
  });

  describe('custom scrollbar', () => {
    it('creates a scrollbar thumb inside the popover container', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;

      expect(instance.nodes.scrollbarThumb).toBeInstanceOf(HTMLElement);
      expect(instance.nodes.scrollbarThumb.parentElement).toBe(instance.nodes.popoverContainer);
      expect(instance.nodes.scrollbarThumb).toHaveAttribute('data-blok-popover-scrollbar');
    });

    it('hides the thumb when the content does not overflow', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;

      stubScrollMetrics(instance.nodes.items, { clientHeight: 200, scrollHeight: 120, scrollTop: 0 });
      instance.scrollThumb.update();

      expect(instance.nodes.scrollbarThumb.hidden).toBe(true);
    });

    it('sizes the thumb proportionally to the visible fraction when content overflows', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;

      // Half the content is visible → thumb is half the viewport height.
      stubScrollMetrics(instance.nodes.items, { clientHeight: 200, scrollHeight: 400, scrollTop: 0 });
      instance.scrollThumb.update();

      expect(instance.nodes.scrollbarThumb.hidden).toBe(false);
      expect(instance.nodes.scrollbarThumb.style.height).toBe('100px');
    });

    it('positions the thumb at the bottom of its travel when scrolled to the end', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;

      // viewport 200, content 400 → thumb 100 tall, travel = 200 - 100 = 100.
      // items sits 40px below the container top; scrolled fully → translateY 140px.
      stubScrollMetrics(instance.nodes.items, { clientHeight: 200, scrollHeight: 400, scrollTop: 200, offsetTop: 40 });
      instance.scrollThumb.update();

      expect(instance.nodes.scrollbarThumb.style.transform).toBe('translateY(140px)');
    });

    describe('in a card with rounded corners', () => {
      /** A 12px-radius card, `height` tall inside its border. */
      const roundCard = (instance: PopoverDesktopInternal, height: number): void => {
        // The thumb reads computed corners, which are empty on a detached element.
        document.body.appendChild(instance.nodes.popover);
        onTestFinished(() => instance.nodes.popover.remove());
        instance.nodes.popoverContainer.style.setProperty('border-top-right-radius', '12px');
        instance.nodes.popoverContainer.style.setProperty('border-bottom-right-radius', '12px');
        Object.defineProperty(instance.nodes.popoverContainer, 'clientHeight', { configurable: true, get: () => height });
      };

      it('starts the thumb below the top corner when the list reaches the card top', () => {
        const popover = createPopover();
        const instance = popover as unknown as PopoverDesktopInternal;

        roundCard(instance, 200);
        // The list fills the card: the track is 200 - 12 - 12 = 176, half of it is the thumb.
        stubScrollMetrics(instance.nodes.items, { clientHeight: 200, scrollHeight: 400, scrollTop: 0 });
        instance.scrollThumb.update();

        expect(instance.nodes.scrollbarThumb.style.transform).toBe('translateY(12px)');
        expect(instance.nodes.scrollbarThumb.style.height).toBe('88px');
      });

      it('stops the thumb above the bottom corner when scrolled to the end', () => {
        const popover = createPopover();
        const instance = popover as unknown as PopoverDesktopInternal;

        roundCard(instance, 200);
        stubScrollMetrics(instance.nodes.items, { clientHeight: 200, scrollHeight: 400, scrollTop: 200 });
        instance.scrollThumb.update();

        // Thumb bottom = 100 + 88 = 188 = 200 - 12.
        expect(instance.nodes.scrollbarThumb.style.height).toBe('88px');
        expect(instance.nodes.scrollbarThumb.style.transform).toBe('translateY(100px)');
      });

      it('keeps the whole track when the list sits clear of both corners', () => {
        const popover = createPopover();
        const instance = popover as unknown as PopoverDesktopInternal;

        roundCard(instance, 260);
        // 40px of field above the list, 20px of footer under it.
        stubScrollMetrics(instance.nodes.items, { clientHeight: 200, scrollHeight: 400, scrollTop: 200, offsetTop: 40 });
        instance.scrollThumb.update();

        expect(instance.nodes.scrollbarThumb.style.height).toBe('100px');
        expect(instance.nodes.scrollbarThumb.style.transform).toBe('translateY(140px)');
      });

      it('trims only the part of a corner the list reaches into', () => {
        const popover = createPopover();
        const instance = popover as unknown as PopoverDesktopInternal;

        roundCard(instance, 208);
        // 4px of padding above and under the list: 8px of each corner is left to clear.
        stubScrollMetrics(instance.nodes.items, { clientHeight: 200, scrollHeight: 400, scrollTop: 0, offsetTop: 4 });
        instance.scrollThumb.update();

        expect(instance.nodes.scrollbarThumb.style.transform).toBe('translateY(12px)');
        expect(instance.nodes.scrollbarThumb.style.height).toBe('92px');
      });
    });

    it('tracks a scroller an item declares inside the list, so what sits above it stays put', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;
      const scroller = document.createElement('div');

      scroller.setAttribute('data-blok-popover-scroller', '');
      instance.nodes.items.append(scroller);
      Object.defineProperty(scroller, 'offsetParent', { configurable: true, get: () => instance.nodes.items });
      Object.defineProperty(instance.nodes.items, 'offsetParent', { configurable: true, get: () => instance.nodes.popoverContainer });

      // The list itself does not overflow; the scroller inside it does.
      stubScrollMetrics(instance.nodes.items, { clientHeight: 300, scrollHeight: 300, scrollTop: 0, offsetTop: 8 });
      stubScrollMetrics(scroller, { clientHeight: 200, scrollHeight: 400, scrollTop: 200, offsetTop: 40 });
      instance.scrollThumb.update();

      // Thumb 100 tall at the end of its 100px travel, under the 8px + 40px above the scroller.
      expect(instance.nodes.scrollbarThumb.hidden).toBe(false);
      expect(instance.nodes.scrollbarThumb.style.height).toBe('100px');
      expect(instance.nodes.scrollbarThumb.style.transform).toBe('translateY(148px)');
    });

    it('moves the thumb when the declared scroller scrolls', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;
      const scroller = document.createElement('div');
      const metrics = { clientHeight: 200, scrollHeight: 400, scrollTop: 0, offsetTop: 0 };

      scroller.setAttribute('data-blok-popover-scroller', '');
      instance.nodes.items.append(scroller);
      stubScrollMetrics(instance.nodes.items, { clientHeight: 300, scrollHeight: 300, scrollTop: 0 });
      stubScrollMetrics(scroller, metrics);
      instance.scrollThumb.update();

      expect(instance.nodes.scrollbarThumb.style.transform).toBe('translateY(0px)');

      metrics.scrollTop = 100;
      scroller.dispatchEvent(new Event('scroll'));

      expect(instance.nodes.scrollbarThumb.style.transform).toBe('translateY(50px)');
      expect(instance.nodes.items).toHaveAttribute('data-blok-scrolling');
    });

    it('ignores a declared scroller that is hidden and goes back to the list', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;
      const scroller = document.createElement('div');

      scroller.setAttribute('data-blok-popover-scroller', '');
      scroller.hidden = true;
      instance.nodes.items.append(scroller);
      stubScrollMetrics(instance.nodes.items, { clientHeight: 200, scrollHeight: 400, scrollTop: 0 });
      stubScrollMetrics(scroller, { clientHeight: 0, scrollHeight: 0, scrollTop: 0 });
      instance.scrollThumb.update();

      expect(instance.nodes.scrollbarThumb.hidden).toBe(false);
      expect(instance.nodes.scrollbarThumb.style.height).toBe('100px');
    });
  });

  describe('setTriggerItemPosition', () => {
    it('calculates trigger position relative to scroll offset', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;
      const nestedElement = document.createElement('div');
      const triggerItem = instance.itemsDefault[0];
      const triggerElement = triggerItem.getElement();

      expect(triggerElement).not.toBeNull();

      if (triggerElement) {
        Object.defineProperty(triggerElement, 'offsetTop', {
          configurable: true,
          get: () => 75,
        });
      }

      instance.nodes.items.scrollTop = 25;

      Object.defineProperty(instance.nodes.popoverContainer, 'offsetTop', {
        configurable: true,
        get: () => 100,
      });

      instance.setTriggerItemPosition(nestedElement, triggerItem);

      expect(nestedElement.style.getPropertyValue(CSSVariables.TriggerItemTop)).toBe('150px');
    });
  });

  describe('position helpers', () => {
    it('opens below when space is available', () => {
      const scopeElement = document.createElement('div');
      const popover = createPopover({ scopeElement });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 150, width: 100 });
      vi.spyOn(instance.nodes.popoverContainer, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 50, bottom: 200, left: 0, right: 100 })
      );
      vi.spyOn(scopeElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 0, bottom: 500, left: 0, right: 800 })
      );

      popover.show();

      expect(popover.getElement()).not.toHaveAttribute(DATA_ATTR.popoverOpenTop);
    });

    it('opens upward when there is not enough space below', () => {
      const scopeElement = document.createElement('div');
      const popover = createPopover({ scopeElement });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 300, width: 100 });
      vi.spyOn(instance.nodes.popoverContainer, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 400, bottom: 500, left: 0, right: 100 })
      );
      vi.spyOn(scopeElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 0, bottom: 600, left: 0, right: 800 })
      );

      const originalInnerHeight = window.innerHeight;

      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: 600,
        writable: true,
      });

      try {
        popover.show();
        expect(popover.getElement()).toHaveAttribute(DATA_ATTR.popoverOpenTop);
      } finally {
        Object.defineProperty(window, 'innerHeight', {
          configurable: true,
          value: originalInnerHeight,
          writable: true,
        });
      }
    });

    it('opens to the right when there is no space on the left', () => {
      const scopeElement = document.createElement('div');
      const popover = createPopover({ scopeElement });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 100, width: 200 });
      vi.spyOn(instance.nodes.popoverContainer, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 50, bottom: 150, left: 50, right: 150 })
      );
      vi.spyOn(scopeElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 0, bottom: 800, left: 0, right: 600 })
      );

      popover.show();

      expect(popover.getElement()).not.toHaveAttribute(DATA_ATTR.popoverOpenLeft);
    });

    it('opens to the left when the right side is constrained', () => {
      const scopeElement = document.createElement('div');
      const popover = createPopover({ scopeElement });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 100, width: 300 });
      vi.spyOn(instance.nodes.popoverContainer, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 50, bottom: 150, left: 400, right: 500 })
      );
      vi.spyOn(scopeElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 0, bottom: 800, left: 0, right: 600 })
      );

      const originalInnerWidth = window.innerWidth;

      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: 600,
        writable: true,
      });

      try {
        popover.show();
        expect(popover.getElement()).toHaveAttribute(DATA_ATTR.popoverOpenLeft);
      } finally {
        Object.defineProperty(window, 'innerWidth', {
          configurable: true,
          value: originalInnerWidth,
          writable: true,
        });
      }
    });
  });


  describe('flippableElements', () => {
    it('includes enabled default items and inner controls of HTML items', () => {
      const htmlElement = document.createElement('div');
      const htmlButton = document.createElement('button');
      const htmlInput = document.createElement('input');

      htmlElement.append(htmlButton, htmlInput);

      const popover = createPopover({
        items: [
          {
            title: 'Enabled',
            name: 'enabled',
            onActivate: vi.fn(),
          },
          {
            title: 'Disabled',
            name: 'disabled',
            onActivate: vi.fn(),
            isDisabled: true,
          },
          {
            type: PopoverItemType.Separator,
          },
          {
            type: PopoverItemType.Html,
            name: 'custom-html',
            element: htmlElement,
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const defaultElement = instance.itemsDefault[0].getElement();

      expect(defaultElement).not.toBeNull();

      const elements = instance.flippableElements;

      // HTML items expose their inner interactive controls (not the
      // role="presentation" wrapper) for keyboard navigation, so the flipper
      // lands on real focusable/Enter-activatable elements.
      if (defaultElement) {
        expect(elements).toEqual([defaultElement, htmlButton, htmlInput]);
      }
    });

    it('contributes no focus stop for HTML items without inner controls', () => {
      const htmlElement = document.createElement('div');

      htmlElement.textContent = 'static content';

      const popover = createPopover({
        items: [
          {
            type: PopoverItemType.Html,
            name: 'static-html',
            element: htmlElement,
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const htmlItemWrapper = instance.items.find(
        item => item.name === 'static-html'
      )?.getElement();

      // The wrapper is role="presentation": a decorative Html item (a slash-menu
      // section header, a metadata footer) is not a menu option and must never
      // become a keyboard stop.
      expect(htmlItemWrapper).not.toBeNull();
      expect(instance.flippableElements).toEqual([]);
    });

    it('skips decorative section headers so keyboard focus starts on the first real option', async () => {
      const sectionHeader = document.createElement('div');

      sectionHeader.setAttribute('role', 'separator');
      sectionHeader.textContent = 'Basic blocks';

      const popover = createPopover({
        items: [
          {
            type: PopoverItemType.Html,
            name: 'toolbox-section-basic',
            element: sectionHeader,
          },
          {
            title: 'Alpha',
            name: 'alpha',
            onActivate: vi.fn(),
          },
          {
            title: 'Beta',
            name: 'beta',
            onActivate: vi.fn(),
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const alphaElement = instance.itemsDefault[0].getElement();
      const betaElement = instance.itemsDefault[1].getElement();

      expect(alphaElement).not.toBeNull();
      expect(betaElement).not.toBeNull();

      if (alphaElement === null || betaElement === null) {
        return;
      }

      expect(instance.flippableElements).toEqual([alphaElement, betaElement]);

      popover.show();

      // focusInitialElement() runs in a microtask scheduled by show()
      await Promise.resolve();

      const flipper = getMockFlipper();

      // Index 0 — the position focusInitialElement() and the empty-query search
      // branch focus — must resolve to the first real option, not the header.
      expect(flipper.lastActivatedWith?.[0]).toBe(alphaElement);
      expect(flipper.focusItem).toHaveBeenCalledWith(0, { skipNextTab: true });
    });
  });

  describe('show', () => {
    it('applies position classes, sets height variable and activates flipper', () => {
      const scopeElement = document.createElement('div');
      const popover = createPopover({ scopeElement });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({
        height: 120,
        width: 200,
      });

      // Position the anchor near the bottom-right so resolvePosition returns openTop + openLeft
      vi.spyOn(instance.nodes.popoverContainer, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 500, bottom: 550, left: 500, right: 550 })
      );
      vi.spyOn(scopeElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 0, bottom: 600, left: 0, right: 600 })
      );

      const originalInnerHeight = window.innerHeight;
      const originalInnerWidth = window.innerWidth;

      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600, writable: true });
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 600, writable: true });

      try {
        popover.show();

        const flipper = getMockFlipper();
        const popoverElement = popover.getElement();

        expect(popoverElement).toHaveAttribute('data-blok-popover-opened');
        expect(popoverElement).toHaveAttribute(DATA_ATTR.popoverOpenTop);
        expect(popoverElement).toHaveAttribute(DATA_ATTR.popoverOpenLeft);
        expect(popoverElement.style.getPropertyValue(CSSVariables.PopoverHeight)).toBe('120px');
        expect(flipper.activate).toHaveBeenCalledWith(instance.flippableElements);
      } finally {
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight, writable: true });
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth, writable: true });
      }
    });

    it('defers focusInitialElement to microtask after show()', async () => {
      const popover = createPopover();
      const instance = popover as unknown as { focusInitialElement(): void };
      const focusSpy = vi.spyOn(instance, 'focusInitialElement');

      popover.show();

      expect(focusSpy).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(focusSpy).toHaveBeenCalledOnce();
    });

    // Regression: BlockSettings used to emit `opened` before calling `show()`.
    // A listener toggled a CSS rule that set the trigger (settings toggler) to
    // `display:none`, so by the time calculatePosition() read its rect it
    // returned (0,0,0,0) and the popover appeared at the viewport's top-left
    // corner. The defensive fix captures the trigger rect on construction and
    // falls back to that cached rect whenever the live rect has collapsed to
    // zero size — so hiding the trigger between construction and show() can
    // never again push the popover to (0,0).
    it('falls back to the trigger rect captured at construction when the live trigger rect collapses to zero before show()', () => {
      const scopeElement = document.createElement('div');
      const trigger = document.createElement('button');

      document.body.appendChild(trigger);

      const liveRectSpy = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 200, bottom: 230, left: 400, right: 420, width: 20, height: 30 })
      );

      const popover = createPopover({ trigger, scopeElement });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 120, width: 200 });
      vi.spyOn(scopeElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 0, bottom: 800, left: 0, right: 800, width: 800, height: 800 })
      );

      // Simulate the BlockSettingsOpened handler hiding the trigger via a
      // Tailwind group-data-... rule: the element still exists in the DOM,
      // but getBoundingClientRect() now returns all zeros.
      liveRectSpy.mockReturnValue(
        createRect({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 })
      );

      const originalInnerHeight = window.innerHeight;
      const originalInnerWidth = window.innerWidth;

      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800, writable: true });
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800, writable: true });

      try {
        popover.show();

        const popoverElement = popover.getElement();

        expect(popoverElement.style.top).not.toBe('0px');
        expect(popoverElement.style.left).not.toBe('0px');
      } finally {
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight, writable: true });
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth, writable: true });
      }
    });

    // Regression: opening block settings hides the plus button, which shrinks
    // the toolbar actions container. The trigger snapshot's movement reference
    // used to be the auto-picked nearest measurable ancestor (that same actions
    // container), so its open-state layout shift was read as "the anchor moved
    // right" and the first reposition() pushed the menu into the content
    // column, clipping the first characters of every line. A caller-supplied
    // positionContext (the block holder — stable across the menu's own
    // open-state side effects) must win over the auto-picked ancestor.
    it('uses the caller-supplied positionContext as the trigger-snapshot movement reference so open-state layout shifts of the trigger ancestors cannot move the menu', () => {
      const originalInnerWidth = window.innerWidth;
      const originalInnerHeight = window.innerHeight;

      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280, writable: true });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800, writable: true });

      try {
        const actions = document.createElement('div');
        const trigger = document.createElement('button');
        const holder = document.createElement('div');

        actions.appendChild(trigger);
        document.body.appendChild(actions);
        document.body.appendChild(holder);

        const triggerRectSpy = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
          createRect({ top: 220, bottom: 244, left: 348, right: 366, width: 18, height: 24 })
        );
        const actionsRectSpy = vi.spyOn(actions, 'getBoundingClientRect').mockReturnValue(
          createRect({ top: 220, bottom: 244, left: 324, right: 366, width: 42, height: 24 })
        );

        vi.spyOn(holder, 'getBoundingClientRect').mockReturnValue(
          createRect({ top: 213, bottom: 513, left: 371, right: 1021, width: 650, height: 300 })
        );

        const popover = createPopover({
          trigger,
          positionContext: holder,
          placeLeftOfAnchor: true,
          viewportMargin: 50,
        });
        const instance = popover as unknown as PopoverDesktopInternal;

        vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 368, width: 298 });

        popover.show();

        const popoverElement = popover.getElement();

        // left = trigger.left (348) - offset (8) - width (298) = 42
        expect(popoverElement.style.left).toBe('42px');
        // vertically centered on the trigger (center 232 - 184 = 48),
        // clamped to the 50px viewport-margin floor
        expect(popoverElement.style.top).toBe('50px');

        // Open-state side effects: the trigger is hidden and the actions
        // container shrinks (plus button removed), shifting its left edge.
        triggerRectSpy.mockReturnValue(createRect({}));
        actionsRectSpy.mockReturnValue(
          createRect({ top: 220, bottom: 244, left: 366, right: 366, width: 0, height: 24 })
        );

        window.dispatchEvent(new Event('resize'));

        // The stable holder did not move, so neither may the menu.
        expect(popoverElement.style.left).toBe('42px');
        expect(popoverElement.style.top).toBe('50px');
      } finally {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth, writable: true });
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight, writable: true });
      }
    });

    it('keeps a body-scoped menu attached to its hidden trigger after deep document scrolling', () => {
      const originalInnerWidth = window.innerWidth;
      const originalInnerHeight = window.innerHeight;
      const originalScrollX = window.scrollX;
      const originalScrollY = window.scrollY;

      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024, writable: true });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720, writable: true });
      Object.defineProperty(window, 'scrollX', { configurable: true, value: 0, writable: true });
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 1800, writable: true });

      try {
        const trigger = document.createElement('button');
        const liveRectSpy = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
          createRect({ top: 468, bottom: 492, left: 24, right: 42, width: 18, height: 24 })
        );

        document.body.appendChild(trigger);
        vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue(
          createRect({ top: -1800, bottom: -1080, left: 0, right: 1024, width: 1024, height: 720 })
        );

        const popover = new PopoverDesktop({
          trigger,
          items: createDefaultItems(),
          placeLeftOfAnchor: true,
          viewportMargin: 50,
        });
        const instance = popover as unknown as PopoverDesktopInternal;

        vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 368, width: 298 });

        // BlockSettings hides its dots trigger as soon as the menu opens. The
        // construction-time rect remains the anchor while the root boundary
        // must still describe the current viewport, not body's 100vh CSS box.
        liveRectSpy.mockReturnValue(createRect({}));
        popover.show();

        // The trigger sits at left=24, so the 298-wide menu cannot fit on its
        // left and placement falls back to the standard below/above mode.
        // Below has 720 - 492 - 8 = 220px < 368, above has 460px → opens
        // above: top = 468 - 8 - 368 = 92.
        expect(parseFloat(popover.getElement().style.top) - window.scrollY).toBe(92);
      } finally {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth, writable: true });
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight, writable: true });
        Object.defineProperty(window, 'scrollX', { configurable: true, value: originalScrollX, writable: true });
        Object.defineProperty(window, 'scrollY', { configurable: true, value: originalScrollY, writable: true });
      }
    });
  });

  describe('hide', () => {
    it('destroys nested popover, deactivates flipper and resets hover state', () => {
      const popover = createPopover({
        items: [
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [
                {
                  title: 'Child',
                  name: 'child',
                  onActivate: vi.fn(),
                },
              ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.items.find(
        (item: PopoverItemDefault | PopoverItemSeparator): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );

      expect(parentItem).toBeDefined();

      if (parentItem) {
        instance.showNestedPopoverForItem(parentItem);
      }

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
      expect(instance.nestedPopover?.getElement().hasAttribute(DATA_ATTR.nested)).toBe(true);

      popover.hide();

      const flipper = getMockFlipper();

      expect(popover.getElement()).not.toHaveAttribute('data-blok-popover-opened');
      expect(flipper.deactivate).toHaveBeenCalled();
      expect(instance.nestedPopover).toBeNull();
      expect(instance.nestedPopoverTriggerItem).toBeNull();
      expect(flipper.focusFirst).toHaveBeenCalled();
    });
  });

  describe('handleHover', () => {
    it('opens nested popover for hovered item with children and avoids reopening for the same item', () => {
      vi.useFakeTimers();
      const popover = createPopover({
        items: [
          ...createDefaultItems(),
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [
                {
                  title: 'Child',
                  name: 'child',
                  onActivate: vi.fn(),
                },
              ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.items.find(
        (item: PopoverItemDefault | PopoverItemSeparator): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      expect(parentItem).toBeDefined();
      expect(parentElement).not.toBeNull();

      const destroyNestedSpy = vi.spyOn(instance, 'destroyNestedPopoverIfExists');
      const showNestedSpy = vi.spyOn(instance, 'showNestedPopoverForItem');

      const hoverEvent = {
        composedPath: () => parentElement ? [parentElement] : [],
      } as unknown as Event;

      instance.handleHover(hoverEvent);

      // Pointer hover defers the open by the intent delay (Radix SubTrigger).
      expect(instance.nestedPopover).toBeFalsy();

      vi.advanceTimersByTime(100);

      expect(destroyNestedSpy).toHaveBeenCalledTimes(1);
      expect(showNestedSpy).toHaveBeenCalledWith(parentItem);
      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      instance.handleHover(hoverEvent);
      vi.advanceTimersByTime(100);

      expect(destroyNestedSpy).toHaveBeenCalledTimes(1);
      expect(showNestedSpy).toHaveBeenCalledTimes(1);
    });

    it('closes the nested popover once the grace delay elapses on a plain sibling item', () => {
      vi.useFakeTimers();
      const popover = createPopover({
        items: [
          ...createDefaultItems(),
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const plainItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && !item.hasChildren
      );
      const parentElement = parentItem?.getElement();
      const plainElement = plainItem?.getElement();

      expect(parentElement).not.toBeNull();
      expect(plainElement).not.toBeNull();

      const hoverOnParent = {
        composedPath: () => (parentElement ? [parentElement] : []),
      } as unknown as Event;

      instance.handleHover(hoverOnParent);
      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      // The submenu belongs to its trigger — a pointer that settles on a plain
      // sibling closes it, but only after the grace delay.
      const hoverOnPlain = {
        composedPath: () => (plainElement ? [plainElement] : []),
      } as unknown as Event;

      instance.handleHover(hoverOnPlain);
      vi.advanceTimersByTime(300);

      expect(instance.nestedPopover).toBeFalsy();
    });

    it('opens the nested popover to the right even when the parent popover opened to the left', () => {
      vi.useFakeTimers();
      const popover = createPopover({
        items: [
          ...createDefaultItems(),
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      // A left-opened parent (right-aligned trigger) used to pull its submenu
      // to the left; submenus must ALWAYS open on the right.
      instance.nodes.popover.setAttribute('data-blok-popover-open-left', 'true');

      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      const hoverOnParent = {
        composedPath: () => (parentElement ? [parentElement] : []),
      } as unknown as Event;

      instance.handleHover(hoverOnParent);
      vi.advanceTimersByTime(100);

      const nested = instance.nestedPopover;

      expect(nested).toBeInstanceOf(PopoverDesktop);
      expect(nested?.getElement().getAttribute('data-side')).toBe('right');
    });

    it('opens the nested popover below the parent when the trigger item asks for below placement', () => {
      const popover = createPopover({
        items: [
          {
            title: 'Parent',
            name: 'parent',
            children: {
              placement: 'below',
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance.nodes.popoverContainer, 'getBoundingClientRect').mockReturnValue(
        createRect({ left: 300, top: 200, right: 640, bottom: 290, width: 340, height: 90 })
      );
      vi.spyOn(instance.nodes.popover, 'getBoundingClientRect').mockReturnValue(
        createRect({ left: 280, top: 180, right: 660, bottom: 300, width: 380, height: 120 })
      );

      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      expect(parentElement).toBeInstanceOf(HTMLElement);

      if (parentElement instanceof HTMLElement) {
        vi.spyOn(parentElement, 'getBoundingClientRect').mockReturnValue(
          createRect({ left: 300, top: 210, right: 340, bottom: 250, width: 40, height: 40 })
        );
      }

      if (parentItem) {
        instance.showNestedPopoverForItem(parentItem);
      }

      const nested = instance.nestedPopover;

      expect(nested).toBeInstanceOf(PopoverDesktop);
      expect(nested?.getElement().getAttribute('data-side')).toBe('bottom');
      expect(nested?.getElement().getAttribute('data-align')).toBe('start');

      // jsdom measures the nested popover as 0×0, so the placement resolves to
      // the trigger's left edge (300) and gap below its bottom (290 + 4), both
      // converted into the parent-root coordinate space (280, 180).
      const nestedContainer = (nested as unknown as PopoverDesktopInternal).nodes.popoverContainer;

      expect(nestedContainer.style.left).toBe('20px');
      expect(nestedContainer.style.top).toBe('114px');
    });

    it('lines a below-placement nested popover up with its trigger item, not the parent edge', () => {
      const popover = createPopover({
        items: [
          {
            title: 'Parent',
            name: 'parent',
            children: {
              placement: 'below',
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance.nodes.popoverContainer, 'getBoundingClientRect').mockReturnValue(
        createRect({ left: 300, top: 200, right: 640, bottom: 290, width: 340, height: 90 })
      );
      vi.spyOn(instance.nodes.popover, 'getBoundingClientRect').mockReturnValue(
        createRect({ left: 280, top: 180, right: 660, bottom: 300, width: 380, height: 120 })
      );

      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      expect(parentElement).toBeInstanceOf(HTMLElement);

      if (parentItem === undefined || !(parentElement instanceof HTMLElement)) {
        return;
      }

      vi.spyOn(parentElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ left: 520, top: 210, right: 560, bottom: 250, width: 40, height: 40 })
      );

      instance.showNestedPopoverForItem(parentItem);

      const nestedContainer = (instance.nestedPopover as unknown as PopoverDesktopInternal).nodes.popoverContainer;

      // Trigger left 520 in the parent-root space (280); top stays under the card.
      expect(nestedContainer.style.left).toBe('240px');
      expect(nestedContainer.style.top).toBe('114px');
    });

    it('drops an over-placement nested popover from its trigger item, over the rest of the parent', () => {
      const popover = createPopover({
        items: [
          {
            title: 'Parent',
            name: 'parent',
            children: {
              placement: 'over',
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance.nodes.popoverContainer, 'getBoundingClientRect').mockReturnValue(
        createRect({ left: 300, top: 200, right: 640, bottom: 290, width: 340, height: 90 })
      );
      vi.spyOn(instance.nodes.popover, 'getBoundingClientRect').mockReturnValue(
        createRect({ left: 280, top: 180, right: 660, bottom: 300, width: 380, height: 120 })
      );

      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      expect(parentElement).toBeInstanceOf(HTMLElement);

      if (parentItem === undefined || !(parentElement instanceof HTMLElement)) {
        return;
      }

      vi.spyOn(parentElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ left: 520, top: 210, right: 560, bottom: 250, width: 40, height: 40 })
      );

      instance.showNestedPopoverForItem(parentItem);

      const nestedContainer = (instance.nestedPopover as unknown as PopoverDesktopInternal).nodes.popoverContainer;

      // 4px under the trigger's bottom (250), not the parent's (290); root top is 180.
      expect(nestedContainer.style.top).toBe('74px');
      expect(nestedContainer.style.left).toBe('240px');
      expect(instance.nestedPopover?.getElement().getAttribute('data-side')).toBe('bottom');
    });

    it('closes the nested popover once the grace delay elapses on container chrome that is no item', () => {
      vi.useFakeTimers();
      const popover = createPopover({
        items: [
          ...createDefaultItems(),
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      const hoverOnParent = {
        composedPath: () => (parentElement ? [parentElement] : []),
      } as unknown as Event;

      instance.handleHover(hoverOnParent);
      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      // Pointer settles on the container's own chrome (padding, separator…) —
      // over neither the trigger item nor the submenu, so the submenu closes
      // once the grace delay runs out.
      const hoverOnChrome = {
        target: instance.nodes.popoverContainer,
        composedPath: () => [instance.nodes.popoverContainer],
      } as unknown as Event;

      instance.handleHover(hoverOnChrome);
      vi.advanceTimersByTime(300);

      expect(instance.nestedPopover).toBeFalsy();
    });

    it('hovering container chrome abandons a pending submenu open intent', () => {
      vi.useFakeTimers();
      const popover = createPopover({
        items: [
          ...createDefaultItems(),
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      const hoverOnParent = {
        composedPath: () => (parentElement ? [parentElement] : []),
      } as unknown as Event;
      const hoverOnChrome = {
        target: instance.nodes.popoverContainer,
        composedPath: () => [instance.nodes.popoverContainer],
      } as unknown as Event;

      // Hover the trigger, then leave for chrome before the intent delay
      // elapses — the submenu must not appear under a pointer that is no
      // longer on the trigger.
      instance.handleHover(hoverOnParent);
      instance.handleHover(hoverOnChrome);
      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeFalsy();
    });

    it('re-hovering the trigger after a plain-sibling detour reopens the submenu', () => {
      vi.useFakeTimers();
      const popover = createPopover({
        items: [
          ...createDefaultItems(),
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const plainItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && !item.hasChildren
      );
      const parentElement = parentItem?.getElement();
      const plainElement = plainItem?.getElement();

      const hoverOnParent = {
        composedPath: () => (parentElement ? [parentElement] : []),
      } as unknown as Event;
      const hoverOnPlain = {
        composedPath: () => (plainElement ? [plainElement] : []),
      } as unknown as Event;

      instance.handleHover(hoverOnParent);
      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      // A detour that settles over a plain sibling closes the submenu …
      instance.handleHover(hoverOnPlain);
      vi.advanceTimersByTime(300);

      expect(instance.nestedPopover).toBeFalsy();

      // … and returning to the trigger reopens it after the open intent delay.
      instance.handleHover(hoverOnParent);
      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
    });

    it('a late synthesized hover at the resting pointer position does not cancel a pending nested-open intent', () => {
      vi.useFakeTimers();
      // The pointer last moved to (50, 60) — e.g. the click that opened the popover.
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 50, clientY: 60 }));

      const popover = createPopover({
        items: [
          ...createDefaultItems(),
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const plainItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && !item.hasChildren
      );
      const parentElement = parentItem?.getElement();
      const plainElement = plainItem?.getElement();

      expect(parentElement).not.toBeNull();
      expect(plainElement).not.toBeNull();

      // A hover on the submenu trigger at coordinates that do NOT match the
      // resting pointer (e.g. a dispatched event, or genuine motion) schedules
      // the deferred nested open.
      const hoverOnParent = new MouseEvent('mouseover', { clientX: 0, clientY: 0 });

      Object.defineProperty(hoverOnParent, 'composedPath', { value: () => (parentElement ? [parentElement] : []) });
      instance.handleHover(hoverOnParent);

      // Chromium's post-paint hit test fires at the resting pointer
      // coordinates, targeting whatever item happens to sit under the parked
      // pointer. It reflects no real motion and must not steal the pending
      // open-intent from the trigger item.
      const synthesizedHover = new MouseEvent('mouseover', { clientX: 50, clientY: 60 });

      Object.defineProperty(synthesizedHover, 'composedPath', { value: () => (plainElement ? [plainElement] : []) });
      instance.handleHover(synthesizedHover);

      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
      expect(instance.nestedPopoverTriggerItem).toBe(parentItem);
    });

    it('real pointer motion after show() re-enables hover at the previously resting coordinates', () => {
      vi.useFakeTimers();
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 50, clientY: 60 }));

      const popover = createPopover({
        items: [
          ...createDefaultItems(),
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      // The pointer genuinely moves after the popover opened — hover events at
      // any coordinates (including the old resting point) are real again.
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: 51, clientY: 61 }));

      const parentItem = instance.items.find(
        (item): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      const hoverOnParent = new MouseEvent('mouseover', { clientX: 50, clientY: 60 });

      Object.defineProperty(hoverOnParent, 'composedPath', { value: () => (parentElement ? [parentElement] : []) });
      instance.handleHover(hoverOnParent);

      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
    });
  });

  describe('nested submenu close intent', () => {
    /**
     * Builds a popover carrying two trigger-with-children rows and a plain row,
     * plus helpers to drive hover on each of them.
     */
    const createHoverHarness = (): {
      instance: PopoverDesktopInternal;
      parentItem: PopoverItemDefault;
      siblingItem: PopoverItemDefault;
      plainItem: PopoverItemDefault;
      hoverOn: (item: PopoverItemDefault) => Event;
      hoverOnChrome: Event;
    } => {
      const popover = createPopover({
        items: [
          {
            title: 'Plain',
            name: 'plain',
            onActivate: vi.fn(),
          },
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [ { title: 'Child', name: 'child', onActivate: vi.fn() } ],
            },
          },
          {
            title: 'Sibling',
            name: 'sibling',
            children: {
              items: [ { title: 'Other', name: 'other', onActivate: vi.fn() } ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.itemsDefault.find(item => item.name === 'parent');
      const siblingItem = instance.itemsDefault.find(item => item.name === 'sibling');
      const plainItem = instance.itemsDefault.find(item => item.name === 'plain');

      if (parentItem === undefined || siblingItem === undefined || plainItem === undefined) {
        throw new Error('Expected parent, sibling and plain items to exist');
      }

      return {
        instance,
        parentItem,
        siblingItem,
        plainItem,
        hoverOn: (item: PopoverItemDefault): Event => {
          const element = item.getElement();

          return {
            target: element,
            composedPath: () => (element ? [element] : []),
          } as unknown as Event;
        },
        hoverOnChrome: {
          target: instance.nodes.popoverContainer,
          composedPath: () => [ instance.nodes.popoverContainer ],
        } as unknown as Event,
      };
    };

    it('keeps the submenu open while the pointer crosses the container chrome on its way into it', () => {
      vi.useFakeTimers();

      const { instance, parentItem, hoverOn, hoverOnChrome } = createHoverHarness();

      instance.handleHover(hoverOn(parentItem));
      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      // The item box stops short of the container's padding, so a pointer
      // travelling straight at the submenu samples the chrome in between.
      instance.handleHover(hoverOnChrome);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      vi.advanceTimersByTime(299);
      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      vi.advanceTimersByTime(1);
      expect(instance.nestedPopover).toBeFalsy();
    });

    it('keeps the submenu open while the pointer clips a plain sibling row on its way into it', () => {
      vi.useFakeTimers();

      const { instance, parentItem, plainItem, hoverOn } = createHoverHarness();

      instance.handleHover(hoverOn(parentItem));
      vi.advanceTimersByTime(100);

      instance.handleHover(hoverOn(plainItem));

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      vi.advanceTimersByTime(300);
      expect(instance.nestedPopover).toBeFalsy();
    });

    it('cancels the pending close when the pointer returns to the trigger in time', () => {
      vi.useFakeTimers();

      const { instance, parentItem, hoverOn, hoverOnChrome } = createHoverHarness();

      instance.handleHover(hoverOn(parentItem));
      vi.advanceTimersByTime(100);

      const opened = instance.nestedPopover;

      instance.handleHover(hoverOnChrome);
      vi.advanceTimersByTime(200);
      instance.handleHover(hoverOn(parentItem));

      vi.advanceTimersByTime(400);

      // Same instance: the submenu was rescued, not torn down and rebuilt.
      expect(instance.nestedPopover).toBe(opened);
    });

    it('cancels the pending close when the pointer reaches the submenu itself', () => {
      vi.useFakeTimers();

      const { instance, parentItem, hoverOn, hoverOnChrome } = createHoverHarness();

      instance.handleHover(hoverOn(parentItem));
      vi.advanceTimersByTime(100);

      const opened = instance.nestedPopover;

      if (opened === null || opened === undefined) {
        throw new Error('Expected the submenu to be open');
      }

      instance.handleHover(hoverOnChrome);
      opened.getMountElement().dispatchEvent(new MouseEvent('pointerenter'));

      vi.advanceTimersByTime(400);

      expect(instance.nestedPopover).toBe(opened);
    });

    it('does not let a pending close tear down the submenu the pointer swapped to', () => {
      vi.useFakeTimers();

      const { instance, parentItem, siblingItem, hoverOn } = createHoverHarness();

      instance.handleHover(hoverOn(parentItem));
      vi.advanceTimersByTime(100);

      instance.handleHover(hoverOn(siblingItem));
      vi.advanceTimersByTime(100);

      expect(instance.nestedPopoverTriggerItem).toBe(siblingItem);

      // The close scheduled when the pointer left `parent` must not fire on
      // the submenu that replaced it.
      vi.advanceTimersByTime(400);
      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
      expect(instance.nestedPopoverTriggerItem).toBe(siblingItem);
    });

    it('does not let a pending close tear down a submenu opened by the keyboard', () => {
      vi.useFakeTimers();

      const { instance, parentItem, hoverOn, hoverOnChrome } = createHoverHarness();

      instance.handleHover(hoverOn(parentItem));
      vi.advanceTimersByTime(100);

      instance.handleHover(hoverOnChrome);
      instance.showNestedItems(parentItem);

      vi.advanceTimersByTime(400);
      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
    });

    it('gives the same grace when the pointer leaves the popover entirely', () => {
      vi.useFakeTimers();

      const { instance, parentItem, hoverOn } = createHoverHarness();

      instance.handleHover(hoverOn(parentItem));
      vi.advanceTimersByTime(100);

      instance.handleMouseLeave(new MouseEvent('mouseleave'));

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      vi.advanceTimersByTime(300);
      expect(instance.nestedPopover).toBeFalsy();
    });

    it('does not restart the grace window each time the pointer wanders onto another row', () => {
      vi.useFakeTimers();

      const { instance, parentItem, plainItem, hoverOn, hoverOnChrome } = createHoverHarness();

      instance.handleHover(hoverOn(parentItem));
      vi.advanceTimersByTime(100);

      instance.handleHover(hoverOnChrome);
      vi.advanceTimersByTime(150);
      instance.handleHover(hoverOn(plainItem));
      vi.advanceTimersByTime(150);

      // 300 ms since the pointer left the trigger, not since the last row change.
      expect(instance.nestedPopover).toBeFalsy();
    });
  });

  describe('search', () => {
    it('filters items based on search results and updates flipper when active', () => {
      const popover = createPopover({
        searchable: true,
        items: [
          {
            title: 'Alpha',
            name: 'alpha',
            onActivate: vi.fn(),
          },
          {
            title: 'Beta',
            name: 'beta',
            onActivate: vi.fn(),
          },
          {
            type: PopoverItemType.Separator,
          },
          {
            title: 'Gamma',
            name: 'gamma',
            onActivate: vi.fn(),
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      const flipper = getMockFlipper();
      const searchInput = getMockSearchInput();

      expect(searchInput).toBeDefined();

      const items = instance.items;
      const defaultItems = items.filter((item: PopoverItemDefault | PopoverItemSeparator): item is PopoverItemDefault => item instanceof PopoverItemDefault);
      const separator = items.find((item: PopoverItemDefault | PopoverItemSeparator): item is PopoverItemSeparator => item instanceof PopoverItemSeparator);

      searchInput.emitSearch({
        query: 'Beta',
        items: [ defaultItems[1] ],
      });

      expect(flipper.deactivate).toHaveBeenCalledTimes(1);
      expect(flipper.activate).toHaveBeenCalledTimes(2);
      expect(flipper.activate).toHaveBeenNthCalledWith(2, [ defaultItems[1].getElement() ]);

      expect(defaultItems[0].getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(true);
      expect(defaultItems[1].getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(false);
      expect(separator?.getElement().hasAttribute(DATA_ATTR.hidden)).toBe(true);
      expect(instance.nodes.nothingFoundMessage).not.toHaveAttribute(DATA_ATTR.nothingFoundDisplayed);

      searchInput.emitSearch({
        query: 'Zeta',
        items: [],
      });

      expect(instance.nodes.nothingFoundMessage).toHaveAttribute(DATA_ATTR.nothingFoundDisplayed);
      defaultItems.forEach((item: PopoverItemDefault) => {
        expect(item.getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(true);
      });
      expect(separator?.getElement().hasAttribute(DATA_ATTR.hidden)).toBe(true);
    });

    it('hides items instantly (no transition) when nothing is found', () => {
      const popover = createPopover({
        searchable: true,
        items: createDefaultItems(),
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const items = instance.items;
      const defaultItems = items.filter(
        (item: PopoverItemDefault | PopoverItemSeparator): item is PopoverItemDefault => item instanceof PopoverItemDefault
      );

      const searchInput = getMockSearchInput();

      searchInput.emitSearch({
        query: 'Zzzzzz',
        items: [],
      });

      // After nothing-found search, transition-duration inline override should be cleaned up
      defaultItems.forEach((item: PopoverItemDefault) => {
        const el = item.getElement();

        expect(el?.style.transitionDuration).toBe('');
      });
    });

    it('starts loading the "Nothing found" drawing\'s sheet on the first typed query, not on open', () => {
      loadSheet.mockClear();
      const popover = createPopover({ items: [{ title: 'Header', name: 'header', onActivate: vi.fn() }] });

      popover.show();
      popover.filterItems('');

      expect(loadSheet).not.toHaveBeenCalled();

      popover.filterItems('h');

      expect(loadSheet).toHaveBeenCalledWith('media');
    });

    it('filterItems sorts matching items by fuzzy match score', () => {
      const popover = createPopover({
        items: [
          { title: 'Zzz Heading', name: 'zzz-heading', onActivate: vi.fn() },
          { title: 'Header', name: 'header', onActivate: vi.fn() },
          { title: 'Paragraph', name: 'paragraph', onActivate: vi.fn() },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      popover.filterItems('header');

      const headerItem = instance.itemsDefault.find(i => i.name === 'header');
      const paragraphItem = instance.itemsDefault.find(i => i.name === 'paragraph');

      // 'Header' should be visible (exact match), 'Paragraph' should be hidden (no match)
      expect(headerItem?.getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(false);
      expect(paragraphItem?.getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(true);
    });

    it('reorders DOM elements to match ranked search results', () => {
      const popover = createPopover({
        items: [
          { title: 'Zebra', name: 'zebra', onActivate: vi.fn() },
          { title: 'Alpha Beta', name: 'alpha-beta', onActivate: vi.fn() },
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      // 'Alpha' is exact match (100), 'Alpha Beta' is prefix match (90), 'Zebra' doesn't match
      popover.filterItems('alpha');

      const itemsContainer = instance.nodes.items;
      const visibleElements = Array.from(itemsContainer.children).filter(
        (el) => !el.hasAttribute(DATA_ATTR.hidden)
      );

      const alphaItem = instance.itemsDefault.find(i => i.name === 'alpha');
      const alphaBetaItem = instance.itemsDefault.find(i => i.name === 'alpha-beta');

      expect(alphaItem).toBeDefined();
      expect(alphaBetaItem).toBeDefined();

      if (alphaItem && alphaBetaItem) {
        const alphaEl = alphaItem.getElement();
        const alphaBetaEl = alphaBetaItem.getElement();

        expect(alphaEl).not.toBeNull();
        expect(alphaBetaEl).not.toBeNull();

        if (alphaEl && alphaBetaEl) {
          const alphaIndex = visibleElements.indexOf(alphaEl);
          const alphaBetaIndex = visibleElements.indexOf(alphaBetaEl);

          // 'Alpha' (exact) should come before 'Alpha Beta' (prefix)
          expect(alphaIndex).toBeLessThan(alphaBetaIndex);
        }
      }
    });

    it('restores original DOM order when query is cleared', () => {
      const popover = createPopover({
        items: [
          { title: 'Zebra', name: 'zebra', onActivate: vi.fn() },
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
          { title: 'Middle', name: 'middle', onActivate: vi.fn() },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      const itemsContainer = instance.nodes.items;
      const originalOrder = Array.from(itemsContainer.children);

      // Filter to reorder
      popover.filterItems('alpha');
      // Clear filter
      popover.filterItems('');

      const restoredOrder = Array.from(itemsContainer.children);

      expect(restoredOrder).toEqual(originalOrder);
    });

    it('pads the contextLabel top so it keeps a comfortable gap from the search input above', () => {
      const popover = createPopover({
        contextLabel: 'Text',
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
        ],
      });
      const contextLabelEl = popover.getElement().querySelector('[data-blok-testid="popover-context-label"]');

      expect(contextLabelEl?.classList.contains('pt-2')).toBe(true);
    });

    it('hides contextLabel when filter query is non-empty and restores it when cleared', () => {
      const popover = createPopover({
        contextLabel: 'Text',
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
          { title: 'Beta', name: 'beta', onActivate: vi.fn() },
        ],
      });
      const contextLabelEl = popover.getElement().querySelector('[data-blok-testid="popover-context-label"]');

      expect(contextLabelEl).not.toBeNull();

      popover.show();

      // Initially visible (empty query)
      expect(contextLabelEl?.hasAttribute(DATA_ATTR.hidden)).toBe(false);

      popover.filterItems('alp');

      expect(contextLabelEl?.hasAttribute(DATA_ATTR.hidden)).toBe(true);

      popover.filterItems('');

      expect(contextLabelEl?.hasAttribute(DATA_ATTR.hidden)).toBe(false);
    });
  });

  describe('onFlip', () => {
    it('calls onFocus on focused popover items when flipper emits flip event', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      const flipper = getMockFlipper();
      const firstItem = instance.itemsDefault[0];
      const firstItemElement = firstItem.getElement();

      expect(firstItemElement).not.toBeNull();

      // Manually set the focused state to simulate what the real Flipper does
      firstItemElement?.setAttribute(DATA_ATTR.focused, 'true');

      // Track if onFocus was called by verifying side effects
      // onFocus() disables special hover and focus behavior
      firstItemElement?.setAttribute(DATA_ATTR.popoverItemNoHover, 'true');
      firstItemElement?.setAttribute(DATA_ATTR.popoverItemNoFocus, 'true');

      // Trigger flip event which should call onFocus on focused items
      flipper.triggerFlip();

      // Verify that onFocus was called - it removes the no-hover and no-focus attributes
      expect(firstItemElement?.hasAttribute(DATA_ATTR.popoverItemNoHover)).toBe(false);
      expect(firstItemElement?.hasAttribute(DATA_ATTR.popoverItemNoFocus)).toBe(false);
    });
  });

  describe('keyboard navigation stamp', () => {
    it('stamps the popover only after a keyboard flip and clears it on hide', () => {
      const popover = createPopover();

      popover.show();

      expect(popover.getElement()).not.toHaveAttribute(DATA_ATTR.keyboardNavigated);

      getMockFlipper().triggerFlip();

      expect(popover.getElement()).toHaveAttribute(DATA_ATTR.keyboardNavigated);

      popover.hide();

      expect(popover.getElement()).not.toHaveAttribute(DATA_ATTR.keyboardNavigated);
    });
  });

  describe('item activation', () => {
    it('refreshes active state of sibling items after an item is activated', () => {
      /**
       * Models the inline toolbar: "Clear formatting" strips the marks other
       * items report as active, so their buttons must un-highlight right away.
       */
      let isBold = true;

      const popover = createPopover({
        items: [
          {
            title: 'Bold',
            name: 'bold',
            onActivate: vi.fn(),
            isActive: () => isBold,
          },
          {
            title: 'Clear formatting',
            name: 'clearFormat',
            onActivate: () => {
              isBold = false;
            },
            isActive: () => false,
          },
        ],
      });

      popover.show();

      const [boldItem, clearItem] = (popover as unknown as PopoverDesktopInternal).itemsDefault;

      expect(boldItem.getElement()).toHaveAttribute(DATA_ATTR.popoverItemActive);

      clearItem.getElement()?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(boldItem.getElement()).not.toHaveAttribute(DATA_ATTR.popoverItemActive);
    });
  });

  describe('events', () => {
    it('emits ClosedOnActivate when nested popover closes due to child activation', () => {
      const popover = createPopover({
        items: [
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [
                {
                  title: 'Child',
                  name: 'child',
                  onActivate: vi.fn(),
                },
              ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      const parentItem = instance.items[0] as PopoverItemDefault;

      const nestedPopover = instance.showNestedPopoverForItem(parentItem);

      // Show parent popover to verify it gets hidden
      popover.show();
      expect(popover.getElement()).toHaveAttribute('data-blok-popover-opened');

      nestedPopover.emit(PopoverEvent.ClosedOnActivate, undefined);

      // Verify the parent popover is hidden after child emits ClosedOnActivate
      expect(popover.getElement()).not.toHaveAttribute('data-blok-popover-opened');
    });

    it('passes a close-on-activate from a third-level menu up to the root', () => {
      const popover = createPopover({
        items: [{ title: 'Parent', name: 'parent', children: { items: [{ title: 'Middle', name: 'middle', children: { items: [{ title: 'Leaf', name: 'leaf', closeOnActivate: true, onActivate: vi.fn() }] } }] } }],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const middle = instance.showNestedPopoverForItem(instance.items[0] as PopoverItemDefault);
      const onParentClosed = vi.fn();

      popover.show();
      popover.on(PopoverEvent.ClosedOnActivate, onParentClosed);
      middle.emit(PopoverEvent.ClosedOnActivate, undefined);

      expect(onParentClosed).toHaveBeenCalledTimes(1);
    });
  });

  describe('size cache invalidation', () => {
    it('recalculates size after item visibility changes via toggleItemHiddenByName', () => {
      const popover = createPopover({
        items: [
          {
            title: 'Keep',
            name: 'keep',
            onActivate: vi.fn(),
          },
          {
            title: 'Hideable',
            name: 'hideable',
            onActivate: vi.fn(),
          },
        ],
      });

      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      /** Access size to warm the cache */
      const sizeBeforeHide = instance.size;

      /** Hide an item — the cached size should be invalidated */
      popover.toggleItemHiddenByName('hideable', true);

      /** Access size again — should NOT return the stale cached value */
      const sizeAfterHide = instance.size;

      /**
       * In jsdom offsetHeight/offsetWidth are always 0, so we can't assert actual
       * dimension differences. Instead we verify the cache was invalidated by checking
       * that size is re-computed (the getter re-runs its clone-measure logic).
       * If the cache was NOT invalidated, both calls return the exact same object reference.
       */
      expect(sizeAfterHide).not.toBe(sizeBeforeHide);
    });
  });

  describe('size measurement', () => {
    it('applies opened-state padding to the clone before measuring', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;

      /**
       * Spy on document.body.appendChild to capture the measurement clone
       * and verify it has the opened-state padding class applied to its container.
       */
      const originalAppendChild = document.body.appendChild.bind(document.body);
      let cloneContainerClass = '';

      vi.spyOn(document.body, 'appendChild').mockImplementation((node: Node) => {
        if (node instanceof HTMLElement && node.hasAttribute(DATA_ATTR.popoverOpened)) {
          const container = node.querySelector(`[${DATA_ATTR.popoverContainer}]`);

          if (container) {
            cloneContainerClass = container.className;
          }
        }

        return originalAppendChild(node);
      });

      // Invalidate cache and re-measure
      popover.invalidateSizeCache();
      instance.size;

      // The clone's container should include the opened-state padding. The top gap was
      // moved off the container (no pt) so the first item sits flush to the top edge.
      expect(cloneContainerClass).toContain('px-(--blok-space-1)');
      expect(cloneContainerClass).not.toContain('pt-(--blok-space-1)');
      expect(cloneContainerClass).toContain('pb-0');
    });
  });

  describe('permanently hidden items are not overridden by filterItems', () => {
    it('item hidden via toggleItemHiddenByName stays hidden after filterItems with empty query', () => {
      const popover = createPopover({
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
          { title: 'Beta', name: 'beta', onActivate: vi.fn() },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      // Permanently hide 'alpha' (simulating restricted tool in table cell)
      popover.toggleItemHiddenByName('alpha', true);

      // Filter with empty query – this used to un-hide all items
      popover.filterItems('');

      const alphaItem = instance.itemsDefault.find(item => item.name === 'alpha');
      const betaItem  = instance.itemsDefault.find(item => item.name === 'beta');

      expect(alphaItem?.getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(true);
      expect(betaItem?.getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(false);
    });

    it('item hidden via toggleItemHiddenByName stays hidden when filterItems query matches it', () => {
      const popover = createPopover({
        items: [
          { title: 'Heading 1', name: 'header-1', onActivate: vi.fn() },
          { title: 'Paragraph', name: 'paragraph', onActivate: vi.fn() },
        ],
        searchable: true,
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      // Permanently hide header-1
      popover.toggleItemHiddenByName('header-1', true);

      // Filter with 'Heading' which would normally match and show header-1
      const searchInput = getMockSearchInput();

      searchInput.emitSearch({
        query: 'Heading',
        items: [ instance.itemsDefault.find(item => item.name === 'header-1') ],
      });

      const headerItem = instance.itemsDefault.find(item => item.name === 'header-1');

      expect(headerItem?.getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(true);
    });

    it('shows "Nothing found" when the slash query matches only a hidden item', () => {
      const popover = createPopover({
        items: [
          { title: 'Tabs', name: 'tabs', onActivate: vi.fn() },
          { title: 'Paragraph', name: 'paragraph', onActivate: vi.fn() },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();
      // The toolbox hides a tool its container's childTools deny this way.
      popover.toggleItemHiddenByName('tabs', true);
      popover.filterItems('tab');

      expect(instance.nodes.nothingFoundMessage).toHaveAttribute(DATA_ATTR.nothingFoundDisplayed);
      expect(instance.itemsDefault.filter(item => !item.getElement()?.hasAttribute(DATA_ATTR.hidden))).toHaveLength(0);
    });

    it('shows "Nothing found" when the search input matches only a hidden item', () => {
      const popover = createPopover({
        items: [
          { title: 'Tabs', name: 'tabs', onActivate: vi.fn() },
          { title: 'Paragraph', name: 'paragraph', onActivate: vi.fn() },
        ],
        searchable: true,
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();
      popover.toggleItemHiddenByName('tabs', true);
      getMockSearchInput().emitSearch({
        query: 'tab',
        items: [ instance.itemsDefault.find(item => item.name === 'tabs') ],
      });

      expect(instance.nodes.nothingFoundMessage).toHaveAttribute(DATA_ATTR.nothingFoundDisplayed);
    });

    it('item becomes visible again after toggleItemHiddenByName(name, false) is called', () => {
      const popover = createPopover({
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      // Hide permanently
      popover.toggleItemHiddenByName('alpha', true);
      // Filter – should stay hidden
      popover.filterItems('');

      const alphaItem = instance.itemsDefault.find(item => item.name === 'alpha');

      expect(alphaItem?.getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(true);

      // Un-hide permanently
      popover.toggleItemHiddenByName('alpha', false);
      // Filter again – now it should be visible
      popover.filterItems('');

      expect(alphaItem?.getElement()?.hasAttribute(DATA_ATTR.hidden)).toBe(false);
    });

    it('named html item hidden via toggleItemHiddenByName stays hidden across a filter cycle', () => {
      const headerElement = document.createElement('div');

      headerElement.textContent = 'Basic blocks';

      const popover = createPopover({
        items: [
          { type: PopoverItemType.Html, element: headerElement, name: 'toolbox-section-basic' },
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
        ],
      });

      popover.show();

      popover.toggleItemHiddenByName('toolbox-section-basic', true);

      // A non-empty query hides html items anyway; clearing it used to reveal
      // them again, overriding the permanent hide.
      popover.filterItems('alp');
      popover.filterItems('');

      expect(headerElement.parentElement?.hasAttribute(DATA_ATTR.hidden)).toBe(true);
    });
  });

  describe('width consistency during search', () => {
    it('locks --width to measured pixel value on show when width param is auto', () => {
      const popover = createPopover({
        searchable: true,
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
          { title: 'Beta', name: 'beta', onActivate: vi.fn() },
          { title: 'Gamma', name: 'gamma', onActivate: vi.fn() },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 200, width: 250 });

      expect(popover.getElement().style.getPropertyValue('--width')).toBe('auto');

      popover.show();

      expect(popover.getElement().style.getPropertyValue('--width')).toBe('250px');
    });

    it('does not override an explicit width param', () => {
      const popover = createPopover({
        width: '300px',
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 200, width: 300 });

      popover.show();

      expect(popover.getElement().style.getPropertyValue('--width')).toBe('300px');
    });
  });

  describe('leftAlignElement', () => {
    it('uses leftAlignElement left edge for horizontal positioning instead of trigger', () => {
      const trigger = document.createElement('button');
      const leftAlignElement = document.createElement('div');

      document.body.appendChild(trigger);
      document.body.appendChild(leftAlignElement);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 90, width: 40, height: 40 })
      );
      vi.spyOn(leftAlignElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 200, right: 600, width: 400, height: 40 })
      );

      const popover = createPopover({
        trigger,
        leftAlignElement,
      });

      popover.show();

      // Horizontal position should use leftAlignElement's left (200), not trigger's left (50)
      expect(popover.getElement().style.left).toBe(`${200 + window.scrollX}px`);

      trigger.remove();
      leftAlignElement.remove();
    });

    it('uses updated leftAlignElement after setLeftAlignElement is called', () => {
      const trigger = document.createElement('button');
      const originalAlignElement = document.createElement('div');
      const newAlignElement = document.createElement('div');

      document.body.appendChild(trigger);
      document.body.appendChild(originalAlignElement);
      document.body.appendChild(newAlignElement);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 90, width: 40, height: 40 })
      );
      vi.spyOn(originalAlignElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 200, right: 600, width: 400, height: 40 })
      );
      vi.spyOn(newAlignElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 300, right: 700, width: 400, height: 40 })
      );

      const popover = createPopover({
        trigger,
        leftAlignElement: originalAlignElement,
      });

      popover.show();
      expect(popover.getElement().style.left).toBe(`${200 + window.scrollX}px`);
      popover.hide();

      // Update the left align element
      popover.setLeftAlignElement(newAlignElement);

      popover.show();
      expect(popover.getElement().style.left).toBe(`${300 + window.scrollX}px`);

      trigger.remove();
      originalAlignElement.remove();
      newAlignElement.remove();
    });

    it('ignores leftAlignElement when updatePosition supplies an explicit anchor', () => {
      // Regression: in a 3-column table, the toolbox passes a caret rect via
      // updatePosition but leftAlignElement still pointed at the whole table.
      // Without this guard, the popover snapped to the table's left edge
      // hundreds of pixels away from the caret.
      const trigger = document.createElement('button');
      const leftAlignElement = document.createElement('div');

      document.body.appendChild(trigger);
      document.body.appendChild(leftAlignElement);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 90, width: 40, height: 40 })
      );
      vi.spyOn(leftAlignElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 10, right: 800, width: 790, height: 40 })
      );

      const popover = createPopover({
        trigger,
        leftAlignElement,
      });

      const caretRect = createRect({ top: 110, bottom: 126, left: 500, right: 500, width: 0, height: 16 });

      popover.updatePosition(caretRect, { positionLifecycle: 'dismiss-on-nested-scroll' });
      popover.show();

      // Horizontal position should follow the explicit caret rect (500),
      // not the leftAlignElement left (10).
      expect(popover.getElement().style.left).toBe(`${500 + window.scrollX}px`);

      trigger.remove();
      leftAlignElement.remove();
    });

    it('hide clears explicit position so next show reuses leftAlignElement', () => {
      // Regression guard: after hide(), params.position must be cleared so a
      // subsequent show() without a fresh updatePosition() falls back to the
      // leftAlignElement path, not a stale rect from a previous open.
      const trigger = document.createElement('button');
      const leftAlignElement = document.createElement('div');

      document.body.appendChild(trigger);
      document.body.appendChild(leftAlignElement);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 90, width: 40, height: 40 })
      );
      vi.spyOn(leftAlignElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 200, right: 600, width: 400, height: 40 })
      );

      const popover = createPopover({
        trigger,
        leftAlignElement,
      });

      const caretRect = createRect({ top: 110, bottom: 126, left: 500, right: 500, width: 0, height: 16 });

      popover.updatePosition(caretRect, { positionLifecycle: 'dismiss-on-nested-scroll' });
      popover.show();
      expect(popover.getElement().style.left).toBe(`${500 + window.scrollX}px`);

      popover.hide();

      // After hide, no updatePosition — should honor leftAlignElement again.
      popover.show();
      expect(popover.getElement().style.left).toBe(`${200 + window.scrollX}px`);

      trigger.remove();
      leftAlignElement.remove();
    });

    it('explicit updatePosition wins even when anchor rect is narrower than popover width', () => {
      // In tables with wide leftAlignElement but tiny caret rect, make sure
      // the flip logic uses the explicit anchor and doesn't silently re-snap.
      const trigger = document.createElement('button');
      const leftAlignElement = document.createElement('div');

      document.body.appendChild(trigger);
      document.body.appendChild(leftAlignElement);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 90, width: 40, height: 40 })
      );
      vi.spyOn(leftAlignElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 0, right: 1200, width: 1200, height: 40 })
      );

      const popover = createPopover({
        trigger,
        leftAlignElement,
      });

      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 200, width: 220 });

      const caretRect = createRect({ top: 110, bottom: 126, left: 900, right: 900, width: 0, height: 16 });

      popover.updatePosition(caretRect, { positionLifecycle: 'dismiss-on-nested-scroll' });
      popover.show();

      const leftPx = popover.getElement().style.left;
      const leftNum = Number(leftPx.replace('px', ''));

      // Must be within popover width of the caret (900), never clamped to leftAlignElement.left (0).
      expect(leftNum).toBeGreaterThanOrEqual(900 - 220);
      expect(leftNum).toBeLessThanOrEqual(900 + 20);
    });

    it('repeated updatePosition calls each override the previous anchor', () => {
      const trigger = document.createElement('button');
      const leftAlignElement = document.createElement('div');

      document.body.appendChild(trigger);
      document.body.appendChild(leftAlignElement);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 90, width: 40, height: 40 })
      );
      vi.spyOn(leftAlignElement, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 10, right: 800, width: 790, height: 40 })
      );

      const popover = createPopover({
        trigger,
        leftAlignElement,
      });

      popover.updatePosition(
        createRect({ top: 110, bottom: 126, left: 300, right: 300, width: 0, height: 16 }),
        { positionLifecycle: 'dismiss-on-nested-scroll' }
      );
      popover.show();
      expect(popover.getElement().style.left).toBe(`${300 + window.scrollX}px`);

      popover.updatePosition(
        createRect({ top: 110, bottom: 126, left: 700, right: 700, width: 0, height: 16 }),
        { positionLifecycle: 'dismiss-on-nested-scroll' }
      );
      expect(popover.getElement().style.left).toBe(`${700 + window.scrollX}px`);

      trigger.remove();
      leftAlignElement.remove();
    });

    it('falls back to trigger left when leftAlignElement is not provided', () => {
      const trigger = document.createElement('button');

      document.body.appendChild(trigger);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 90, width: 40, height: 40 })
      );

      const popover = createPopover({
        trigger,
      });

      popover.show();

      // Horizontal position should use trigger's left (50) as before
      expect(popover.getElement().style.left).toBe(`${50 + window.scrollX}px`);

      trigger.remove();
    });

    it('sets openTop data attribute when popover flips above trigger', () => {
      const trigger = document.createElement('button');

      document.body.appendChild(trigger);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 500, bottom: 540, left: 50, right: 200, width: 150, height: 40 })
      );

      const popover = createPopover({ trigger });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 300, width: 200 });

      const originalInnerHeight = window.innerHeight;

      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: 600,
        writable: true,
      });

      try {
        popover.show();

        expect(popover.getElement()).toHaveAttribute(DATA_ATTR.popoverOpenTop);
      } finally {
        Object.defineProperty(window, 'innerHeight', {
          configurable: true,
          value: originalInnerHeight,
          writable: true,
        });
        trigger.remove();
      }
    });
  });

  describe('size cache', () => {
    it('invalidates size cache when search filtering changes item visibility', () => {
      const popover = createPopover({
        searchable: true,
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
          { title: 'Beta', name: 'beta', onActivate: vi.fn() },
        ],
      });

      const instance = popover as unknown as PopoverDesktopInternal;

      // Prime the size cache
      const initialSize = instance.size;

      expect(initialSize).toBeDefined();

      // Trigger a search which should hide some items and invalidate cache
      popover.filterItems('alpha');

      // Access size again — should return a new object, proving the cache was invalidated
      const sizeAfterFilter = instance.size;

      expect(sizeAfterFilter).not.toBe(initialSize);
    });
  });

  describe('position recalculation after filter', () => {
    it('recalculates position when filterItems changes popover height', () => {
      const trigger = document.createElement('button');

      document.body.appendChild(trigger);

      // Place trigger near bottom of viewport so popover initially flips to open on top
      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 500, bottom: 540, left: 50, right: 200, width: 150, height: 40 })
      );

      const popover = createPopover({
        trigger,
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
          { title: 'Beta', name: 'beta', onActivate: vi.fn() },
          { title: 'Gamma', name: 'gamma', onActivate: vi.fn() },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      // Large initial size forces flip to open on top
      const sizeSpy = vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 300, width: 200 });

      const originalInnerHeight = window.innerHeight;

      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: 600,
        writable: true,
      });

      try {
        popover.show();

        // Popover opens on top because 300px doesn't fit below trigger at y=540 in 600px viewport
        expect(popover.getElement()).toHaveAttribute(DATA_ATTR.popoverOpenTop);
        const initialTop = popover.getElement().style.top;

        // After filtering, popover height shrinks — now fits below
        sizeSpy.mockReturnValue({ height: 50, width: 200 });

        popover.filterItems('Alpha');

        // Position should be recalculated — 50px popover now fits below trigger
        expect(popover.getElement()).not.toHaveAttribute(DATA_ATTR.popoverOpenTop);
        expect(popover.getElement().style.top).not.toBe(initialTop);
      } finally {
        Object.defineProperty(window, 'innerHeight', {
          configurable: true,
          value: originalInnerHeight,
          writable: true,
        });
        trigger.remove();
      }
    });

    it('does not apply pixel positioning to non-trigger popovers after filterItems', () => {
      const popover = createPopover({
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
          { title: 'Beta', name: 'beta', onActivate: vi.fn() },
        ],
      });

      popover.show();

      // Non-trigger popovers use CSS variable positioning, not style.top/style.left pixels
      const topBefore = popover.getElement().style.top;

      popover.filterItems('Alpha');

      // style.top must remain unchanged — pixel overrides would break CSS variable layout
      expect(popover.getElement().style.top).toBe(topBefore);
    });
  });

  describe('handleMouseLeave', () => {
    it('destroys nested popover and resets hover state a grace period after the mouse leaves the popover container', () => {
      vi.useFakeTimers();
      const popover = createPopover({
        items: [
          ...createDefaultItems(),
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [
                {
                  title: 'Child',
                  name: 'child',
                  onActivate: vi.fn(),
                },
              ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.items.find(
        (item: PopoverItemDefault | PopoverItemSeparator): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      expect(parentItem).toBeDefined();
      expect(parentElement).not.toBeNull();

      // Hover over parent to open nested popover
      const hoverEvent = {
        composedPath: () => parentElement ? [parentElement] : [],
      } as unknown as Event;

      instance.handleHover(hoverEvent);
      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      // Mouse leaves the popover container to an unrelated element
      const outsideElement = document.createElement('div');

      document.body.appendChild(outsideElement);

      const mouseLeaveEvent = new MouseEvent('mouseleave', {
        relatedTarget: outsideElement,
        bubbles: false,
      });

      instance.handleMouseLeave(mouseLeaveEvent);
      vi.advanceTimersByTime(300);

      // The pointer settled over neither the trigger nor the submenu, so the
      // grace period runs out and the submenu closes.
      expect(instance.nestedPopover).toBeNull();
      expect(instance.nestedPopoverTriggerItem).toBeNull();

      outsideElement.remove();
    });

    it('preserves nested popover when mouse moves into the nested popover', () => {
      vi.useFakeTimers();
      const popover = createPopover({
        items: [
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [
                {
                  title: 'Child',
                  name: 'child',
                  onActivate: vi.fn(),
                },
              ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.items.find(
        (item: PopoverItemDefault | PopoverItemSeparator): item is PopoverItemDefault => item instanceof PopoverItemDefault && item.hasChildren
      );
      const parentElement = parentItem?.getElement();

      expect(parentItem).toBeDefined();
      expect(parentElement).not.toBeNull();

      // Hover over parent to open nested popover
      const hoverEvent = {
        composedPath: () => parentElement ? [parentElement] : [],
      } as unknown as Event;

      instance.handleHover(hoverEvent);
      vi.advanceTimersByTime(100);

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);

      // Mouse moves into the nested popover element
      const openNested = instance.nestedPopover;

      if (openNested === null || openNested === undefined) {
        throw new Error('Expected nested popover to be open');
      }

      const nestedPopoverElement = openNested.getElement();
      const mouseLeaveEvent = new MouseEvent('mouseleave', {
        relatedTarget: nestedPopoverElement,
        bubbles: false,
      });

      instance.handleMouseLeave(mouseLeaveEvent);
      vi.advanceTimersByTime(300);

      // Nested popover should still be open
      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
    });
  });

  describe('nested hover intent (M4)', () => {
    const createPopoverWithParentAndSibling = (): {
      instance: PopoverDesktopInternal;
      parentItem: PopoverItemDefault;
      siblingItem: PopoverItemDefault;
    } => {
      const popover = createPopover({
        items: [
          { title: 'Plain', name: 'plain', onActivate: vi.fn() },
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [{ title: 'Child', name: 'child', onActivate: vi.fn() }],
            },
          },
          {
            title: 'Sibling',
            name: 'sibling',
            children: {
              items: [{ title: 'Other', name: 'other', onActivate: vi.fn() }],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.itemsDefault.find(item => item.name === 'parent');
      const siblingItem = instance.itemsDefault.find(item => item.name === 'sibling');

      if (parentItem === undefined || siblingItem === undefined) {
        throw new Error('Expected parent and sibling items to exist');
      }

      return { instance,
        parentItem,
        siblingItem };
    };

    const hoverEventFor = (item: PopoverItemDefault): Event => {
      const element = item.getElement();

      return {
        target: element,
        composedPath: () => (element ? [element] : []),
      } as unknown as Event;
    };

    it('defers opening the submenu until the open-intent delay elapses', () => {
      vi.useFakeTimers();

      const { instance, parentItem } = createPopoverWithParentAndSibling();

      instance.handleHover(hoverEventFor(parentItem));

      expect(instance.nestedPopover).toBeFalsy();

      vi.advanceTimersByTime(99);
      expect(instance.nestedPopover).toBeFalsy();

      vi.advanceTimersByTime(1);
      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
    });

    it('cancels a pending open when the pointer clips a sibling trigger on the way elsewhere', () => {
      vi.useFakeTimers();

      const { instance, parentItem, siblingItem } = createPopoverWithParentAndSibling();

      // Pointer briefly clips the sibling trigger-with-children...
      instance.handleHover(hoverEventFor(siblingItem));
      // ...then continues onto the parent trigger before the intent delay.
      vi.advanceTimersByTime(50);
      instance.handleHover(hoverEventFor(parentItem));

      // Advancing past the original sibling timer must not open the sibling.
      vi.advanceTimersByTime(60);
      expect(instance.nestedPopover).toBeFalsy();

      // The parent's own intent then completes and opens the parent submenu.
      vi.advanceTimersByTime(50);
      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
      expect(instance.nestedPopoverTriggerItem).toBe(parentItem);
    });

    it('opens synchronously via the keyboard path (showNestedItems)', () => {
      vi.useFakeTimers();

      const { instance, parentItem } = createPopoverWithParentAndSibling();

      instance.showNestedItems(parentItem);

      // No timer advance: the keyboard path must not be delayed.
      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
    });

    it('keeps the nested popover open when the mouse leaves the container into the nested popover', () => {
      vi.useFakeTimers();

      const { instance, parentItem } = createPopoverWithParentAndSibling();

      instance.handleHover(hoverEventFor(parentItem));
      vi.advanceTimersByTime(100);

      const openNested = instance.nestedPopover;

      if (openNested === null || openNested === undefined) {
        throw new Error('Expected nested popover to be open');
      }

      // The submenu overlaps the parent, so crossing into it resolves the
      // parent's mouseleave with the nested popover as the related target.
      instance.handleMouseLeave(new MouseEvent('mouseleave', {
        relatedTarget: openNested.getElement(),
        bubbles: false,
      }));

      expect(instance.nestedPopover).toBeInstanceOf(PopoverDesktop);
    });
  });

  describe('items container padding', () => {
    it('has symmetric horizontal padding on desktop popover items', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;
      const firstItem = instance.itemsDefault[0];
      const element = firstItem.getElement();

      expect(element).not.toBeNull();

      // Desktop items pad 8px at the inline start and 12px at the end
      expect(element?.className).toContain('ps-2');
      expect(element?.className).toContain('pe-3');
    });

    it('adds symmetric top/bottom padding inside the scrollable items container so gaps only show at the list edges', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;

      // Both the before-first-element gap and the after-last-element gap live on the
      // scrollable items container (not the popover container), so they scroll with the
      // list. The outer container carries no top padding.
      expect(instance.nodes.items.className).toContain('pt-(--blok-space-1)');
      expect(instance.nodes.items.className).toContain('pb-(--blok-space-1)');
      expect(instance.nodes.popoverContainer.className).not.toContain('pt-(--blok-space-1)');
    });

    it('wires the search input as a combobox controlling the results container', () => {
      const popover = createPopover({
        searchable: true,
        items: createDefaultItems(),
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      const searchInput = getMockSearchInput();

      // The items container gets a stable id...
      expect(instance.nodes.items.id).not.toBe('');
      // ...that the search input's aria-controls points at (via controlsId).
      expect(searchInput.controlsId).toBe(instance.nodes.items.id);
      // ...and an accessible label is plumbed through.
      expect(searchInput.label).toBe('Search');
    });

    it('gives the search input its own top gap since the container no longer pads the top', () => {
      const popover = createPopover({
        searchable: true,
        items: createDefaultItems(),
      });

      popover.show();

      const searchInput = getMockSearchInput();

      // The top breathing room moved off the popover container onto the search element,
      // so the input keeps its gap from the top edge while item-only menus sit flush.
      expect(searchInput.element.className).toContain('mt-(--blok-space-1)');
    });

    it('registers the search input as the flipper active-descendant host', () => {
      createPopover({
        searchable: true,
        items: createDefaultItems(),
      });

      const searchInput = getMockSearchInput();
      const flipper = getMockFlipper();

      expect(flipper.setActiveDescendantHost).toHaveBeenCalledWith(searchInput.input);
    });

    it('hides items-container bottom padding while "nothing found" is displayed', () => {
      const popover = createPopover({
        searchable: true,
        items: createDefaultItems(),
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      const searchInput = getMockSearchInput();

      searchInput.emitSearch({ query: 'no-match-xyz', items: [] });

      expect(instance.nodes.nothingFoundMessage).toHaveAttribute(DATA_ATTR.nothingFoundDisplayed);
      expect(instance.nodes.items.className).not.toContain('pb-(--blok-space-1)');

      searchInput.emitSearch({ query: '', items: instance.itemsDefault });

      expect(instance.nodes.nothingFoundMessage).not.toHaveAttribute(DATA_ATTR.nothingFoundDisplayed);
      expect(instance.nodes.items.className).toContain('pb-(--blok-space-1)');
    });

    it('collapses outer popover container padding while "nothing found" is displayed', () => {
      const popover = createPopover({
        searchable: true,
        items: createDefaultItems(),
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      const searchInput = getMockSearchInput();

      searchInput.emitSearch({ query: 'no-match-xyz', items: [] });

      expect(instance.nodes.nothingFoundMessage).toHaveAttribute(DATA_ATTR.nothingFoundDisplayed);
      expect(instance.nodes.popoverContainer.className).not.toContain('px-(--blok-space-1)');

      searchInput.emitSearch({ query: '', items: instance.itemsDefault });

      expect(instance.nodes.nothingFoundMessage).not.toHaveAttribute(DATA_ATTR.nothingFoundDisplayed);
      expect(instance.nodes.popoverContainer.className).toContain('px-(--blok-space-1)');
      // The container carries no top padding in any state — the top gap lives on the search input.
      expect(instance.nodes.popoverContainer.className).not.toContain('pt-(--blok-space-1)');
    });

    it('shows a decorative illustration in the "nothing found" state without repeating the query', () => {
      const popover = createPopover({
        searchable: true,
        items: createDefaultItems(),
      });
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      getMockSearchInput().emitSearch({ query: 'фывфыв', items: [] });

      // The query is already visible in the search field right above.
      expect(instance.nodes.nothingFoundMessage).not.toHaveTextContent('фывфыв');
      expect(instance.nodes.nothingFoundMessage.textContent).toBe('Nothing found');
      expect(instance.nodes.nothingFoundMessage.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    });

    it('removes bottom padding from the outer popover container (pb-0 stays on wrapper)', () => {
      const popover = createPopover();
      const instance = popover as unknown as PopoverDesktopInternal;

      popover.show();

      // Outer container keeps pb-0 so bottom padding is solely handled inside the scroll area,
      // and carries no top padding so the first item sits flush to the top edge.
      expect(instance.nodes.popoverContainer.className).toContain('pb-0');
      expect(instance.nodes.popoverContainer.className).not.toContain('pt-(--blok-space-1)');
    });
  });

  describe('nested popover trigger item refresh', () => {
    it('refreshes trigger item active state after click inside nested popover', () => {
      const isActiveFn = vi.fn(() => false);
      const swatchBtn = document.createElement('button');

      swatchBtn.setAttribute('data-blok-testid', 'color-swatch');

      const htmlContainer = document.createElement('div');

      htmlContainer.appendChild(swatchBtn);

      const popover = createPopover({
        items: [
          {
            title: 'Marker',
            name: 'marker',
            icon: '<svg></svg>',
            isActive: isActiveFn,
            children: {
              items: [
                {
                  type: PopoverItemType.Html,
                  element: htmlContainer,
                },
              ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const triggerItem = instance.itemsDefault[0];

      /**
       * showNestedItems sets nestedPopoverTriggerItem then calls showNestedPopoverForItem
       */
      instance.nestedPopoverTriggerItem = triggerItem;
      instance.showNestedPopoverForItem(triggerItem);

      expect(triggerItem.getElement()?.hasAttribute(DATA_ATTR.popoverItemActive)).toBe(false);

      /**
       * Simulate: after the swatch click handler runs, isActive returns true
       * (color was applied to the DOM by the tool's onColorSelect callback)
       */
      isActiveFn.mockReturnValue(true);

      swatchBtn.click();

      expect(triggerItem.getElement()?.hasAttribute(DATA_ATTR.popoverItemActive)).toBe(true);

      /**
       * Simulate: default button clicked removes color, isActive returns false
       */
      isActiveFn.mockReturnValue(false);

      swatchBtn.click();

      expect(triggerItem.getElement()?.hasAttribute(DATA_ATTR.popoverItemActive)).toBe(false);
    });
  });

  describe('results announcer', () => {
    it('announces the result count via the searchResults template when filtering', () => {
      const popover = createPopover({
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
          { title: 'Alpine', name: 'alpine', onActivate: vi.fn() },
          { title: 'Beta', name: 'beta', onActivate: vi.fn() },
        ],
        messages: { searchResults: '{count} results', nothingFound: 'Nothing found' },
      });

      const announcer = popover.getElement().querySelector<HTMLElement>('[data-blok-testid="popover-results-announcer"]');

      popover.filterItems('alp');

      expect(announcer?.textContent).toBe('2 results');
    });

    it('announces the nothing-found message when no items match', () => {
      const popover = createPopover({
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
        ],
        messages: { searchResults: '{count} results', nothingFound: 'Nothing found' },
      });

      const announcer = popover.getElement().querySelector<HTMLElement>('[data-blok-testid="popover-results-announcer"]');

      popover.filterItems('zzz');

      expect(announcer?.textContent).toBe('Nothing found');
    });

    it('clears the announcer when the query is emptied', () => {
      const popover = createPopover({
        items: [
          { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
        ],
        messages: { searchResults: '{count} results', nothingFound: 'Nothing found' },
      });

      const announcer = popover.getElement().querySelector<HTMLElement>('[data-blok-testid="popover-results-announcer"]');

      popover.filterItems('alp');
      popover.filterItems('');

      expect(announcer?.textContent).toBe('');
    });
  });

  describe('setActiveDescendantHost', () => {
    it('forwards the host to the flipper', () => {
      const popover = createPopover();
      const flipper = getMockFlipper();
      const host = document.createElement('div');

      popover.setActiveDescendantHost(host);

      expect(flipper.setActiveDescendantHost).toHaveBeenCalledWith(host);
    });
  });

  describe('resolved side/align stamping (H2)', () => {
    it('stamps data-side and data-align on the popover element when shown with a trigger', () => {
      const trigger = document.createElement('button');

      document.body.appendChild(trigger);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 200, width: 150, height: 40 })
      );

      const popover = createPopover({ trigger });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 100, width: 200 });

      popover.show();

      // Space below → side bottom, left-aligned → align start
      expect(popover.getElement().dataset.side).toBe('bottom');
      expect(popover.getElement().dataset.align).toBe('start');

      trigger.remove();
    });

    it('stamps data-side=top when the popover flips above the trigger', () => {
      const trigger = document.createElement('button');

      document.body.appendChild(trigger);

      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 500, bottom: 540, left: 50, right: 200, width: 150, height: 40 })
      );

      const popover = createPopover({ trigger });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 300, width: 200 });

      const originalInnerHeight = window.innerHeight;

      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600, writable: true });

      try {
        popover.show();
        expect(popover.getElement().dataset.side).toBe('top');
      } finally {
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight, writable: true });
        trigger.remove();
      }
    });
  });

  describe('position tracking (H2)', () => {
    it('re-positions the popover when the page scrolls while it is open', () => {
      const trigger = document.createElement('button');

      document.body.appendChild(trigger);

      const rectSpy = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 200, width: 150, height: 40 })
      );

      const popover = createPopover({ trigger });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 100, width: 200 });

      popover.show();

      expect(popover.getElement().style.top).toBe(`${148 + window.scrollY}px`);

      // Trigger moves (as it would when the page scrolls under a fixed anchor)
      rectSpy.mockReturnValue(
        createRect({ top: 300, bottom: 340, left: 50, right: 200, width: 150, height: 40 })
      );

      window.dispatchEvent(new Event('scroll'));

      expect(popover.getElement().style.top).toBe(`${348 + window.scrollY}px`);

      trigger.remove();
    });

    it('stops re-positioning after the popover is hidden', () => {
      const trigger = document.createElement('button');

      document.body.appendChild(trigger);

      const rectSpy = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
        createRect({ top: 100, bottom: 140, left: 50, right: 200, width: 150, height: 40 })
      );

      const popover = createPopover({ trigger });
      const instance = popover as unknown as PopoverDesktopInternal;

      vi.spyOn(instance, 'size', 'get').mockReturnValue({ height: 100, width: 200 });

      popover.show();
      popover.hide();

      const topAfterHide = popover.getElement().style.top;

      rectSpy.mockReturnValue(
        createRect({ top: 300, bottom: 340, left: 50, right: 200, width: 150, height: 40 })
      );

      window.dispatchEvent(new Event('scroll'));

      // hide() cleared inline top; a stray scroll must not re-apply a position
      expect(popover.getElement().style.top).toBe(topAfterHide);

      trigger.remove();
    });
  });

  describe('nested popover pixel positioning (H2)', () => {
    it('positions the nested submenu with explicit pixel left (no nesting-level CSS calc)', () => {
      const popover = createPopover({
        items: [
          {
            title: 'Parent',
            name: 'parent',
            children: {
              items: [
                { title: 'Child', name: 'child', onActivate: vi.fn() },
              ],
            },
          },
        ],
      });
      const instance = popover as unknown as PopoverDesktopInternal;
      const parentItem = instance.items.find(
        (item: PopoverItemDefault | PopoverItemSeparator): item is PopoverItemDefault =>
          item instanceof PopoverItemDefault && item.hasChildren
      );

      expect(parentItem).toBeDefined();

      if (!parentItem) {
        return;
      }

      instance.nestedPopoverTriggerItem = parentItem;
      instance.showNestedPopoverForItem(parentItem);

      const nested = instance.nestedPopover;

      expect(nested).toBeInstanceOf(PopoverDesktop);

      const actualPopoverEl = nested?.getElement();
      const nestedContainer = nested
        ?.getMountElement()
        .querySelector<HTMLElement>(`[${DATA_ATTR.popoverContainer}]`);

      expect(nestedContainer).not.toBeNull();

      // Left is an explicit pixel value, not a nesting-level CSS-var calc string
      const leftValue = nestedContainer?.style.left ?? '';

      expect(leftValue).toMatch(/px$/);
      expect(leftValue).not.toContain('calc');
      expect(actualPopoverEl?.style.getPropertyValue(CSSVariables.PopoverLeft)).not.toContain('nesting-level');

      // resolved side is stamped for CSS/animation
      expect(actualPopoverEl?.dataset.side === 'left' || actualPopoverEl?.dataset.side === 'right').toBe(true);
    });
  });

  describe('scroll activity marker', () => {
    it('stamps data-blok-scrolling on the items container while it is being scrolled', () => {
      const popover = createPopover() as PopoverDesktopInternal;
      const items = popover.nodes.items;

      expect(items.hasAttribute('data-blok-scrolling')).toBe(false);

      items.dispatchEvent(new Event('scroll'));

      expect(items.hasAttribute('data-blok-scrolling')).toBe(true);
    });

    it('removes data-blok-scrolling shortly after scrolling stops', () => {
      vi.useFakeTimers();

      const popover = createPopover() as PopoverDesktopInternal;
      const items = popover.nodes.items;

      items.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(200);

      // Still scrolling — the timeout restarts on every scroll event.
      items.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(200);
      expect(items.hasAttribute('data-blok-scrolling')).toBe(true);

      vi.advanceTimersByTime(2000);
      expect(items.hasAttribute('data-blok-scrolling')).toBe(false);
    });

    it('clears the pending removal timeout on destroy', () => {
      vi.useFakeTimers();

      const popover = createPopover() as PopoverDesktopInternal;
      const items = popover.nodes.items;

      items.dispatchEvent(new Event('scroll'));
      popover.destroy();

      expect(() => vi.advanceTimersByTime(2000)).not.toThrow();
    });
  });
});
