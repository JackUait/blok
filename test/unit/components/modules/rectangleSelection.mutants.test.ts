import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type { BlokEventMap } from '../../../../src/components/events';
import { RectangleSelection } from '../../../../src/components/modules/rectangleSelection';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import { noteStructureChange, registerBlockArray } from '../../../../src/components/utils/block-structure';
import type { Block as BlockType } from '../../../../src/components/block';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';

vi.mock('../../../../src/components/utils/announcer', () => ({
  announce: vi.fn(),
}));

/**
 * Client-space geometry. Every rect in this file is written out in full: a
 * fixture where the editor sits at the origin, every row has the same height
 * and nothing is scrolled makes `- scrollLeft` read identically to
 * `+ scrollLeft` and collapses every nearest-edge test onto one answer.
 */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Page scroll used by the default fixture. Non-zero on BOTH axes on purpose. */
const SCROLL_X = 40;
const SCROLL_Y = 60;

/** The overlay container is deliberately NOT at the viewport origin. */
const OVERLAY_ORIGIN: Box = { left: 24, top: 18, right: 1224, bottom: 818 };

const REDACTOR: Box = { left: 200, top: 100, right: 1000, bottom: 900 };
const CONTENT: Box = { left: 300, top: 100, right: 900, bottom: 900 };

/** Stubbed viewport height: jsdom reports 0, which puts every drag in the bottom scroll zone. */
const VIEWPORT_HEIGHT = 800;

/** Default rows, with three DIFFERENT heights so a row index cannot be guessed from one offset. */
const B0: Box = { left: 300, top: 120, right: 900, bottom: 180 };
const B1: Box = { left: 300, top: 200, right: 900, bottom: 300 };
const B2: Box = { left: 300, top: 320, right: 900, bottom: 350 };

/** The window cannot scroll past this, so a bottom-zone auto-scroll never runs out of page. */
const MAX_SCROLL_Y = 100000;

const boxToRect = (box: Box): DOMRect => new DOMRect(box.left, box.top, box.right - box.left, box.bottom - box.top);

/** `shiftY` lets a rect follow the page scroll; it reads 0 unless a harness opts in. */
const stubRect = (element: HTMLElement, box: Box, shiftY: () => number = () => 0): void => {
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: (): DOMRect => boxToRect({ ...box,
      top: box.top - shiftY(),
      bottom: box.bottom - shiftY() }),
  });
};

/**
 * Distance an auto-scroll moved, summed over the scrollBy calls it made.
 * The band is 7.25% of the scroll area (58px of the 800px viewport). The
 * harness fakes `Date`, and a re-queued setTimeout(0) ticks once per fake ms;
 * 40px in from the edge of 800 that is 0.79 px per ms, 15px in 20 ms.
 */
const titleOf = (box: Box, regions: HitRegion[]): HTMLElement => {
  const title = document.createElement('h1');

  stubRect(title, box);
  document.body.appendChild(title);
  regions.push({ box, element: title });

  return title;
};

const scrolled = (scrollBy: Mock<(options: ScrollToOptions) => void>): number => scrollBy.mock.calls
  .reduce((sum, [ options ]) => sum + (options.top ?? 0), 0);

interface HitRegion {
  box: Box;
  element: Element;
}

/**
 * Registered bottom-to-top; the hit test answers topmost-first, like a real
 * `elementFromPoint`. Filled by each harness and drained in afterEach.
 */
let hitRegions: HitRegion[] = [];

const hitTest = (x: number, y: number): Element[] => hitRegions
  .filter((region) => x >= region.box.left && x <= region.box.right && y >= region.box.top && y <= region.box.bottom)
  .map((region) => region.element)
  .reverse();

interface SlotSpec {
  box: Box;
  kind?: 'plain' | 'childToolbar' | 'cell';
  /** Puts the slot inside an extra [data-blok-element] so it belongs to a DESCENDANT block. */
  insideDescendant?: boolean;
  /** An extra [data-blok-element] placed in the slot BEFORE any child holder. */
  firstChild?: Box;
}

interface BlockSpec {
  id: string;
  parentId?: string | null;
  name?: string;
  holder: Box;
  content?: Box | null;
  ownsChildren?: boolean;
  isUnit?: boolean;
  slot?: SlotSpec;
  /** Mount into the parent's holder rather than its nested-blocks slot. */
  mountInParentHolder?: boolean;
  /** Mount at the editor root even though the model gives this block a parent. */
  mountRoot?: boolean;
}

interface TestBlock {
  id: string;
  name: string;
  parentId: string | null;
  holder: HTMLElement;
  selected: boolean;
  tool: { ownsChildren: boolean };
  isUnit: boolean;
  slotElement: HTMLElement | null;
}

interface BlockSelectionMock {
  allBlocksSelected: boolean;
  selectBlockByIndex: Mock<(index: number) => void>;
  unSelectBlockByIndex: Mock<(index: number) => void>;
  disableNavigationMode: Mock<() => void>;
  readonly selectedBlocks: BlockType[];
}

interface BlockManagerMock {
  blocks: BlockType[];
  getBlockById: Mock<(id: string | null) => BlockType | undefined>;
  /** No block here declares `selectsOnClick`, so a press selects nothing by itself. */
  getBlockByChildNode: Mock<(node: Node) => BlockType | undefined>;
  isSelectionUnit: Mock<(block: BlockType) => boolean>;
  getBlockDepth: Mock<(block: BlockType) => number>;
}

interface ToolbarMock {
  close: Mock<() => void>;
  moveAndOpenForMultipleBlocks: Mock<() => void>;
}

interface HarnessOptions {
  blocks?: BlockSpec[];
  /** Backdrop hit region standing in for the editor's empty space. `null` registers none. */
  backdrop?: Box | null;
  /** Whole-page hit region below everything else. */
  pageBackdrop?: boolean;
  /** Where getScrollTop/getScrollLeft must read the offset from. */
  scrollSource?: 'window' | 'documentElement';
  scrollX?: number;
  scrollY?: number;
  /** Skip prepare() so a test can watch the bindings being installed. */
  autoPrepare?: boolean;
  /** The redactor and every block move up as the page scrolls down, like real content. */
  scrollTracksContent?: boolean;
  /** Makes the editor's holder an overflow box with this client rect. */
  scroller?: Box;
  /** A page title above the redactor, with this client rect. */
  title?: Box;
}

interface Harness {
  rect: RectangleSelection;
  prepare: () => void;
  blocks: TestBlock[];
  indexOf: (id: string) => number;
  blockManager: BlockManagerMock;
  blockSelection: BlockSelectionMock;
  toolbar: ToolbarMock;
  editor: HTMLElement;
  overlay: HTMLElement;
  overlayRectangle: HTMLElement;
  overlayContainer: HTMLElement;
  scroll: { x: number; y: number };
  scrollBy: Mock<(options: ScrollToOptions) => void>;
  /** The overflow box's own scrollBy; only installed with the `scroller` option. */
  scrollerScrollBy: Mock<(options: ScrollToOptions) => void>;
  holder: HTMLElement;
  register: (box: Box, element: Element) => void;
  mouseDownAt: (pageX: number, pageY: number, target?: Element) => void;
  /** A drag move: the main button is held unless `buttons` says otherwise. */
  moveTo: (pageX: number, pageY: number, buttons?: number) => void;
  releaseThrottle: () => void;
  /** Releases at the given page point, or at the last pointer position. */
  mouseUp: (pageX?: number, pageY?: number) => void;
  scrollWindow: () => void;
  contentEditable: HTMLElement;
  errors: string[];
}

const instances: RectangleSelection[] = [];
const cleanups: Array<() => void> = [];
let listenerErrors: string[] = [];

const defineOn = (target: Window, property: string, value: unknown): void => {
  const original = Object.getOwnPropertyDescriptor(target, property);

  Object.defineProperty(target, property, {
    configurable: true,
    writable: true,
    value,
  });
  cleanups.push(() => {
    if (original === undefined) {
      Reflect.deleteProperty(target, property);
    } else {
      Object.defineProperty(target, property, original);
    }
  });
};

/**
 * Stops a document part from answering, the way the harness stops `window.scrollY`.
 * `documentElement` and `body` are prototype accessors, so the restore deletes the
 * own property we install and lets the accessor show through again.
 */
const hideDocumentPart = (property: 'documentElement' | 'body'): void => {
  const original = Object.getOwnPropertyDescriptor(document, property);

  Object.defineProperty(document, property, {
    configurable: true,
    get: () => undefined,
  });
  cleanups.push(() => {
    if (original === undefined) {
      Reflect.deleteProperty(document, property);
    } else {
      Object.defineProperty(document, property, original);
    }
  });
};

const SLOT_MARKERS: Record<string, string> = {
  childToolbar: 'data-blok-child-toolbar',
  cell: 'data-blok-table-cell-blocks',
};

const buildSlot = (slot: SlotSpec, blockHolder: HTMLElement): HTMLElement => {
  const slotElement = document.createElement('div');
  const marker = SLOT_MARKERS[slot.kind ?? 'plain'];

  slotElement.setAttribute('data-blok-nested-blocks', '');
  if (marker !== undefined) {
    slotElement.setAttribute(marker, '');
  }
  stubRect(slotElement, slot.box);

  const mountPoint = slot.insideDescendant === true ? document.createElement('div') : blockHolder;

  if (mountPoint !== blockHolder) {
    mountPoint.setAttribute('data-blok-element', '');
    blockHolder.appendChild(mountPoint);
  }
  mountPoint.appendChild(slotElement);

  if (slot.firstChild !== undefined) {
    const firstChild = document.createElement('div');

    firstChild.setAttribute('data-blok-element', '');
    stubRect(firstChild, slot.firstChild);
    slotElement.appendChild(firstChild);
  }

  return slotElement;
};

const DEFAULT_BLOCKS: BlockSpec[] = [
  { id: 'b0', holder: B0 },
  { id: 'b1', holder: B1 },
  { id: 'b2', holder: B2 },
];

/** Lets the edge scroll run `count` frames. */
const frames = (count: number): void => Array.from({ length: count }).forEach(() => vi.advanceTimersToNextFrame());

const createHarness = (options: HarnessOptions = {}): Harness => {
  const specs = options.blocks ?? DEFAULT_BLOCKS;
  const scroll = {
    x: options.scrollX ?? SCROLL_X,
    y: options.scrollY ?? SCROLL_Y,
  };
  const scrollSource = options.scrollSource ?? 'window';

  if (scrollSource === 'window') {
    vi.spyOn(window, 'scrollX', 'get').mockImplementation(() => scroll.x);
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scroll.y);
  } else {
    /**
     * `typeof window.scrollY === 'number'` has to be FALSE for the
     * documentElement fallback to run at all.
     */
    defineOn(window, 'scrollX', undefined);
    defineOn(window, 'scrollY', undefined);
    vi.spyOn(document.documentElement, 'scrollLeft', 'get').mockImplementation(() => scroll.x);
    vi.spyOn(document.documentElement, 'scrollTop', 'get').mockImplementation(() => scroll.y);
  }

  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(VIEWPORT_HEIGHT);

  const scrollBy = vi.fn<(options: ScrollToOptions) => void>((options) => {
    scroll.y = Math.min(MAX_SCROLL_Y, Math.max(0, scroll.y + (options.top ?? 0)));
  });

  defineOn(window, 'scrollBy', scrollBy);

  const initialScrollY = scroll.y;
  const shiftY = (): number => options.scrollTracksContent === true ? scroll.y - initialScrollY : 0;

  const holder = document.createElement('div');
  const editor = document.createElement('div');
  const scrollerScrollBy = vi.fn<(options: ScrollToOptions) => void>((scrollOptions) => {
    holder.scrollTop = Math.max(0, holder.scrollTop + (scrollOptions.top ?? 0));
  });

  if (options.scroller !== undefined) {
    holder.style.overflowY = 'auto';
    Object.defineProperty(holder, 'scrollHeight', { configurable: true,
      value: 5000 });
    Object.defineProperty(holder, 'clientHeight', { configurable: true,
      value: 500 });
    Object.defineProperty(holder, 'scrollTop', { configurable: true,
      writable: true,
      value: 1000 });
    Object.defineProperty(holder, 'scrollBy', { configurable: true,
      value: scrollerScrollBy });
    stubRect(holder, options.scroller);
  }

  editor.setAttribute('data-blok-editor', '');
  editor.setAttribute('data-blok-redactor', '');
  stubRect(editor, REDACTOR, shiftY);
  holder.appendChild(editor);
  document.body.appendChild(holder);

  const contentEditable = document.createElement('div');

  contentEditable.setAttribute('contenteditable', 'true');
  document.body.appendChild(contentEditable);

  const pageElement = document.createElement('div');

  document.body.appendChild(pageElement);

  if (options.pageBackdrop !== false) {
    hitRegions.push({ box: { left: -2000, top: -2000, right: 4000, bottom: 4000 },
      element: pageElement });
  }

  const backdropBox = options.backdrop === undefined ? REDACTOR : options.backdrop;

  if (backdropBox !== null) {
    const backdrop = document.createElement('div');

    editor.appendChild(backdrop);
    hitRegions.push({ box: backdropBox,
      element: backdrop });
  }

  const blocks: TestBlock[] = [];
  const holderById = new Map<string, HTMLElement>();
  const slotById = new Map<string, HTMLElement>();

  for (const spec of specs) {
    const blockHolder = document.createElement('div');

    blockHolder.setAttribute('data-blok-element', '');
    stubRect(blockHolder, spec.holder, shiftY);

    const contentBox = spec.content === undefined ? spec.holder : spec.content;

    if (contentBox !== null) {
      const contentElement = document.createElement('div');

      contentElement.setAttribute('data-blok-element-content', '');
      stubRect(contentElement, contentBox, shiftY);
      blockHolder.appendChild(contentElement);
      hitRegions.push({ box: contentBox,
        element: contentElement });
    }

    const slotElement = spec.slot === undefined ? null : buildSlot(spec.slot, blockHolder);

    if (slotElement !== null) {
      slotById.set(spec.id, slotElement);
    }

    holderById.set(spec.id, blockHolder);
    blocks.push({
      id: spec.id,
      name: spec.name ?? 'paragraph',
      parentId: spec.parentId ?? null,
      holder: blockHolder,
      selected: false,
      tool: { ownsChildren: spec.ownsChildren ?? false },
      isUnit: spec.isUnit ?? true,
      slotElement,
    });
  }

  for (const spec of specs) {
    const blockHolder = holderById.get(spec.id);
    const parentId = spec.parentId ?? null;

    if (blockHolder === undefined) {
      continue;
    }

    const parentHolder = parentId === null ? undefined : holderById.get(parentId);
    const parentSlot = parentId === null ? undefined : slotById.get(parentId);
    const nested = spec.mountInParentHolder === true ? parentHolder : parentSlot ?? parentHolder;
    const mountPoint = parentId === null || spec.mountRoot === true ? editor : nested ?? editor;

    mountPoint.appendChild(blockHolder);
  }

  const asBlocks = blocks.map((block) => block as unknown as BlockType);
  const byId = (id: string | null): TestBlock | undefined => blocks.find((block) => block.id === id);
  const indexOf = (id: string): number => blocks.findIndex((block) => block.id === id);

  const blockSelection: BlockSelectionMock = {
    allBlocksSelected: false,
    selectBlockByIndex: vi.fn<(index: number) => void>((index) => {
      const block = blocks[index];

      if (block !== undefined) {
        block.selected = true;
      }
    }),
    unSelectBlockByIndex: vi.fn<(index: number) => void>((index) => {
      const block = blocks[index];

      if (block !== undefined) {
        block.selected = false;
      }
    }),
    disableNavigationMode: vi.fn<() => void>(),
    get selectedBlocks(): BlockType[] {
      return asBlocks.filter((_block, index) => blocks[index].selected);
    },
  };

  const blockManager: BlockManagerMock = {
    blocks: asBlocks,
    getBlockByChildNode: vi.fn<(node: Node) => BlockType | undefined>(() => undefined),
    getBlockById: vi.fn<(id: string | null) => BlockType | undefined>((id) => {
      const found = byId(id);

      return found === undefined ? undefined : found as unknown as BlockType;
    }),
    isSelectionUnit: vi.fn<(block: BlockType) => boolean>((block) =>
      (block as unknown as TestBlock).isUnit),
    getBlockDepth: vi.fn<(block: BlockType) => number>((block) => {
      const seen = new Set<string>();
      let cursor = block as unknown as TestBlock | undefined;
      let depth = 0;

      while (cursor !== undefined && cursor.parentId !== null && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        cursor = byId(cursor.parentId);
        depth += 1;
      }

      return depth;
    }),
  };

  const toolbar: ToolbarMock = {
    close: vi.fn<() => void>(),
    moveAndOpenForMultipleBlocks: vi.fn<() => void>(),
  };

  const rect = new RectangleSelection({
    config: {},
    eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
  });

  instances.push(rect);

  rect.state = {
    UI: {
      nodes: {
        holder,
        redactor: editor,
      },
      contentRect: boxToRect(CONTENT),
      disableHoverForCooldown: vi.fn(),
      resetBlockHoverState: vi.fn(),
    },
    PageTitle: options.title === undefined ? undefined : { titleElement: titleOf(options.title, hitRegions) },
    Toolbar: toolbar,
    InlineToolbar: { opened: false },
    BlockSelection: blockSelection,
    BlockManager: blockManager,
    I18n: {
      t: vi.fn((key: string) => key),
    },
  } as unknown as BlokModules;

  let overlay: HTMLElement = editor;
  let overlayRectangle: HTMLElement = editor;
  let overlayContainer: HTMLElement = editor;

  const prepare = (): void => {
    rect.prepare();

    const foundOverlay = editor.querySelector<HTMLElement>('[data-blok-testid="overlay"]');
    const foundRectangle = editor.querySelector<HTMLElement>('[data-blok-testid="overlay-rectangle"]');

    if (foundOverlay === null || foundRectangle === null) {
      throw new Error('harness: prepare() did not build the overlay');
    }

    overlay = foundOverlay;
    overlayRectangle = foundRectangle;

    const parent = foundRectangle.parentElement;

    if (parent === null) {
      throw new Error('harness: overlay rectangle has no container');
    }

    overlayContainer = parent;
    stubRect(overlayContainer, OVERLAY_ORIGIN);
  };

  if (options.autoPrepare !== false) {
    prepare();
  }

  const pointer = { clientX: 0, clientY: 0 };

  const pageEvent = (type: string, pageX: number, pageY: number, buttons: number): MouseEvent => {
    pointer.clientX = pageX - scroll.x;
    pointer.clientY = pageY - scroll.y;

    const event = new MouseEvent(type, {
      bubbles: true,
      button: 0,
      buttons,
      clientX: pointer.clientX,
      clientY: pointer.clientY,
    });

    Object.defineProperty(event, 'pageX', { value: pageX });
    Object.defineProperty(event, 'pageY', { value: pageY });

    return event;
  };

  return {
    rect,
    prepare,
    blocks,
    indexOf,
    blockManager,
    blockSelection,
    toolbar,
    editor,
    get overlay(): HTMLElement {
      return overlay;
    },
    get overlayRectangle(): HTMLElement {
      return overlayRectangle;
    },
    get overlayContainer(): HTMLElement {
      return overlayContainer;
    },
    scroll,
    scrollBy,
    scrollerScrollBy,
    holder,
    register: (box: Box, element: Element): void => {
      hitRegions.push({ box,
        element });
    },
    mouseDownAt: (pageX: number, pageY: number, target?: Element): void => {
      (target ?? pageElement).dispatchEvent(pageEvent('mousedown', pageX, pageY, 1));
    },
    moveTo: (pageX: number, pageY: number, buttons = 1): void => {
      document.body.dispatchEvent(pageEvent('mousemove', pageX, pageY, buttons));
    },
    releaseThrottle: (): void => {
      vi.advanceTimersByTime(20);
    },
    mouseUp: (pageX?: number, pageY?: number): void => {
      if (pageX !== undefined && pageY !== undefined) {
        pointer.clientX = pageX - scroll.x;
        pointer.clientY = pageY - scroll.y;
      }
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true,
        clientX: pointer.clientX,
        clientY: pointer.clientY }));
    },
    /** The viewport's scroll event fires at the document, not the window. */
    scrollWindow: (): void => {
      document.dispatchEvent(new Event('scroll'));
    },
    contentEditable,
    errors: listenerErrors,
  };
};

const recordError = (event: Event): void => {
  listenerErrors.push(String((event as ErrorEvent).message));
};

/** A non-collapsed selection in `host`: a press on it is a drag from selected text. */
const selectTextIn = (host: HTMLElement): void => {
  host.replaceChildren(document.createTextNode('Selected words'));
  const range = document.createRange();

  range.selectNodeContents(host);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
};

describe('RectangleSelection — surviving mutants', () => {
  beforeAll(() => {
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      writable: true,
      value: (x: number, y: number): Element | null => hitTest(x, y)[0] ?? null,
    });
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      writable: true,
      value: (x: number, y: number): Element[] => hitTest(x, y),
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    hitRegions = [];
    listenerErrors = [];
    window.addEventListener('error', recordError);
  });

  afterEach(() => {
    const errors = [ ...listenerErrors ];

    window.removeEventListener('error', recordError);

    for (const instance of instances.splice(0)) {
      instance.cancelActiveSelection();
    }
    for (const restore of cleanups.splice(0)) {
      restore();
    }

    hitRegions = [];
    vi.useRealTimers();
    vi.restoreAllMocks();

    /**
     * jsdom swallows a throw raised inside a dispatched listener, so a mutant
     * whose only symptom is that throw would otherwise pass. The swap drops
     * every body-bound listener the previous instance installed.
     */
    const freshBody = document.createElement('body');

    document.documentElement.replaceChild(freshBody, document.body);

    expect(errors).toEqual([]);
  });

  describe('deprecated CSS map', () => {
    it('exposes every legacy key as an empty string', () => {
      expect(RectangleSelection.CSS).toStrictEqual({
        overlay: '',
        overlayContainer: '',
        rect: '',
        topScrollZone: '',
        bottomScrollZone: '',
      });
    });
  });

  describe('initial state', () => {
    it('is neither active nor holding a mouse button before anything happens', () => {
      const h = createHarness();

      expect(h.rect.isRectActivated()).toBe(false);
      expect(h.rect.isMouseDownWithinBounds).toBe(false);
    });

    it('leaves the overlay untouched when a cancel arrives with no gesture in flight', () => {
      const h = createHarness();

      // The rectangle starts hidden, so a sentinel shows whether cancel wrote to it.
      h.overlayRectangle.style.display = 'contents';
      h.rect.cancelActiveSelection();

      expect(h.overlayRectangle.style.display).toBe('contents');
    });

    it('resets a selection built before prepare() without touching a missing overlay', () => {
      const bare = new RectangleSelection({
        config: {},
        eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
      });

      expect(() => bare.endSelection()).not.toThrow();
    });
  });

  describe('overlay markup', () => {
    it('builds the three overlay layers with their full class lists and marker attributes', () => {
      const h = createHarness();

      expect([ ...h.overlay.classList ]).toEqual([
        'fixed',
        'inset-0',
        'z-overlay',
        'pointer-events-none',
        'overflow-hidden',
      ]);
      expect([ ...h.overlayContainer.classList ]).toEqual([
        'relative',
        'pointer-events-auto',
        'z-0',
      ]);
      expect([ ...h.overlayRectangle.classList ]).toEqual([
        'absolute',
        'pointer-events-none',
        'bg-blue-fill-selection-overlay',
        'border',
        'border-transparent',
      ]);

      expect(h.overlay.getAttribute('data-blok-overlay')).toBe('');
      expect(h.overlay.getAttribute('aria-hidden')).toBe('true');
      expect(h.overlayContainer.getAttribute('data-blok-overlay-container')).toBe('');
      expect(h.overlayRectangle.getAttribute('data-blok-overlay-rectangle')).toBe('');
    });

    it('refuses to prepare when the holder has no editor element, naming what is missing', () => {
      const rect = new RectangleSelection({
        config: {},
        eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
      });

      instances.push(rect);

      const holder = document.createElement('div');

      document.body.appendChild(holder);

      rect.state = {
        UI: { nodes: { holder } },
      } as unknown as BlokModules;

      expect(() => rect.prepare()).toThrow('RectangleSelection: blok wrapper not found');
    });
  });

  describe('event bindings', () => {
    it('binds each gesture event on its own target with its own listener options', () => {
      const h = createHarness({ autoPrepare: false });
      const onBody = vi.spyOn(document.body, 'addEventListener');
      const onDocument = vi.spyOn(document, 'addEventListener');
      const onWindow = vi.spyOn(window, 'addEventListener');

      h.prepare();

      expect(onBody).toHaveBeenCalledWith('mousedown', expect.any(Function), false);
      expect(onBody).toHaveBeenCalledWith('mousemove', expect.any(Function), { passive: true });
      expect(onDocument).toHaveBeenCalledWith('scroll', expect.any(Function), { capture: true,
        passive: true });
      expect(onDocument).toHaveBeenCalledWith('mouseup', expect.any(Function), false);
      expect(onWindow).not.toHaveBeenCalledWith('scroll', expect.anything(), expect.anything());
    });

    it('arms the lasso from a real mousedown in the editor gutter', () => {
      const h = createHarness();

      h.mouseDownAt(250, 500);

      expect(h.rect.isRectActivated()).toBe(true);
    });

    it('keeps the gesture when the pointer leaves the document body', () => {
      const h = createHarness();

      h.mouseDownAt(250, 500);
      document.body.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));

      expect(h.rect.isRectActivated()).toBe(true);
    });

    it('ends the gesture on a move whose main button is already up', () => {
      const h = createHarness();

      h.rect.startSelection(250, 280);
      h.moveTo(940, 320);
      h.releaseThrottle();
      h.blockSelection.selectBlockByIndex.mockClear();
      h.moveTo(940, 400, 0);

      expect(h.rect.isRectActivated()).toBe(false);
      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
      expect(h.overlayRectangle.style.display).toBe('none');
    });

    it('ends the gesture when only a non-main button is still held', () => {
      const h = createHarness();

      h.rect.startSelection(250, 280);
      h.moveTo(940, 320, 2);

      expect(h.rect.isRectActivated()).toBe(false);
    });

    it('keeps dragging while the main button is held together with another', () => {
      const h = createHarness();

      h.rect.startSelection(250, 280);
      h.moveTo(940, 400, 3);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ], [ 2 ] ]);
    });

    it('takes the release point as the band final corner', () => {
      const h = createHarness();

      h.rect.startSelection(250, 180);
      h.moveTo(940, 220);
      h.releaseThrottle();
      h.blockSelection.selectBlockByIndex.mockClear();
      h.mouseUp(940, 400);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ], [ 2 ] ]);
      expect(h.toolbar.moveAndOpenForMultipleBlocks).toHaveBeenCalledTimes(1);
    });

    it('selects nothing for a press and release with no move between them', () => {
      const h = createHarness();

      h.mouseDownAt(250, 280);
      h.mouseUp();

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });

    it('drops the gesture on mouseup anywhere in the document', () => {
      const h = createHarness();

      h.mouseDownAt(250, 500);
      h.mouseUp();

      expect(h.rect.isRectActivated()).toBe(false);
    });
  });

  describe('startSelection — where a lasso may begin', () => {
    it('arms in the gap between the page title and the first block, as in Notion', () => {
      const h = createHarness({ title: { left: 300, top: 20, right: 900, bottom: 70 } });

      // Viewport y 85: under the title, above the redactor (top 100).
      h.rect.startSelection(250 + SCROLL_X, 85 + SCROLL_Y);

      expect(h.rect.isRectActivated()).toBe(true);
    });

    it('arms beside the page title, in the page margin', () => {
      const h = createHarness({ title: { left: 300, top: 20, right: 900, bottom: 100 } });

      h.rect.startSelection(950 + SCROLL_X, 90 + SCROLL_Y);

      expect(h.rect.isRectActivated()).toBe(true);
    });

    it('does not arm on the page title itself', () => {
      const h = createHarness({ title: { left: 300, top: 20, right: 900, bottom: 70 } });

      h.rect.startSelection(400 + SCROLL_X, 50 + SCROLL_Y);

      expect(h.rect.isRectActivated()).toBe(false);
    });

    it('does not arm above the redactor when there is no page title', () => {
      const h = createHarness();

      h.rect.startSelection(250 + SCROLL_X, 85 + SCROLL_Y);

      expect(h.rect.isRectActivated()).toBe(false);
    });

    it('subtracts the page scroll before testing the editor vertical bounds', () => {
      const h = createHarness();

      h.rect.startSelection(250, 900);

      expect(h.rect.isRectActivated()).toBe(true);
    });

    it('arms on the editor top edge exactly', () => {
      const h = createHarness();

      h.rect.startSelection(250, 160);

      expect(h.rect.isRectActivated()).toBe(true);
    });

    it('arms on the editor bottom edge exactly', () => {
      const h = createHarness();

      h.rect.startSelection(250, 960);

      expect(h.rect.isRectActivated()).toBe(true);
    });

    it('hit-tests the down point in viewport space, not page space', () => {
      const h = createHarness();

      /**
       * pageX 290 is the gutter once the 40px horizontal scroll is removed;
       * adding it instead lands on the row content, which refuses to lasso.
       */
      h.rect.startSelection(290, 300);

      expect(h.rect.isRectActivated()).toBe(true);
    });

    it('stops when nothing at all sits under the down point', () => {
      const h = createHarness({
        pageBackdrop: false,
        backdrop: { left: 200,
          top: 400,
          right: 280,
          bottom: 480 },
      });

      expect(() => h.rect.startSelection(90, 500)).not.toThrow();
      expect(h.rect.isRectActivated()).toBe(false);
    });
  });

  describe('startSelection — deferring the toolbar close', () => {
    const firstMoveCloses = (h: Harness): number => {
      h.moveTo(660, 520);

      return h.toolbar.close.mock.calls.length;
    };

    it('closes once for the schedule and once for the drag, then once per later move', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);

      expect(firstMoveCloses(h)).toBe(2);

      h.releaseThrottle();
      h.moveTo(680, 540);

      expect(h.toolbar.close).toHaveBeenCalledTimes(3);
    });

    it('does not schedule a close for a drag started in the left page margin', () => {
      const h = createHarness();

      h.rect.startSelection(250, 500);

      expect(firstMoveCloses(h)).toBe(1);
    });

    it('does not schedule a close for a drag started in the right page margin', () => {
      const h = createHarness();

      h.rect.startSelection(990, 500);

      expect(firstMoveCloses(h)).toBe(1);
    });

    it('schedules a close on the content column left edge exactly', () => {
      const h = createHarness();

      h.rect.startSelection(340, 500);

      expect(firstMoveCloses(h)).toBe(2);
    });

    it('schedules a close on the content column right edge exactly', () => {
      const h = createHarness();

      h.rect.startSelection(940, 500);

      expect(firstMoveCloses(h)).toBe(2);
    });

    it('removes the horizontal scroll before testing the content column', () => {
      const h = createHarness();

      /** pageX 900 is inside the column at scrollX 40 and outside it at -40. */
      h.rect.startSelection(900, 500);

      expect(firstMoveCloses(h)).toBe(2);
    });
  });

  describe('startSelection — toolbar mousedowns over nested content', () => {
    const TOOLBAR_BOX: Box = { left: 210,
      top: 200,
      right: 290,
      bottom: 300 };

    const buildToolbar = (h: Harness, withNestedBlocks: boolean): void => {
      if (withNestedBlocks) {
        const nested = document.createElement('div');

        nested.setAttribute('data-blok-nested-blocks', '');
        document.body.appendChild(nested);
        h.register(TOOLBAR_BOX, nested);
      }

      const toolbarElement = document.createElement('div');
      const toolbarChild = document.createElement('div');

      toolbarElement.setAttribute('data-blok-toolbar', '');
      toolbarElement.appendChild(toolbarChild);
      document.body.appendChild(toolbarElement);
      h.register(TOOLBAR_BOX, toolbarChild);
    };

    it('refuses the lasso when a nested-blocks container sits under the toolbar', () => {
      const h = createHarness();

      buildToolbar(h, true);
      h.rect.startSelection(290, 300);

      expect(h.rect.isRectActivated()).toBe(false);
    });

    it('still lassos from a toolbar that hovers the page margin', () => {
      const h = createHarness();

      buildToolbar(h, false);
      h.rect.startSelection(290, 300);

      expect(h.rect.isRectActivated()).toBe(true);
    });
  });

  describe('a press in text released outside the window', () => {
    it('stops closing the toolbar once a move shows the button is up', () => {
      const h = createHarness();

      h.mouseDownAt(640, 500, h.contentEditable);
      h.moveTo(660, 520);
      h.releaseThrottle();

      /** The button came up outside the window: no mouseup reached the page. */
      h.moveTo(680, 540, 0);
      h.releaseThrottle();
      h.toolbar.close.mockClear();
      h.moveTo(700, 560, 0);

      expect(h.toolbar.close).not.toHaveBeenCalled();
      expect(h.rect.isMouseDownWithinBounds).toBe(false);
    });
  });

  describe('endSelection', () => {
    it('forgets that the mouse went down inside the content bounds', () => {
      const h = createHarness();

      selectTextIn(h.contentEditable);
      h.mouseDownAt(640, 500, h.contentEditable);

      expect(h.rect.isMouseDownWithinBounds).toBe(true);

      h.rect.endSelection();

      expect(h.rect.isMouseDownWithinBounds).toBe(false);
    });

    it('cancels a toolbar close that was scheduled but never dragged', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);
      h.rect.endSelection();
      h.moveTo(660, 520);

      expect(h.toolbar.close).not.toHaveBeenCalled();
    });

    it('empties the selected stack so the next drag deselects nothing', () => {
      const h = createHarness();

      h.rect.startSelection(250, 280);
      h.moveTo(940, 320);
      h.mouseUp();

      h.blockSelection.unSelectBlockByIndex.mockClear();
      h.releaseThrottle();

      /** Shift keeps startSelection from clearing the stack a second time. */
      h.rect.startSelection(250, 280, true);
      h.moveTo(940, 320);

      expect(h.blockSelection.unSelectBlockByIndex).not.toHaveBeenCalled();
    });
  });

  describe('cancelActiveSelection', () => {
    it('cancels a drag that is armed but has not moved', () => {
      const h = createHarness();

      h.rect.startSelection(250, 500);

      expect(h.rect.isRectActivated()).toBe(true);

      h.rect.cancelActiveSelection();

      expect(h.rect.isRectActivated()).toBe(false);
    });

    it('cancels a drag that is already painting a rectangle', () => {
      const h = createHarness();

      h.rect.startSelection(250, 500);
      h.moveTo(400, 520);

      h.rect.cancelActiveSelection();

      expect(h.rect.isRectActivated()).toBe(false);
    });
  });

  describe('mousedown that starts in editable text', () => {
    it('never arms the lasso', () => {
      const h = createHarness();

      h.mouseDownAt(250, 500, h.contentEditable);

      expect(h.rect.isRectActivated()).toBe(false);
    });

    it('records a press on selected text inside the content column', () => {
      const h = createHarness();

      selectTextIn(h.contentEditable);
      h.mouseDownAt(640, 500, h.contentEditable);

      expect(h.rect.isMouseDownWithinBounds).toBe(true);
    });

    it('removes the horizontal scroll before the content-column test', () => {
      const h = createHarness();

      selectTextIn(h.contentEditable);
      h.mouseDownAt(900, 500, h.contentEditable);

      expect(h.rect.isMouseDownWithinBounds).toBe(true);
    });

    it('ignores a press in the left page margin', () => {
      const h = createHarness();

      h.mouseDownAt(250, 500, h.contentEditable);

      expect(h.rect.isMouseDownWithinBounds).toBe(false);
    });

    it('ignores a press in the right page margin', () => {
      const h = createHarness();

      h.mouseDownAt(990, 500, h.contentEditable);

      expect(h.rect.isMouseDownWithinBounds).toBe(false);
    });

    it('records a press on the content column left edge exactly', () => {
      const h = createHarness();

      selectTextIn(h.contentEditable);
      h.mouseDownAt(340, 500, h.contentEditable);

      expect(h.rect.isMouseDownWithinBounds).toBe(true);
    });

    it('records a press on the content column right edge exactly', () => {
      const h = createHarness();

      selectTextIn(h.contentEditable);
      h.mouseDownAt(940, 500, h.contentEditable);

      expect(h.rect.isMouseDownWithinBounds).toBe(true);
    });

    it('closes the toolbar on the first drag from selected text (its menu stays open), as Notion', () => {
      const h = createHarness();

      selectTextIn(h.contentEditable);
      h.mouseDownAt(640, 500, h.contentEditable);
      h.moveTo(660, 520);

      expect(h.toolbar.close).toHaveBeenCalledTimes(1);
    });

    // r5-notion.md §5A: a plain press-drag from text lets the + and ⋮⋮ follow the block under the pointer.
    it('keeps the toolbar and its hover during a plain text drag with nothing selected, as Notion', () => {
      const h = createHarness();

      window.getSelection()?.removeAllRanges();
      h.mouseDownAt(640, 500, h.contentEditable);
      h.moveTo(660, 520);

      expect(h.toolbar.close).not.toHaveBeenCalled();
      expect(h.rect.isMouseDownWithinBounds).toBe(false);
    });

    it('keeps the toolbar and its hover during a drag from a table cell, as Notion', () => {
      const h = createHarness();
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell-blocks', '');
      document.body.appendChild(cell);
      cell.appendChild(h.contentEditable);

      h.mouseDownAt(640, 500, h.contentEditable);
      h.moveTo(660, 520);

      expect(h.toolbar.close).not.toHaveBeenCalled();
      expect(h.rect.isMouseDownWithinBounds).toBe(false);
    });
  });

  describe('mousemove with no button held', () => {
    it('closes nothing and paints nothing', () => {
      const h = createHarness();

      h.moveTo(660, 520, 0);

      expect(h.toolbar.close).not.toHaveBeenCalled();
      expect(h.rect.isRectActivated()).toBe(false);
    });
  });

  describe('scroll zones of the window', () => {
    it('scrolls up on the last pixel of the top scroll zone', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);
      // 57px under the top of the window.
      h.moveTo(660, 117);
      vi.advanceTimersByTime(100);

      expect(scrolled(h.scrollBy)).toBeLessThan(0);
    });

    it('does not scroll one pixel below the top scroll zone', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);
      h.moveTo(660, 118);
      vi.advanceTimersByTime(100);

      expect(h.scrollBy).not.toHaveBeenCalled();
    });

    it('scrolls down on the last pixel of the bottom scroll zone', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);
      // 57px over the bottom of the window.
      h.moveTo(660, 803);
      vi.advanceTimersByTime(100);

      expect(scrolled(h.scrollBy)).toBeGreaterThan(0);
    });

    it('does not scroll one pixel above the bottom scroll zone', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);
      h.moveTo(660, 802);
      vi.advanceTimersByTime(100);

      expect(h.scrollBy).not.toHaveBeenCalled();
    });

    it('keeps scrolling on its own timer while the pointer stays in the zone', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);
      h.moveTo(660, 100);

      // 0.79 px per ms, 16 ms a frame. The first frame only starts the clock.
      frames(2);
      expect(scrolled(h.scrollBy)).toBe(-12);

      frames(1);
      expect(scrolled(h.scrollBy)).toBe(-25);
    });

    it('speeds the running loop up at once on a move deeper into the band, with one loop', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);
      h.moveTo(660, 820);
      vi.advanceTimersByTime(100);

      /** Past the move throttle, so the move runs at once. 5px over the window bottom. */
      h.moveTo(660, 795 + h.scroll.y);

      const before = scrolled(h.scrollBy);

      frames(1);

      /** 2.54 px per ms 5px in, against 0.79 at 40px. */
      expect(scrolled(h.scrollBy) - before).toBeGreaterThanOrEqual(40);
      expect(vi.getTimerCount()).toBe(1);
    });

    it('stops once the page can scroll no further', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);
      h.moveTo(660, 100);

      /** Throws on the timer loop limit if the loop never ends. */
      vi.runAllTimers();

      expect(h.scroll.y).toBe(0);
      expect(vi.getTimerCount()).toBe(0);

      /** Only the first tick that found no movement may run with the page already at the top. */
      const page = { y: SCROLL_Y };
      const atTop = h.scrollBy.mock.calls.filter(([ options ]) => {
        const wasAtTop = page.y === 0;

        page.y = Math.max(0, page.y + (options.top ?? 0));

        return wasAtTop;
      });

      expect(atTop).toHaveLength(1);
    });

    it('starts again on the next move after a scroll that found the end', () => {
      const h = createHarness({ scrollY: 0 });

      h.rect.startSelection(640, 440);
      h.moveTo(660, 40);
      frames(3);

      /** One tick found the top and the loop ended. */
      expect(h.scrollBy).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);

      h.scroll.y = 30;
      h.moveTo(660, 70);
      frames(2);

      expect(h.scroll.y).toBe(18);
    });

    it('re-derives the band on each tick, since the anchor moves with the content', () => {
      const h = createHarness({ scrollTracksContent: true });

      h.rect.startSelection(640, 500);
      h.moveTo(700, 820);
      frames(2);

      /** 12 px scrolled: the anchor rose 12 px, the pointer did not move. */
      expect(scrolled(h.scrollBy)).toBe(12);
      expect(h.overlayRectangle.style.top).toBe('410px');
      expect(h.overlayRectangle.style.height).toBe('332px');
      expect(h.overlayRectangle.style.left).toBe('576px');
      expect(h.overlayRectangle.style.width).toBe('60px');
    });
  });

  describe('scroll zones of an overflow box', () => {
    const BOX: Box = { left: 150,
      top: 150,
      right: 1050,
      bottom: 650 };

    /* The box is 500 tall, so its band is 36.25px. */
    it('scrolls the box up on the last pixel of its top zone', () => {
      const h = createHarness({ scroller: BOX });

      h.rect.startSelection(640, 500);
      h.moveTo(660, 246);
      vi.advanceTimersByTime(100);

      expect(scrolled(h.scrollerScrollBy)).toBeLessThan(0);
      expect(h.scrollBy).not.toHaveBeenCalled();
    });

    it('does not scroll one pixel below the box top zone', () => {
      const h = createHarness({ scroller: BOX });

      h.rect.startSelection(640, 500);
      h.moveTo(660, 247);
      vi.advanceTimersByTime(100);

      expect(h.scrollerScrollBy).not.toHaveBeenCalled();
      expect(h.scrollBy).not.toHaveBeenCalled();
    });

    it('scrolls the box down on the last pixel of its bottom zone', () => {
      const h = createHarness({ scroller: BOX });

      h.rect.startSelection(640, 500);
      h.moveTo(660, 674);
      vi.advanceTimersByTime(100);

      expect(scrolled(h.scrollerScrollBy)).toBeGreaterThan(0);
      expect(h.scrollBy).not.toHaveBeenCalled();
    });

    it('does not scroll one pixel above the box bottom zone', () => {
      const h = createHarness({ scroller: BOX });

      h.rect.startSelection(640, 500);
      h.moveTo(660, 673);
      vi.advanceTimersByTime(100);

      expect(h.scrollerScrollBy).not.toHaveBeenCalled();
      expect(h.scrollBy).not.toHaveBeenCalled();
    });

    it('does not scroll while the pointer is above the box, as Notion over its top bar', () => {
      const h = createHarness({ scroller: BOX });

      h.rect.startSelection(640, 500);
      h.moveTo(660, 150);
      vi.advanceTimersByTime(100);

      expect(h.scrollerScrollBy).not.toHaveBeenCalled();
      expect(h.scrollBy).not.toHaveBeenCalled();
    });

    it('keeps scrolling the box, not the window, on its own timer', () => {
      const h = createHarness({ scroller: BOX });

      h.rect.startSelection(640, 500);
      h.moveTo(660, 690);

      frames(2);
      const first = scrolled(h.scrollerScrollBy);

      expect(first).toBeGreaterThan(0);

      frames(1);
      expect(Math.abs(scrolled(h.scrollerScrollBy) - 2 * first)).toBeLessThanOrEqual(1);
      expect(h.scrollBy).not.toHaveBeenCalled();
    });

    it('measures the zones on the part of a tall box the viewport shows', () => {
      const h = createHarness({ scroller: { left: 150,
        top: -100,
        right: 1050,
        bottom: 1200 } });

      h.rect.startSelection(640, 500);
      h.moveTo(660, 100);
      frames(2);

      expect(scrolled(h.scrollerScrollBy)).toBe(-12);

      h.rect.endSelection();
      h.releaseThrottle();
      h.scrollerScrollBy.mockClear();
      h.rect.startSelection(640, 500);
      h.moveTo(660, 820);
      frames(2);

      expect(scrolled(h.scrollerScrollBy)).toBe(12);
    });
  });

  describe('scrolling under a held band', () => {
    it('lets a page scroll alone bring the next row into the band', () => {
      const h = createHarness({ scrollTracksContent: true });

      h.rect.startSelection(250, 180);
      h.moveTo(940, 250);
      h.blockSelection.selectBlockByIndex.mockClear();

      h.scroll.y += 50;
      h.scrollWindow();

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });

    it('hears the scroll of an overflow box, whose scroll event does not bubble', () => {
      const h = createHarness({ scrollTracksContent: true });

      h.rect.startSelection(250, 180);
      h.moveTo(940, 250);
      h.blockSelection.selectBlockByIndex.mockClear();

      h.scroll.y += 50;
      h.holder.dispatchEvent(new Event('scroll', { bubbles: false }));

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });
  });

  describe('rectangle painting', () => {
    it('spans the whole drag box in container-local coordinates', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);
      h.moveTo(760, 620);

      expect(h.overlayRectangle.style.left).toBe('576px');
      expect(h.overlayRectangle.style.top).toBe('422px');
      expect(h.overlayRectangle.style.width).toBe('120px');
      expect(h.overlayRectangle.style.height).toBe('120px');
    });

    it('falls back to the viewport origin when the rectangle has no container', () => {
      const h = createHarness();

      h.overlayRectangle.remove();
      h.rect.startSelection(640, 500);
      h.moveTo(760, 620);

      expect(h.overlayRectangle.style.left).toBe('600px');
      expect(h.overlayRectangle.style.top).toBe('440px');
    });

    it('reads the scroll offset off the document element when the window reports none', () => {
      const h = createHarness({ scrollSource: 'documentElement',
        scrollX: 80,
        scrollY: 120 });

      h.rect.startSelection(640, 500);
      h.moveTo(700, 560);

      expect(h.overlayRectangle.style.left).toBe('536px');
      expect(h.overlayRectangle.style.top).toBe('362px');
      expect(h.overlayRectangle.style.width).toBe('60px');
      expect(h.overlayRectangle.style.height).toBe('60px');
    });
  });

  describe('rows crossed horizontally by the band', () => {
    it('selects nothing from a left-margin drag while a hidden row measures as a zero rect', () => {
      const h = createHarness({
        blocks: [
          ...DEFAULT_BLOCKS,
          { id: 'hidden',
            holder: { left: 0,
              top: 0,
              right: 0,
              bottom: 0 },
            content: null },
        ],
      });

      h.rect.startSelection(100, 280);
      h.moveTo(100, 320);

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });


    it('selects the row when the drag starts right of the editor and sweeps left', () => {
      const h = createHarness();

      h.rect.startSelection(1100, 280);
      h.moveTo(1000, 320);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });

    it('selects the row when the drag starts left of the editor and sweeps right', () => {
      const h = createHarness();

      h.rect.startSelection(200, 280);
      h.moveTo(300, 320);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });

    it('stops crossing once the band shrinks back past the editor left edge', () => {
      const h = createHarness();

      h.rect.startSelection(150, 280);
      h.moveTo(1000, 320);
      h.releaseThrottle();
      h.blockSelection.unSelectBlockByIndex.mockClear();
      h.moveTo(200, 320);

      expect(h.blockSelection.unSelectBlockByIndex).not.toHaveBeenCalled();
    });

    it('keeps crossing while the band still reaches the editor gutter', () => {
      const h = createHarness();

      h.rect.startSelection(150, 280);
      h.moveTo(1000, 320);
      h.releaseThrottle();
      h.blockSelection.unSelectBlockByIndex.mockClear();
      h.moveTo(300, 320);

      expect(h.blockSelection.unSelectBlockByIndex).not.toHaveBeenCalled();
    });

    it('crosses the row from a band drawn entirely inside the right gutter', () => {
      const h = createHarness();

      h.rect.startSelection(1000, 280);
      h.moveTo(1030, 320);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });

    it('selects nothing from a straight-down drag in the left page margin', () => {
      const h = createHarness();

      h.rect.startSelection(100, 280);
      h.moveTo(100, 320);

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });

    it('selects nothing from a straight-down drag in the right page margin', () => {
      const h = createHarness();

      h.rect.startSelection(1100, 280);
      h.moveTo(1100, 320);

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });

    it('selects the row from a straight-down drag on the editor left edge exactly', () => {
      const h = createHarness();

      h.rect.startSelection(240, 280);
      h.moveTo(240, 320);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });

    it('selects the row from a straight-down drag on the editor right edge exactly', () => {
      const h = createHarness();

      h.rect.startSelection(1040, 280);
      h.moveTo(1040, 320);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });
  });

  describe('rows crossed vertically by the band', () => {
    it('selects exactly the one row the band spans, and asks no parent for it', () => {
      const h = createHarness();

      h.rect.startSelection(250, 280);
      h.moveTo(940, 320);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
      expect(h.blockManager.getBlockById).not.toHaveBeenCalled();
    });

    it('selects all three rows a tall band spans', () => {
      const h = createHarness();

      h.rect.startSelection(250, 180);
      h.moveTo(940, 400);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ], [ 1 ], [ 2 ] ]);

      /** A root row has no parent to look up, so the ancestor walk must stop before asking. */
      expect(h.blockManager.getBlockById).not.toHaveBeenCalledWith(null);
    });

    it('leaves out the row whose bottom edge is exactly the band top', () => {
      const h = createHarness();

      h.rect.startSelection(250, 360);
      h.moveTo(940, 400);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 2 ] ]);
    });

    it('leaves out the row whose top edge is exactly the band bottom', () => {
      const h = createHarness();

      h.rect.startSelection(250, 310);
      h.moveTo(940, 380);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });

    it('never lassoes a collapsed row', () => {
      const h = createHarness({
        blocks: [
          { id: 'tall',
            holder: { left: 300,
              top: 200,
              right: 900,
              bottom: 300 } },
          { id: 'collapsed',
            holder: { left: 300,
              top: 250,
              right: 900,
              bottom: 250 } },
        ],
      });

      h.rect.startSelection(250, 270);
      h.moveTo(940, 350);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });

    it('does not reach a row when the band ends exactly on its left hit edge', () => {
      const h = createHarness();

      h.rect.startSelection(190, 280);
      h.moveTo(240, 320);

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });

    it('does not reach a row when the band starts exactly on its right hit edge', () => {
      const h = createHarness();

      h.rect.startSelection(1040, 280);
      h.moveTo(1090, 320);

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });

    it('reaches the row from a band drawn only in the right gutter', () => {
      const h = createHarness();

      h.rect.startSelection(960, 280);
      h.moveTo(1020, 320);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });
  });

  describe('a long document', () => {
    it('looks closely only at the rows the band reaches, and measures the rest once', () => {
      const h = createHarness({
        blocks: Array.from({ length: 60 }, (_, index): BlockSpec => ({
          id: `row-${index}`,
          holder: { left: 300, top: 120 + index * 100, right: 900, bottom: 180 + index * 100 },
        })),
      });
      const far = h.blocks[59].holder;
      const measured = vi.spyOn(far, 'getBoundingClientRect');

      h.mouseDownAt(250, 170);
      h.moveTo(700, 420);

      expect(h.blockSelection.selectBlockByIndex.mock.calls.map(([index]) => index)).toEqual([0, 1, 2]);
      expect(h.blockManager.isSelectionUnit.mock.calls.length).toBeLessThan(12);
      expect(measured).toHaveBeenCalledTimes(1);
    });
  });

  describe('a block list that reports its changes', () => {
    it('numbers the blocks once per gesture, and again after a change', () => {
      const h = createHarness();
      const { blocks } = h.blockManager;
      const numbered = vi.spyOn(blocks, 'map');

      registerBlockArray(blocks);
      h.mouseDownAt(250, 170);
      h.moveTo(700, 420);
      h.releaseThrottle();
      h.moveTo(720, 425);
      h.releaseThrottle();

      expect(numbered).toHaveBeenCalledTimes(1);

      // A peer removes the first row: the others are now one place earlier.
      blocks.shift();
      noteStructureChange();
      h.blockSelection.unSelectBlockByIndex.mockClear();
      h.moveTo(720, 270);

      expect(numbered).toHaveBeenCalledTimes(2);
      expect(h.blockSelection.unSelectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });
  });

  describe('rows joining and leaving the band', () => {
    it('deselects only the rows that left, in row order', () => {
      const h = createHarness();

      h.rect.startSelection(250, 180);
      h.moveTo(940, 400);
      h.releaseThrottle();
      h.blockSelection.selectBlockByIndex.mockClear();
      h.blockSelection.unSelectBlockByIndex.mockClear();
      h.moveTo(940, 220);

      expect(h.blockSelection.unSelectBlockByIndex.mock.calls).toEqual([ [ 1 ], [ 2 ] ]);
      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });

    it('selects only the rows that joined', () => {
      const h = createHarness();

      h.rect.startSelection(250, 180);
      h.moveTo(940, 220);
      h.releaseThrottle();
      h.blockSelection.selectBlockByIndex.mockClear();
      h.blockSelection.unSelectBlockByIndex.mockClear();
      h.moveTo(940, 400);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ], [ 2 ] ]);
      expect(h.blockSelection.unSelectBlockByIndex).not.toHaveBeenCalled();
    });

    it('re-issues nothing while the band holds still', () => {
      const h = createHarness();

      h.rect.startSelection(250, 180);
      h.moveTo(940, 400);
      h.releaseThrottle();
      h.blockSelection.selectBlockByIndex.mockClear();
      h.blockSelection.unSelectBlockByIndex.mockClear();
      h.moveTo(940, 400);

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
      expect(h.blockSelection.unSelectBlockByIndex).not.toHaveBeenCalled();
    });
  });

  describe('a band whose pointer is over no block', () => {
    it('still selects every row it spans when it ends below the last one', () => {
      const h = createHarness();

      h.rect.startSelection(250, 180);
      h.moveTo(940, 560);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ], [ 1 ], [ 2 ] ]);
    });

    it('drags on when the document has no live selection to clear', () => {
      const h = createHarness();

      vi.spyOn(window, 'getSelection').mockReturnValue(null);

      h.rect.startSelection(250, 280);
      h.moveTo(940, 320);

      expect(h.errors).toEqual([]);
      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });
  });

  describe('the editor span a band must reach', () => {
    /** Overhangs the redactor (200..1000) on both sides; its text column does not. */
    const WIDE: BlockSpec[] = [
      { id: 'wide',
        holder: { left: 150,
          top: 200,
          right: 1050,
          bottom: 300 },
        content: { left: 300,
          top: 200,
          right: 900,
          bottom: 300 } },
    ];

    it('reaches a row from a straight drag on the left edge of a block wider than the editor', () => {
      const h = createHarness({ blocks: WIDE });

      h.rect.startSelection(190, 280);
      h.moveTo(190, 320);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });

    it('does not reach it one pixel further left', () => {
      const h = createHarness({ blocks: WIDE });

      h.rect.startSelection(189, 280);
      h.moveTo(189, 320);

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });

    it('reaches a row from a straight drag on the right edge of a block wider than the editor', () => {
      const h = createHarness({ blocks: WIDE });

      h.rect.startSelection(1090, 280);
      h.moveTo(1090, 320);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });

    it('does not reach it one pixel further right', () => {
      const h = createHarness({ blocks: WIDE });

      h.rect.startSelection(1091, 280);
      h.moveTo(1091, 320);

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });
  });

  describe('rows inside a tool-owned layout', () => {
    const COLUMN_LAYOUT: BlockSpec[] = [
      {
        id: 'col',
        name: 'column',
        holder: { left: 300,
          top: 200,
          right: 900,
          bottom: 400 },
        content: null,
        ownsChildren: true,
        isUnit: false,
        slot: { box: { left: 300,
          top: 200,
          right: 900,
          bottom: 400 } },
      },
      {
        id: 'tog',
        parentId: 'col',
        holder: { left: 500,
          top: 220,
          right: 700,
          bottom: 320 },
        content: { left: 500,
          top: 220,
          right: 700,
          bottom: 260 },
        slot: { box: { left: 520,
          top: 260,
          right: 700,
          bottom: 320 } },
      },
      {
        id: 'para',
        parentId: 'tog',
        holder: { left: 520,
          top: 260,
          right: 690,
          bottom: 320 },
        content: { left: 530,
          top: 260,
          right: 680,
          bottom: 320 },
      },
    ];

    it('does not reach a column row from the editor gutter beside the column', () => {
      const h = createHarness({ blocks: COLUMN_LAYOUT });

      h.rect.startSelection(250, 330);
      h.moveTo(300, 360);

      expect(h.blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    });

    it('reaches the column row once the band covers its own width', () => {
      const h = createHarness({ blocks: COLUMN_LAYOUT });

      h.rect.startSelection(250, 330);
      h.moveTo(590, 360);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ h.indexOf('para') ] ]);
    });
  });

  describe('a container and the rows it hosts', () => {
    const toggleLayout = (slotBox: Box, slotKind: SlotSpec['kind'] = 'plain'): BlockSpec[] => [
      {
        id: 'tog',
        holder: { left: 300,
          top: 200,
          right: 900,
          bottom: 400 },
        content: { left: 300,
          top: 200,
          right: 900,
          bottom: 240 },
        slot: { box: slotBox,
          kind: slotKind },
      },
      {
        id: 'kid',
        parentId: 'tog',
        holder: { left: 320,
          top: 250,
          right: 900,
          bottom: 300 },
      },
    ];

    const PLAIN_SLOT: Box = { left: 320,
      top: 250,
      right: 900,
      bottom: 400 };

    it('gives the row the band touches to the child, not to the container', () => {
      const h = createHarness({ blocks: toggleLayout(PLAIN_SLOT) });

      h.rect.startSelection(250, 320);
      h.moveTo(940, 350);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });

    it('treats a container line that ends exactly on the band top as untouched', () => {
      const h = createHarness({ blocks: toggleLayout(PLAIN_SLOT) });

      h.rect.startSelection(250, 310);
      h.moveTo(940, 350);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });

    it('keeps the container when the band only reaches its padding below the last child', () => {
      const h = createHarness({ blocks: toggleLayout(PLAIN_SLOT) });

      h.rect.startSelection(250, 400);
      h.moveTo(940, 440);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });

    it('treats a collapsed child slot as no slot at all', () => {
      const h = createHarness({
        blocks: toggleLayout({ left: 320,
          top: 250,
          right: 900,
          bottom: 250 }),
      });

      h.rect.startSelection(250, 320);
      h.moveTo(940, 350);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });

    it('ignores a table cell slot when measuring the container own line', () => {
      const h = createHarness({ blocks: toggleLayout(PLAIN_SLOT, 'cell') });

      h.rect.startSelection(250, 320);
      h.moveTo(940, 350);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });

    it('ignores a nested slot that belongs to a descendant block', () => {
      const h = createHarness({
        blocks: [
          {
            id: 'tog',
            holder: { left: 300,
              top: 200,
              right: 900,
              bottom: 400 },
            content: { left: 300,
              top: 200,
              right: 900,
              bottom: 240 },
            slot: { box: PLAIN_SLOT,
              insideDescendant: true },
              },
          {
            id: 'kid',
            parentId: 'tog',
            holder: { left: 320,
              top: 250,
              right: 900,
              bottom: 300 },
          },
        ],
      });

      h.rect.startSelection(250, 320);
      h.moveTo(940, 350);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });
  });

  describe('a container whose own line is its first child', () => {
    const calloutLayout = (options: {
      firstChild?: Box;
      kidHolder?: Box;
      kidInHolder?: boolean;
    } = {}): BlockSpec[] => [
      {
        id: 'callout',
        holder: { left: 300,
          top: 200,
          right: 900,
          bottom: 400 },
        content: { left: 300,
          top: 200,
          right: 900,
          bottom: 240 },
        slot: { box: { left: 320,
          top: 250,
          right: 900,
          bottom: 400 },
        kind: 'childToolbar',
        firstChild: options.firstChild },
      },
      {
        id: 'kid',
        parentId: 'callout',
        holder: options.kidHolder ?? { left: 320,
          top: 260,
          right: 900,
          bottom: 300 },
        mountInParentHolder: options.kidInHolder,
      },
    ];

    it('keeps the container when the band covers the line the container renders itself', () => {
      const h = createHarness({ blocks: calloutLayout() });

      h.rect.startSelection(250, 330);
      h.moveTo(940, 350);

      expect(h.errors).toEqual([]);
      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });

    it('falls back to the slot box when the child slot holds no block', () => {
      const h = createHarness({ blocks: calloutLayout({ kidInHolder: true }) });

      h.rect.startSelection(250, 330);
      h.moveTo(940, 350);

      expect(h.errors).toEqual([]);
      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });

    it('takes the first drawn child as the container line when the first child has collapsed to nothing', () => {
      const h = createHarness({
        blocks: calloutLayout({
          firstChild: { left: 320,
            top: 270,
            right: 900,
            bottom: 270 },
        }),
      });

      h.rect.startSelection(250, 320);
      h.moveTo(940, 350);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });

    it('treats a container line that starts exactly on the band bottom as untouched', () => {
      const h = createHarness({
        blocks: calloutLayout({
          firstChild: { left: 320,
            top: 300,
            right: 900,
            bottom: 340 },
          kidHolder: { left: 320,
            top: 210,
            right: 900,
            bottom: 260 },
          kidInHolder: true,
        }),
      });

      h.rect.startSelection(250, 270);
      h.moveTo(940, 360);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 1 ] ]);
    });
  });

  describe('walking the parent chain', () => {
    it('does not treat a row with a missing parent as anyone descendant', () => {
      const h = createHarness({
        blocks: [
          { id: 'a',
            holder: B0 },
          { id: 'orphan',
            parentId: 'ghost',
            holder: B1,
            mountRoot: true },
        ],
      });

      h.rect.startSelection(250, 180);
      h.moveTo(940, 360);

      expect(h.errors).toEqual([]);
      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ], [ 1 ] ]);
    });

    it('drops a grandchild the outermost container already represents', () => {
      const h = createHarness({
        blocks: [
          {
            id: 'tog',
            holder: { left: 300,
              top: 200,
              right: 900,
              bottom: 400 },
            content: { left: 300,
              top: 200,
              right: 900,
              bottom: 240 },
            slot: { box: { left: 320,
              top: 250,
              right: 900,
              bottom: 400 } },
          },
          {
            id: 'mid',
            parentId: 'tog',
            holder: { left: 320,
              top: 250,
              right: 900,
              bottom: 350 },
            content: { left: 320,
              top: 250,
              right: 900,
              bottom: 290 },
            slot: { box: { left: 330,
              top: 290,
              right: 900,
              bottom: 350 } },
          },
          {
            id: 'leaf',
            parentId: 'mid',
            holder: { left: 330,
              top: 290,
              right: 890,
              bottom: 340 },
          },
        ],
      });

      h.rect.startSelection(250, 270);
      h.moveTo(940, 400);

      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ] ]);
    });

    it('stops walking a parent chain that loops back on itself', () => {
      const h = createHarness({
        blocks: [
          /**
           * ownsChildren keeps rowHitBounds off the loop, which has no guard of
           * its own; the walk under test is the one in isDescendantOf.
           */
          { id: 'a',
            parentId: 'b',
            holder: B0,
            ownsChildren: true,
            mountRoot: true },
          { id: 'b',
            parentId: 'a',
            holder: B1,
            ownsChildren: true,
            mountRoot: true },
          { id: 'c',
            holder: B2 },
        ],
      });

      h.rect.startSelection(250, 180);
      h.moveTo(940, 400);

      expect(h.errors).toEqual([]);
      expect(h.blockSelection.selectBlockByIndex.mock.calls).toEqual([ [ 0 ], [ 2 ] ]);
    });
  });

  describe('a drag whose overlay rectangle is missing', () => {
    it('drops the move instead of dereferencing the rectangle it no longer has', () => {
      const h = createHarness();

      h.rect.startSelection(640, 500);

      /**
       * prepare() is the only thing that gives the module a rectangle, so the
       * missing-overlay state has to be installed on the field directly.
       */
      Reflect.set(h.rect, 'overlayRectangle', null);

      h.moveTo(700, 560);

      expect(h.errors).toEqual([]);
      expect(h.rect.isRectActivated()).toBe(true);
      expect(h.overlayRectangle.style.display).toBe('none');
    });
  });

  describe('the scroll fallback when the document has no element tree', () => {
    it('reads a zero offset instead of dereferencing the missing document parts', () => {
      const h = createHarness({ scrollSource: 'documentElement' });

      hideDocumentPart('documentElement');
      hideDocumentPart('body');

      h.rect.startSelection(640, 500);

      expect(h.errors).toEqual([]);
      expect(h.rect.isRectActivated()).toBe(true);

      expect(h.overlayRectangle.style.left).toBe('');
    });
  });
});
