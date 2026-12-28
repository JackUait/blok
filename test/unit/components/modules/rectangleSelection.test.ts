import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { RectangleSelection } from '../../../../src/components/modules/rectangleSelection';
import { AutoScroll } from '../../../../src/components/modules/drag/utils/AutoScroll';
import { noteStructureChange, registerBlockArray } from '../../../../src/components/utils/block-structure';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import { fakeResizeObserver } from '../../helpers/fake-resize-observer';
import type { BlokEventMap } from '../../../../src/components/events';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';
import type { Block as BlockType } from '../../../../src/components/block';
import { announce } from '../../../../src/components/utils/announcer';

vi.mock('../../../../src/components/utils/announcer', () => ({
  announce: vi.fn(),
}));

type PartialModules = Partial<BlokModules>;

const isColumnLayout = (block: BlockType): boolean => block.name === 'column' || block.name === 'column_list';

type ToolbarModuleMock = {
  close: Mock<() => void>;
  moveAndOpenForMultipleBlocks: Mock<() => void>;
};

type InlineToolbarModuleMock = {
  close: Mock<() => void>;
};

type BlockSelectionModuleMock = {
  allBlocksSelected: boolean;
  selectBlockByIndex: Mock<(index: number) => void>;
  unSelectBlockByIndex: Mock<(index: number) => void>;
  disableNavigationMode: Mock<() => void>;
  selectedBlocks: BlockType[];
};

type BlockManagerModuleMock = {
  blocks: BlockType[];
  getBlockByChildNode: Mock<(node: Node) => BlockType | undefined>;
  getBlockByIndex: Mock<(index: number) => BlockType | undefined>;
  getBlockById: Mock<(id: string) => BlockType | undefined>;
  resolveToRootBlock: Mock<(block: BlockType) => BlockType>;
  resolveToSelectableBlock: Mock<(block: BlockType) => BlockType>;
  isSelectionUnit: Mock<(block: BlockType) => boolean>;
  getBlockDepth: Mock<(block: BlockType) => number>;
  lastBlock: { holder: HTMLElement };
};

interface RectangleSelectionTestSetup {
  rectangleSelection: RectangleSelection;
  modules: PartialModules;
  blokWrapper: HTMLDivElement;
  holder: HTMLDivElement;
  blockContent: HTMLDivElement;
  toolbar: ToolbarModuleMock;
  inlineToolbar: InlineToolbarModuleMock;
  blockSelection: BlockSelectionModuleMock;
  blockManager: BlockManagerModuleMock;
}

/**
 * Flat indexes of the lasso's stacked blocks.
 * @param stack - the stacked blocks
 * @param blocks - the editor's flat block list
 */
const stackIndices = (stack: BlockType[], blocks: BlockType[]): number[] =>
  stack.map((block) => blocks.indexOf(block));

const made: RectangleSelection[] = [];

/**
 * What the editor does to a module when it goes.
 * @param module - the lasso to tear down
 */
const tearDown = (module: RectangleSelection): void => {
  module.markDestroyed();
  (module as { destroy?: () => void }).destroy?.();
  (module as unknown as { listeners: { removeAll: () => void } }).listeners.removeAll();
};

const createRectangleSelection = (overrides: PartialModules = {}): RectangleSelectionTestSetup => {
  const rectangleSelection = new RectangleSelection({
    config: {},
    eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
  });

  made.push(rectangleSelection);

  const holder = document.createElement('div');
  const blokWrapper = document.createElement('div');

  blokWrapper.setAttribute('data-blok-testid', 'blok-wrapper');
  blokWrapper.setAttribute('data-blok-editor', '');
  blokWrapper.setAttribute('data-blok-redactor', '');
  holder.appendChild(blokWrapper);
  document.body.appendChild(holder);

  const blockContent = document.createElement('div');

  blockContent.setAttribute('data-blok-testid', 'block-content');
  blockContent.setAttribute('data-blok-element-content', '');
  blockContent.style.width = '400px';

  const lastBlockHolder = document.createElement('div');

  lastBlockHolder.appendChild(blockContent);

  const blocks: BlockType[] = [];

  const toolbarMock: ToolbarModuleMock = {
    close: vi.fn<() => void>(),
    moveAndOpenForMultipleBlocks: vi.fn<() => void>(),
  };

  const inlineToolbarMock: InlineToolbarModuleMock = {
    close: vi.fn<() => void>(),
  };

  const blockSelectionMock: BlockSelectionModuleMock = {
    allBlocksSelected: false,
    selectBlockByIndex: vi.fn<(index: number) => void>(),
    unSelectBlockByIndex: vi.fn<(index: number) => void>(),
    disableNavigationMode: vi.fn<() => void>(),
    selectedBlocks: [],
  };

  /**
   * Faithful stand-in for BlockRepository.resolveToSelectableBlock so the
   * lasso's unit filter is exercised for real rather than stubbed away.
   */
  const resolveToSelectableBlock = (block: BlockType): BlockType => {
    let current = block;

    for (;;) {
      const parentId = current.parentId;
      const parent = parentId === null ? undefined : blocks.find((candidate) => candidate.id === parentId);

      if (parent === undefined || !parent.tool?.ownsChildren || isColumnLayout(parent)) {
        return current;
      }

      current = parent;
    }
  };

  const blockManagerMock: BlockManagerModuleMock = {
    blocks,
    getBlockByChildNode: vi.fn<(node: Node) => BlockType | undefined>(),
    getBlockByIndex: vi.fn<(index: number) => BlockType | undefined>((index: number) => blocks[index]),
    getBlockById: vi.fn<(id: string) => BlockType | undefined>(
      (id: string) => blocks.find((block) => block.id === id)
    ),
    resolveToRootBlock: vi.fn<(block: BlockType) => BlockType>((block: BlockType) => block),
    resolveToSelectableBlock: vi.fn<(block: BlockType) => BlockType>(resolveToSelectableBlock),
    isSelectionUnit: vi.fn<(block: BlockType) => boolean>(
      // A column list is a unit (RULES C5); a column is not.
      (block: BlockType) => resolveToSelectableBlock(block) === block && block.name !== 'column'
    ),
    getBlockDepth: vi.fn<(block: BlockType) => number>((block: BlockType) => {
      const parentId = block.parentId;
      const parent = parentId === null ? undefined : blocks.find((candidate) => candidate.id === parentId);

      return parent === undefined ? 0 : 1 + blockManagerMock.getBlockDepth(parent);
    }),
    lastBlock: {
      holder: lastBlockHolder,
    },
  };

  const defaults: PartialModules = {
    UI: {
      nodes: {
        holder,
        redactor: blokWrapper,
      },
      CSS: {
        blokWrapper: '',
      },
      contentRect: blockContent.getBoundingClientRect(),
      disableHoverForCooldown: vi.fn(),
      resetBlockHoverState: vi.fn(),
    } as unknown as BlokModules['UI'],
    Toolbar: toolbarMock as unknown as BlokModules['Toolbar'],
    InlineToolbar: inlineToolbarMock as unknown as BlokModules['InlineToolbar'],
    BlockSelection: blockSelectionMock as unknown as BlokModules['BlockSelection'],
    BlockManager: blockManagerMock as unknown as BlokModules['BlockManager'],
    I18n: {
      t: vi.fn((key: string) => key),
    } as unknown as BlokModules['I18n'],
  };

  const mergedState: PartialModules = { ...defaults };

  for (const [moduleName, moduleOverrides] of Object.entries(overrides) as Array<[keyof BlokModules, unknown]>) {
    if (moduleOverrides === undefined) {
      continue;
    }

    const existingModule = mergedState[moduleName];

    if (
      existingModule !== undefined &&
      existingModule !== null &&
      typeof existingModule === 'object' &&
      moduleOverrides !== null &&
      typeof moduleOverrides === 'object'
    ) {
      Object.assign(
        existingModule as unknown as Record<string, unknown>,
        moduleOverrides as unknown as Record<string, unknown>
      );
    } else {
      (mergedState as Record<keyof BlokModules, BlokModules[keyof BlokModules]>)[moduleName] = moduleOverrides as BlokModules[typeof moduleName];
    }
  }

  rectangleSelection.state = mergedState as BlokModules;

  return {
    rectangleSelection,
    modules: mergedState,
    blokWrapper,
    holder,
    blockContent,
    toolbar: toolbarMock,
    inlineToolbar: inlineToolbarMock,
    blockSelection: blockSelectionMock,
    blockManager: blockManagerMock,
  };
};

describe('RectangleSelection', () => {
  beforeAll(() => {
    if (typeof document.elementFromPoint !== 'function') {
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        writable: true,
        value: () => document.createElement('div'),
      });
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    // Each listens on the document, so it would answer the events of the next test.
    made.splice(0).forEach(tearDown);
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('creates overlay container on prepare', () => {
    const {
      rectangleSelection,
      blokWrapper,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    const overlay = blokWrapper.querySelector('[data-blok-testid="overlay"]');
    const rectangle = blokWrapper.querySelector('[data-blok-testid="overlay-rectangle"]');

    expect(overlay).not.toBeNull();
    expect(rectangle).not.toBeNull();
  });

  it('keeps the selection rectangle hidden until a drag starts', () => {
    const { rectangleSelection, blokWrapper } = createRectangleSelection();

    rectangleSelection.prepare();

    const rectangle = blokWrapper.querySelector<HTMLElement>('[data-blok-testid="overlay-rectangle"]');

    expect(rectangle?.style.display).toBe('none');
  });

  describe('screen-reader announcements (H9)', () => {
    it('marks the decorative lasso overlay aria-hidden', () => {
      const { rectangleSelection, blokWrapper } = createRectangleSelection();

      rectangleSelection.prepare();

      const overlay = blokWrapper.querySelector('[data-blok-testid="overlay"]');

      expect(overlay?.getAttribute('aria-hidden')).toBe('true');
    });

    it('announces the selected block count on lasso mouseup when more than one is selected', () => {
      const { rectangleSelection, modules } = createRectangleSelection({
        BlockSelection: {
          selectedBlocks: [
            {} as BlockType,
            {} as BlockType,
            {} as BlockType,
          ],
        } as unknown as BlokModules['BlockSelection'],
      });

      rectangleSelection.prepare();
      (announce as ReturnType<typeof vi.fn>).mockClear();

      (rectangleSelection as unknown as { processMouseUp: () => void }).processMouseUp();

      expect(modules.I18n?.t).toHaveBeenCalledWith('a11y.blocksSelected', { count: 3 });
      expect(announce).toHaveBeenCalledWith('a11y.blocksSelected', { politeness: 'polite' });
    });

    it('stands the block hover down before anchoring the multi-block toolbar', () => {
      const { rectangleSelection, modules } = createRectangleSelection({
        BlockSelection: {
          selectedBlocks: [
            {} as BlockType,
            {} as BlockType,
          ],
        } as unknown as BlokModules['BlockSelection'],
      });

      rectangleSelection.prepare();

      (rectangleSelection as unknown as { processMouseUp: () => void }).processMouseUp();

      const disableHover = modules.UI?.disableHoverForCooldown as ReturnType<typeof vi.fn>;
      const resetHover = modules.UI?.resetBlockHoverState as ReturnType<typeof vi.fn>;
      const anchorToolbar = modules.Toolbar?.moveAndOpenForMultipleBlocks as ReturnType<typeof vi.fn>;

      expect(disableHover).toHaveBeenCalled();
      expect(resetHover).toHaveBeenCalled();

      /**
       * Order is the whole point: the lasso drags through the rows it selects,
       * so a hover queued for the last of them would otherwise land after the
       * toolbar is anchored and drag it off the first selected block.
       */
      expect(disableHover.mock.invocationCallOrder[0])
        .toBeLessThan(anchorToolbar.mock.invocationCallOrder[0]);
      expect(resetHover.mock.invocationCallOrder[0])
        .toBeLessThan(anchorToolbar.mock.invocationCallOrder[0]);
    });

    it('does not announce a count when a single block is selected', () => {
      const { rectangleSelection } = createRectangleSelection({
        BlockSelection: {
          selectedBlocks: [ {} as BlockType ],
        } as unknown as BlokModules['BlockSelection'],
      });

      rectangleSelection.prepare();
      (announce as ReturnType<typeof vi.fn>).mockClear();

      (rectangleSelection as unknown as { processMouseUp: () => void }).processMouseUp();

      expect(announce).not.toHaveBeenCalled();
    });
  });

  it('starts selection inside the blok and resets selection state', () => {
    const {
      rectangleSelection,
      blockSelection,
      blokWrapper,
      modules,
    } = createRectangleSelection();

    // Set blokWrapper as the redactor in the UI nodes
    if (modules.UI) {
      modules.UI.nodes.redactor = blokWrapper;
    }

    // Mock editor bounds to allow selection at pageY=240
    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 500,
      left: 0,
      right: 800,
      width: 800,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const internal = rectangleSelection as unknown as {
      stackOfSelected: BlockType[];
      isRectSelectionActivated: boolean;
      mousedown: boolean;
      startX: number;
      startY: number;
    };

    internal.stackOfSelected.push({ id: 'b1' } as unknown as BlockType, { id: 'b2' } as unknown as BlockType);
    internal.isRectSelectionActivated = true;

    blockSelection.allBlocksSelected = true;

    const startTarget = document.createElement('div');

    blokWrapper.appendChild(startTarget);

    const elementFromPointSpy = vi.spyOn(document, 'elementFromPoint').mockReturnValue(startTarget);

    rectangleSelection.startSelection(120, 240);

    expect(blockSelection.allBlocksSelected).toBe(false);
    expect(internal.stackOfSelected).toEqual([]);
    expect(internal.isRectSelectionActivated).toBe(false);
    expect(internal.mousedown).toBe(true);
    expect(internal.startX).toBe(120);
    expect(internal.startY).toBe(240);

    elementFromPointSpy.mockRestore();
  });

  it('ignores selection start initiated from the toolbar', () => {
    const {
      rectangleSelection,
      blockSelection,
    } = createRectangleSelection();

    blockSelection.allBlocksSelected = true;

    const toolbarElement = document.createElement('div');

    toolbarElement.setAttribute('data-blok-testid', 'toolbar');
    toolbarElement.setAttribute('data-blok-toolbar', '');
    Object.assign(toolbarElement);
    const toolbarChild = document.createElement('div');

    toolbarElement.appendChild(toolbarChild);
    document.body.appendChild(toolbarElement);

    const elementFromPointSpy = vi.spyOn(document, 'elementFromPoint').mockReturnValue(toolbarChild);

    const internal = rectangleSelection as unknown as { mousedown: boolean };

    rectangleSelection.startSelection(10, 20);

    expect(blockSelection.allBlocksSelected).toBe(true);
    expect(internal.mousedown).toBe(false);

    elementFromPointSpy.mockRestore();
  });

  it.each([
    { where: 'the find bar', inFindBar: true, startsSelection: false },
    { where: 'empty editor space', inFindBar: false, startsSelection: true },
  ])('a press on $where starts a rectangle selection: $startsSelection', ({ inFindBar, startsSelection }) => {
    const {
      rectangleSelection,
      blokWrapper,
      modules,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    if (modules.UI) {
      modules.UI.nodes.redactor = blokWrapper;
    }

    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 1000,
      left: 0,
      right: 800,
      width: 800,
      height: 1000,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const pressed = document.createElement('button');
    const container = document.createElement('div');

    if (inFindBar) {
      container.setAttribute('data-blok-find', '');
    }
    container.appendChild(pressed);
    blokWrapper.appendChild(container);

    const elementFromPointSpy = vi.spyOn(document, 'elementFromPoint').mockReturnValue(pressed);
    const internal = rectangleSelection as unknown as { mousedown: boolean };

    rectangleSelection.startSelection(20, 25);

    expect(internal.mousedown).toBe(startsSelection);

    elementFromPointSpy.mockRestore();
  });

  describe('a press beside the editor', () => {
    const pressBeside = (pressed: 'sidebar' | 'page' | 'spacer' | 'inside', { pageScrolls, on = 'div', attributes = {} }: {
      pageScrolls: boolean;
      on?: string;
      attributes?: Record<string, string>;
    }): boolean => {
      const { rectangleSelection, blokWrapper, holder, blockSelection } = createRectangleSelection();
      const app = document.createElement('div');
      const page = document.createElement('main');
      const places = { sidebar: document.createElement('nav'), page, spacer: document.createElement('div'), inside: blokWrapper };
      const target = pressed === 'page' ? page : document.createElement(on);

      Object.entries(attributes).forEach(([name, value]) => target.setAttribute(name, value));
      page.append(places.spacer, holder);
      app.append(places.sidebar, page);
      document.body.append(app);
      if (target !== page) {
        places[pressed].append(target);
      }
      if (pageScrolls) {
        page.style.overflowY = 'auto';
        vi.spyOn(page, 'scrollHeight', 'get').mockReturnValue(2000);
        vi.spyOn(page, 'clientHeight', 'get').mockReturnValue(600);
      }
      vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 0, 800, 1000));
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(target);
      blockSelection.allBlocksSelected = true;

      rectangleSelection.startSelection(20, 25);

      // A press anywhere still drops the old selection.
      expect(blockSelection.allBlocksSelected).toBe(false);

      return rectangleSelection.isRectActivated();
    };

    it.each(['page', 'spacer', 'inside'] as const)('starts a box from empty space: %s', (place) => {
      expect(pressBeside(place, { pageScrolls: true })).toBe(true);
      expect(pressBeside(place, { pageScrolls: false })).toBe(true);
    });

    it('starts a box from the margin inside a draggable card that holds the editor', () => {
      const { rectangleSelection, blokWrapper, holder } = createRectangleSelection();
      const card = document.createElement('div');
      const margin = document.createElement('div');

      card.setAttribute('draggable', 'true');
      card.append(margin, holder);
      document.body.append(card);
      vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 0, 800, 1000));
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(margin);

      rectangleSelection.startSelection(20, 25);

      expect(rectangleSelection.isRectActivated()).toBe(true);
    });

    it('starts no box from a sidebar outside the scroll box of the page', () => {
      expect(pressBeside('sidebar', { pageScrolls: true })).toBe(false);
    });

    it.each<{ on: string; attributes: Record<string, string> }>([
      { on: 'a', attributes: { href: '#page' } },
      { on: 'button', attributes: {} },
      { on: 'div', attributes: { draggable: 'true' } },
      { on: 'div', attributes: { role: 'treeitem' } },
    ])('starts no box from a host control: $on $attributes', (control) => {
      expect(pressBeside('sidebar', { pageScrolls: false, ...control })).toBe(false);
      expect(pressBeside('spacer', { pageScrolls: true, ...control })).toBe(false);
    });
  });

  it('ignores selection attempts on block content or selectors to avoid', () => {
    const {
      rectangleSelection,
      blokWrapper,
      modules,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    // Set blokWrapper as the redactor in the UI nodes
    if (modules.UI) {
      modules.UI.nodes.redactor = blokWrapper;
    }

    // Mock editor to have valid vertical bounds
    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 1000,
      left: 0,
      right: 800,
      width: 800,
      height: 1000,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const internal = rectangleSelection as unknown as { mousedown: boolean };

    const blockContent = document.createElement('div');

    blockContent.setAttribute('data-blok-testid', 'block-content');
    blockContent.setAttribute('data-blok-element-content', '');
    blokWrapper.appendChild(blockContent);

    const elementFromPointSpy = vi.spyOn(document, 'elementFromPoint').mockReturnValue(blockContent);

    rectangleSelection.startSelection(20, 25);

    expect(internal.mousedown).toBe(false);

    elementFromPointSpy.mockRestore();
  });

  it('clears selection activation flag when clearSelection is called', () => {
    const { rectangleSelection } = createRectangleSelection();
    const internal = rectangleSelection as unknown as { isRectSelectionActivated: boolean };

    internal.isRectSelectionActivated = true;
    rectangleSelection.clearSelection();

    expect(internal.isRectSelectionActivated).toBe(false);
  });

  it('reports whether rectangle selection is active', () => {
    const { rectangleSelection } = createRectangleSelection();
    const internal = rectangleSelection as unknown as { isRectSelectionActivated: boolean };

    internal.isRectSelectionActivated = false;
    expect(rectangleSelection.isRectActivated()).toBe(false);

    internal.isRectSelectionActivated = true;
    expect(rectangleSelection.isRectActivated()).toBe(true);
  });

  it('returns true when mousedown is true but isRectSelectionActivated is false', () => {
    const { rectangleSelection } = createRectangleSelection();
    const internal = rectangleSelection as unknown as { mousedown: boolean; isRectSelectionActivated: boolean };

    internal.mousedown = true;
    internal.isRectSelectionActivated = false;

    expect(rectangleSelection.isRectActivated()).toBe(true);
  });

  it('returns false when both mousedown and isRectSelectionActivated are false', () => {
    const { rectangleSelection } = createRectangleSelection();
    const internal = rectangleSelection as unknown as { mousedown: boolean; isRectSelectionActivated: boolean };

    internal.mousedown = false;
    internal.isRectSelectionActivated = false;

    expect(rectangleSelection.isRectActivated()).toBe(false);
  });

  it('resets selection parameters on endSelection', () => {
    const {
      rectangleSelection,
      blokWrapper,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    const internal = rectangleSelection as unknown as {
      mousedown: boolean;
      startX: number;
      startY: number;
      overlayRectangle: HTMLDivElement;
    };

    internal.mousedown = true;
    internal.startX = 50;
    internal.startY = 60;
    internal.overlayRectangle = blokWrapper.querySelector('[data-blok-testid="overlay-rectangle"]') as HTMLDivElement;
    internal.overlayRectangle.style.display = 'block';

    rectangleSelection.endSelection();

    expect(internal.mousedown).toBe(false);
    expect(internal.startX).toBe(0);
    expect(internal.startY).toBe(0);
    expect(internal.overlayRectangle.style.display).toBe('none');
  });

  it('starts selection only for the main mouse button', () => {
    const {
      rectangleSelection,
    } = createRectangleSelection();

    const startSelectionSpy = vi.spyOn(rectangleSelection, 'startSelection');

    const internal = rectangleSelection as unknown as {
      processMouseDown: (event: MouseEvent) => void;
    };

    const primaryEvent = {
      button: 0,
      pageX: 150,
      pageY: 200,
      shiftKey: false,
      target: document.createElement('div'),
    } as unknown as MouseEvent;

    internal.processMouseDown(primaryEvent);

    expect(startSelectionSpy).toHaveBeenCalledWith(150, 200, false);

    startSelectionSpy.mockClear();

    const secondaryEvent = {
      button: 1,
      pageX: 150,
      pageY: 200,
      shiftKey: false,
      target: document.createElement('div'),
    } as unknown as MouseEvent;

    internal.processMouseDown(secondaryEvent);

    expect(startSelectionSpy).not.toHaveBeenCalled();
  });

  it('delegates mouse move handling to rectangle updates and scroll zones', () => {
    const {
      rectangleSelection,
    } = createRectangleSelection();

    const internal = rectangleSelection as unknown as {
      processMouseMove: (event: MouseEvent) => void;
      changingRectangle: (event: MouseEvent) => void;
      mousedown: boolean;
    };

    const changeSpy = vi.spyOn(internal, 'changingRectangle').mockImplementation(() => undefined);
    const scrollSpy = vi.spyOn(AutoScroll.prototype, 'start').mockImplementation(() => undefined);

    internal.mousedown = true;

    const mouseEvent = {
      clientY: 320,
      buttons: 1,
    } as unknown as MouseEvent;

    internal.processMouseMove(mouseEvent);

    expect(scrollSpy).toHaveBeenCalledWith(320);
    expect(changeSpy).toHaveBeenCalledWith(mouseEvent);
  });

  it('does not auto-scroll on a plain hover with no drag in progress', () => {
    const { rectangleSelection } = createRectangleSelection();

    const internal = rectangleSelection as unknown as {
      processMouseMove: (event: MouseEvent) => void;
      mousedown: boolean;
    };

    const scrollSpy = vi.spyOn(AutoScroll.prototype, 'start').mockImplementation(() => undefined);

    internal.mousedown = false;
    internal.processMouseMove({ clientY: 5, buttons: 0 } as unknown as MouseEvent);

    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it('updates rectangle on scroll events without moving the pointer', () => {
    const {
      rectangleSelection,
    } = createRectangleSelection();

    const internal = rectangleSelection as unknown as {
      processScroll: () => void;
      changingRectangle: (event?: MouseEvent) => void;
    };

    const changeSpy = vi.spyOn(internal, 'changingRectangle').mockImplementation(() => undefined);

    internal.processScroll();

    // No event: a scroll moves the content, never the pointer.
    expect(changeSpy).toHaveBeenCalledWith();
  });

  it.each([
    ['move', () => document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 90, clientY: 90 }))],
    ['scroll', () => document.dispatchEvent(new Event('scroll'))],
  ])('an editor destroyed during a drag drops the %s that still waits', (_name, fire) => {
    vi.useFakeTimers();
    const { rectangleSelection, toolbar, blockContent } = createRectangleSelection();
    const selection = { rangeCount: 1, removeAllRanges: vi.fn() };

    vi.spyOn(window, 'getSelection').mockReturnValue(selection as unknown as Selection);
    rectangleSelection.prepare();
    (rectangleSelection as unknown as { mousedown: boolean }).mousedown = true;
    blockContent.remove();
    fire();
    fire();
    expect(selection.removeAllRanges).toHaveBeenCalled();
    vi.clearAllMocks();

    tearDown(rectangleSelection);
    vi.advanceTimersByTime(1000);
    const waiting = vi.getTimerCount();

    vi.useRealTimers();

    expect(selection.removeAllRanges, 'the page lost its selection to a destroyed editor').not.toHaveBeenCalled();
    expect(toolbar.close).not.toHaveBeenCalled();
    expect(waiting).toBe(0);
  });

  describe('a band held near an edge', () => {
    /** Holds the button down over a 1000px viewport and records every scroll step. */
    const hold = (range = Infinity): { rect: RectangleSelection; move: (clientY: number) => void; steps: number[]; draws: () => number } => {
      const { rectangleSelection } = createRectangleSelection();
      const internal = rectangleSelection as unknown as {
        processMouseMove: (event: MouseEvent) => void;
        changingRectangle: () => void;
        mousedown: boolean;
      };
      const steps: number[] = [];
      const page = { offset: 0 };
      const draw = vi.spyOn(internal, 'changingRectangle').mockImplementation(() => undefined);

      Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 1000 });
      vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => page.offset);
      vi.spyOn(window, 'scrollBy').mockImplementation((options?: ScrollToOptions | number) => {
        const top = typeof options === 'object' ? options.top ?? 0 : 0;

        steps.push(top);
        page.offset = Math.min(range, page.offset + top);
      });
      internal.mousedown = true;

      return {
        rect: rectangleSelection,
        move: (clientY) => internal.processMouseMove({ clientY, buttons: 1 } as unknown as MouseEvent),
        steps,
        draws: () => draw.mock.calls.length,
      };
    };
    const frames = (count: number): void => Array.from({ length: count }).forEach(() => vi.advanceTimersToNextFrame());
    /** Px scrolled in ten frames with the pointer held at `clientY`. */
    const scrolledAt = (clientY: number): number => {
      const { rect, move, steps } = hold();

      move(clientY);
      frames(11);
      rect.endSelection();
      vi.restoreAllMocks();

      return Math.abs(steps.reduce((sum, step) => sum + step, 0));
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('scrolls faster the deeper the pointer is in the band, as Notion', () => {
      expect(scrolledAt(995)).toBeGreaterThan(scrolledAt(960) * 1.5);
      expect(scrolledAt(5)).toBeGreaterThan(scrolledAt(40) * 1.5);
    });

    it('starts the band 7.25% in from each edge, as Notion\'s lasso (110-116px on 1556)', () => {
      // 72.5px on a 1000px viewport.
      expect(scrolledAt(1000 - 72)).toBeGreaterThan(0);
      expect(scrolledAt(1000 - 73)).toBe(0);
      expect(scrolledAt(72)).toBeGreaterThan(0);
      expect(scrolledAt(73)).toBe(0);
    });

    it('keeps scrolling at full speed while the pointer is dragged out of the window', () => {
      expect(scrolledAt(1005)).toBe(scrolledAt(1000));
      expect(scrolledAt(-5)).toBeGreaterThan(0);
    });

    it('draws the band once per step, and stops for good when the drag ends', () => {
      const { rect, move, steps, draws } = hold();

      move(995);
      frames(4);
      expect(steps).toHaveLength(3);
      expect(draws()).toBe(1 + 3);

      rect.endSelection();
      frames(4);
      expect(steps).toHaveLength(3);
    });

    it('stops at the end of the page until the pointer moves again', () => {
      const { move, steps } = hold(10);

      move(995);
      frames(10);
      expect(steps).toHaveLength(2);

      move(996);
      frames(10);
      expect(steps).toHaveLength(3);
    });
  });

  it('draws nothing twice when the scroll event comes for a step it already drew', () => {
    const { rectangleSelection, blokWrapper } = createRectangleSelection();
    const top = { value: 0 };
    const internal = rectangleSelection as unknown as {
      trySelectNextBlock: () => void;
      changingRectangle: (event?: Partial<MouseEvent>) => void;
      processScroll: (scrolled: EventTarget | null) => void;
      mousedown: boolean;
    };

    rectangleSelection.prepare();
    registerBlockArray((rectangleSelection as unknown as { Blok: BlokModules }).Blok.BlockManager.blocks);
    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top.value, 800, 800));
    internal.mousedown = true;
    internal.changingRectangle({ clientX: 50, clientY: 50 });

    const select = vi.spyOn(internal, 'trySelectNextBlock');

    internal.processScroll(document);
    expect(select).not.toHaveBeenCalled();

    // An inner scroller moves blocks under the band without moving the editor.
    internal.processScroll(document.createElement('div'));
    expect(select).toHaveBeenCalledTimes(1);

    top.value = -30;
    internal.processScroll(document);
    expect(select).toHaveBeenCalledTimes(2);
  });

  describe('work for a tall box', () => {
    const ROWS = 300;
    /** A page of 20px rows, each fifth one the child of the row before it, with a box over all but the last row. */
    const tallBox = (): {
      move: (clientY: number) => void;
      scroll: (by: number, scrolled?: EventTarget) => void;
      grow: () => void;
      growInside: () => Element;
      reads: () => number;
      lookups: () => number;
      selected: () => number;
    } => {
      const { rectangleSelection, blockManager, blockSelection, blokWrapper } = createRectangleSelection();
      const internal = rectangleSelection as unknown as {
        changingRectangle: (event?: Partial<MouseEvent>) => void;
        processScroll: (scrolled: EventTarget | null) => void;
        mousedown: boolean;
      };
      const page = { top: 0, extra: 0, inside: 0 };
      const spies: Mock[] = [];
      const chosen = new Set<number>();

      rectangleSelection.prepare();
      registerBlockArray(blockManager.blocks);
      vi.spyOn(blokWrapper, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, -page.top, 800, ROWS * 20 + page.extra));
      Array.from({ length: ROWS }).forEach((_, index) => {
        const holder = document.createElement('div');
        const measure = vi.fn(() => {
          const isLast = index === ROWS - 1;
          const above = index > 0 ? page.extra + (isLast ? 0 : page.inside) : 0;

          return new DOMRect(0, index * 20 - page.top + above, 800, 20 + (index === 0 ? page.extra + page.inside : 0));
        });

        holder.getBoundingClientRect = measure;
        spies.push(measure);
        blokWrapper.appendChild(holder);
        blockManager.blocks.push({ id: `b${index}`, holder, tool: { ownsChildren: false }, parentId: index % 5 === 4 ? `b${index - 1}` : null } as unknown as BlockType);
      });
      noteStructureChange();
      blockSelection.selectBlockByIndex.mockImplementation((index) => chosen.add(index));
      blockSelection.unSelectBlockByIndex.mockImplementation((index) => chosen.delete(index));
      internal.mousedown = true;
      internal.changingRectangle({ clientX: 100, clientY: (ROWS - 2) * 20 - 5 });

      return {
        move: (clientY) => internal.changingRectangle({ clientX: 100, clientY }),
        scroll: (by, scrolled = document) => {
          page.top += by;
          internal.processScroll(scrolled);
        },
        grow: () => {
          page.extra += 200;
        },
        /** The first block grows, but the page's size and end stay. */
        growInside: () => {
          page.inside += 200;

          return blockManager.blocks[0].holder;
        },
        reads: () => spies.reduce((total, spy) => total + spy.mock.calls.length, 0),
        lookups: () => blockManager.getBlockById.mock.calls.length,
        selected: () => chosen.size,
      };
    };

    it('measures a few blocks per move, not every block in the box', () => {
      const box = tallBox();
      const before = box.reads();

      box.move((ROWS - 1) * 20 - 5);
      box.scroll(10);

      expect(box.reads() - before).toBeLessThan(80);
    });

    it('measures no block in a table cell', () => {
      const { rectangleSelection, blockManager, blokWrapper } = createRectangleSelection();
      const internal = rectangleSelection as unknown as {
        changingRectangle: (event?: Partial<MouseEvent>) => void;
        mousedown: boolean;
      };
      const add = (id: string, parentId: string | null, inside: HTMLElement): Mock => {
        const holder = document.createElement('div');
        const measure = vi.fn(() => new DOMRect(0, 0, 800, 400));

        holder.getBoundingClientRect = measure;
        inside.appendChild(holder);
        blockManager.blocks.push({ id, name: 'x', holder, tool: { ownsChildren: id === 't' }, parentId } as unknown as BlockType);

        return measure;
      };

      rectangleSelection.prepare();
      vi.spyOn(blokWrapper, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 800, 400));
      add('t', null, blokWrapper);
      const cell = blockManager.blocks[0].holder.appendChild(document.createElement('div'));

      cell.setAttribute('data-blok-table-cell-blocks', '');
      const inCell = add('c', 't', cell);

      internal.mousedown = true;
      internal.changingRectangle({ clientX: 100, clientY: 100 });

      expect(rectangleSelection.isRectActivated()).toBe(true);
      expect(inCell).not.toHaveBeenCalled();
    });

    describe('while the box is still beside the editor', () => {
      /** An editor from x 200 to 1000 with a paragraph and a table, whose last column is scrolled out to x 1400. */
      const besideEditor = (): { move: (clientX: number) => void; crosses: () => boolean; line: Mock; inCells: Mock[] } => {
        const { rectangleSelection, blockManager, blokWrapper } = createRectangleSelection();
        const internal = rectangleSelection as unknown as {
          changingRectangle: (event?: Partial<MouseEvent>) => void;
          mousedown: boolean;
          rectCrossesBlocks: boolean;
          startX: number;
        };
        const add = (id: string, parentId: string | null, inside: HTMLElement, rect: DOMRect): Mock => {
          const holder = document.createElement('div');
          const measure = vi.fn(() => rect);

          holder.getBoundingClientRect = measure;
          inside.appendChild(holder);
          blockManager.blocks.push({ id, name: 'x', holder, tool: { ownsChildren: id === 't' }, parentId } as unknown as BlockType);

          return measure;
        };

        rectangleSelection.prepare();
        registerBlockArray(blockManager.blocks);
        vi.spyOn(blokWrapper, 'getBoundingClientRect').mockImplementation(() => new DOMRect(200, 0, 800, 400));
        const line = add('p', null, blokWrapper, new DOMRect(200, 0, 800, 40));

        add('t', null, blokWrapper, new DOMRect(200, 40, 800, 360));
        const grid = blockManager.blocks[1].holder.appendChild(document.createElement('div'));

        grid.setAttribute('data-blok-table-root', '');
        const inCells = Array.from({ length: 6 }, (_, at) => {
          const row = at % 2 === 0 ? grid.appendChild(document.createElement('div')) : grid.lastElementChild;
          const cell = document.createElement('div');
          const container = document.createElement('div');
          const rect = new DOMRect(at % 2 === 0 ? 200 : 800, 40 + 120 * Math.floor(at / 2), 600, 120);

          row?.setAttribute('data-blok-table-row', '');
          if (row instanceof HTMLElement) {
            row.getBoundingClientRect = (): DOMRect => new DOMRect(200, rect.top, 1200, 120);
          }
          cell.setAttribute('data-blok-table-cell', '');
          container.setAttribute('data-blok-table-cell-blocks', '');
          container.getBoundingClientRect = (): DOMRect => rect;
          row?.appendChild(cell).appendChild(container);

          return add(`c${at}`, 't', container, rect);
        });

        noteStructureChange();
        internal.mousedown = true;

        return {
          move: (clientX) => {
            internal.startX = clientX - 210;
            internal.changingRectangle({ clientX, clientY: 100 });
          },
          crosses: () => internal.rectCrossesBlocks,
          line,
          inCells,
        };
      };

      it('measures no block in a table cell', () => {
        const { move, crosses, inCells } = besideEditor();

        move(100);

        expect(crosses()).toBe(false);
        expect(inCells.map((measure) => measure.mock.calls.length)).toEqual(inCells.map(() => 0));
      });

      it('measures the width of the blocks once, not on every move', () => {
        const { move, line } = besideEditor();

        move(100);
        const before = line.mock.calls.length;

        Array.from({ length: 20 }, (_, at) => move(100 + at));

        // The search for blocks at the height of the box may still measure this one.
        expect(line.mock.calls.length - before).toBeLessThanOrEqual(20);
      });

      it('still reaches the blocks through the scrolled-out part of a wide table', () => {
        const { move, crosses } = besideEditor();

        move(1390);
        expect(crosses()).toBe(true);
        move(1650);
        expect(crosses()).toBe(false);
      });
    });

    it('does not compare the blocks in the box with each other', () => {
      const box = tallBox();
      const before = box.lookups();

      box.move((ROWS - 1) * 20 - 5);

      expect(box.lookups() - before).toBeLessThan(ROWS * 5);
    });

    it('measures again after an inner scroller moved or a block grew', () => {
      const box = tallBox();
      const first = box.reads();

      box.scroll(0, document.createElement('div'));
      expect(box.reads() - first).toBeGreaterThan(ROWS / 2);

      const selected = box.selected();

      box.grow();
      box.move((ROWS - 2) * 20 - 5);
      expect(box.selected()).toBeLessThan(selected);
    });

    it('sees a block change size while the page keeps its size and its end', () => {
      const observer = fakeResizeObserver();

      try {
        const box = tallBox();
        const selected = box.selected();

        observer.report(box.growInside());
        box.move((ROWS - 2) * 20 - 5);
        expect(box.selected()).toBeLessThan(selected);
      } finally {
        observer.restore();
      }
    });
  });

  it('measures the blocks before it moves the rectangle', () => {
    const { rectangleSelection } = createRectangleSelection();
    const internal = rectangleSelection as unknown as {
      trySelectNextBlock: () => void;
      changingRectangle: (event?: Partial<MouseEvent>) => void;
      overlayRectangle: HTMLDivElement;
      mousedown: boolean;
    };
    const shown: string[] = [];

    rectangleSelection.prepare();
    internal.mousedown = true;
    vi.spyOn(internal, 'trySelectNextBlock').mockImplementation(() => {
      shown.push(internal.overlayRectangle.style.display + internal.overlayRectangle.style.width);
    });
    internal.changingRectangle({ clientX: 50, clientY: 50 });
    internal.changingRectangle({ clientX: 90, clientY: 90 });

    expect(shown).toEqual(['none', 'block50px']);
    expect(internal.overlayRectangle.style.width).toBe('90px');
  });

  it('draws a point at the anchor while the pointer is on it', () => {
    const {
      rectangleSelection,
      blokWrapper,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    const internal = rectangleSelection as unknown as {
      updateRectangleSize: () => void;
      overlayRectangle: HTMLDivElement;
      startX: number;
      startY: number;
      mouseX: number;
      mouseY: number;
    };

    internal.overlayRectangle = blokWrapper.querySelector('[data-blok-testid="overlay-rectangle"]') as HTMLDivElement;
    // The anchor is relative to the redactor, which sits at client (30, 40).
    internal.startX = 150;
    internal.startY = 260;
    internal.mouseX = 180;
    internal.mouseY = 300;

    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 40, bottom: 840, left: 30, right: 830, width: 800, height: 800,
      x: 30, y: 40, toJSON: () => ({}),
    });

    // Window scroll is already inside the redactor's client rect; subtracting it again would misplace the point.
    const scrollXSpy = vi.spyOn(window, 'scrollX', 'get').mockReturnValue(10);
    const scrollYSpy = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(20);

    internal.updateRectangleSize();

    expect(internal.overlayRectangle.style.left).toBe('180px');
    expect(internal.overlayRectangle.style.top).toBe('300px');
    expect(internal.overlayRectangle.style.width).toBe('0px');
    expect(internal.overlayRectangle.style.height).toBe('0px');

    scrollXSpy.mockRestore();
    scrollYSpy.mockRestore();
  });

  it('draws the rectangle under the pointer when an ancestor re-anchors the fixed overlay', () => {
    const {
      rectangleSelection,
      blokWrapper,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    const internal = rectangleSelection as unknown as {
      updateRectangleSize: () => void;
      overlayRectangle: HTMLDivElement;
      startX: number;
      startY: number;
      mouseX: number;
      mouseY: number;
    };

    internal.overlayRectangle = blokWrapper.querySelector('[data-blok-testid="overlay-rectangle"]') as HTMLDivElement;

    /**
     * Regression: a `position: fixed` overlay only resolves against the viewport
     * when no ancestor establishes a containing block. Any ancestor with a
     * non-`none` transform/filter/contain/will-change re-anchors the overlay to
     * that ancestor's box. Here the overlay container is offset 12px right / 81px
     * down from the viewport origin (e.g. below a fixed header). The rectangle
     * must be drawn relative to that container so it still lands under the pointer.
     */
    const container = internal.overlayRectangle.parentElement as HTMLElement;

    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      top: 81,
      bottom: 81,
      left: 12,
      right: 12,
      width: 0,
      height: 0,
      x: 12,
      y: 81,
      toJSON: () => ({}),
    });

    internal.startX = 180;
    internal.startY = 300;
    internal.mouseX = 420;
    internal.mouseY = 520;

    internal.updateRectangleSize();

    expect(internal.overlayRectangle.style.left).toBe('168px'); // 180 - 12 (container left)
    expect(internal.overlayRectangle.style.top).toBe('219px'); // 300 - 81 (container top)
    expect(internal.overlayRectangle.style.width).toBe('240px'); // 420 - 180
    expect(internal.overlayRectangle.style.height).toBe('220px'); // 520 - 300
  });

  it('selects or unselects blocks based on rectangle overlap', () => {
    const {
      rectangleSelection,
      blockSelection,
      blockManager,
    } = createRectangleSelection();

    const firstBlock = { id: 'b0', selected: false } as unknown as BlockType & { selected: boolean };
    const secondBlock = { id: 'b1', selected: false } as unknown as BlockType & { selected: boolean };

    blockManager.blocks.push(firstBlock, secondBlock);

    const internal = rectangleSelection as unknown as {
      stackOfSelected: BlockType[];
      rectCrossesBlocks: boolean;
      inverseSelection: () => void;
    };

    internal.stackOfSelected.push(firstBlock, secondBlock);
    internal.rectCrossesBlocks = true;

    internal.inverseSelection();

    expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
    expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
    expect(blockSelection.unSelectBlockByIndex).not.toHaveBeenCalled();

    blockSelection.selectBlockByIndex.mockClear();
    firstBlock.selected = true;
    internal.rectCrossesBlocks = false;

    internal.inverseSelection();

    expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(0);
    expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(1);
    expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
  });

  it('unselects a lassoed block that a peer converted mid-drag once the lasso leaves it', () => {
    const {
      rectangleSelection,
      blockSelection,
      blockManager,
    } = createRectangleSelection();

    const holderAt = (top: number): HTMLDivElement => {
      const holder = document.createElement('div');

      holder.getBoundingClientRect = vi.fn(() => ({
        top, bottom: top + 50, left: 0, right: 800, width: 800, height: 50,
        x: 0, y: top, toJSON: () => ({}),
      }));

      return holder;
    };

    blockManager.blocks.push(
      { id: 'b0', holder: holderAt(0), parentId: null } as unknown as BlockType,
      { id: 'b1', holder: holderAt(50), parentId: null } as unknown as BlockType
    );

    const internal = rectangleSelection as unknown as {
      rectCrossesBlocks: boolean;
      trySelectNextBlock: () => void;
      startY: number;
      mouseY: number;
    };

    internal.rectCrossesBlocks = true;
    internal.startY = 25;
    internal.mouseY = 75;
    internal.trySelectNextBlock();

    // The peer converts b1: same id, new Block object in the same slot.
    blockManager.blocks.splice(1, 1, { id: 'b1', holder: holderAt(50), parentId: null } as unknown as BlockType);
    blockSelection.unSelectBlockByIndex.mockClear();

    internal.mouseY = 25;
    internal.trySelectNextBlock();

    expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(1);
  });

  it('does not lasso a block a peer deleted mid-drag when the peer re-adds its id', () => {
    const {
      rectangleSelection,
      blockSelection,
      blockManager,
    } = createRectangleSelection();

    const deleted = { id: 'b0', selected: false } as unknown as BlockType;
    const kept = { id: 'b1', selected: false } as unknown as BlockType;

    blockManager.blocks.push(kept);

    const internal = rectangleSelection as unknown as {
      stackOfSelected: BlockType[];
      rectCrossesBlocks: boolean;
      inverseSelection: () => void;
    };

    internal.stackOfSelected.push(deleted, kept);
    rectangleSelection.forgetRemovedBlock(deleted);
    blockManager.blocks.unshift({ id: 'b0', selected: false } as unknown as BlockType);
    internal.rectCrossesBlocks = true;

    internal.inverseSelection();

    expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
  });

  it('leaves the selection alone when the first stacked block was removed mid-drag', () => {
    const {
      rectangleSelection,
      blockSelection,
      blockManager,
    } = createRectangleSelection();

    const removed = { id: 'b0', selected: false } as unknown as BlockType;
    const kept = { id: 'b1', selected: false } as unknown as BlockType;

    blockManager.blocks.push(kept);

    const internal = rectangleSelection as unknown as {
      stackOfSelected: BlockType[];
      rectCrossesBlocks: boolean;
      inverseSelection: () => void;
    };

    internal.stackOfSelected.push(removed, kept);
    internal.rectCrossesBlocks = true;

    internal.inverseSelection();

    expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
    expect(blockSelection.unSelectBlockByIndex).not.toHaveBeenCalled();
  });

  it('updates rectangle size based on cursor position', () => {
    const {
      rectangleSelection,
      blokWrapper,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    const internal = rectangleSelection as unknown as {
      overlayRectangle: HTMLDivElement;
      startX: number;
      startY: number;
      mouseX: number;
      mouseY: number;
      updateRectangleSize: () => void;
    };

    internal.overlayRectangle = blokWrapper.querySelector('[data-blok-testid="overlay-rectangle"]') as HTMLDivElement;
    internal.startX = 100;
    internal.startY = 150;
    internal.mouseX = 200;
    internal.mouseY = 250;

    internal.updateRectangleSize();

    expect(internal.overlayRectangle.style.left).toBe('100px');
    expect(internal.overlayRectangle.style.top).toBe('150px');
    expect(internal.overlayRectangle.style.width).toBe('100px');
    expect(internal.overlayRectangle.style.height).toBe('100px');
  });

  it('activates rectangle selection and updates state when cursor moves with pressed mouse', () => {
    const {
      rectangleSelection,
      toolbar,
      blokWrapper,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    const internal = rectangleSelection as unknown as {
      changingRectangle: (event: MouseEvent) => void;
      mousedown: boolean;
      isRectSelectionActivated: boolean;
      overlayRectangle: HTMLDivElement;
    };

    internal.mousedown = true;
    internal.isRectSelectionActivated = false;
    internal.overlayRectangle = blokWrapper.querySelector('[data-blok-testid="overlay-rectangle"]') as HTMLDivElement;

    const trySelectSpy = vi.spyOn(
      rectangleSelection as unknown as { trySelectNextBlock: (index: number) => void },
      'trySelectNextBlock'
    );
    const inverseSpy = vi.spyOn(
      rectangleSelection as unknown as { inverseSelection: () => void },
      'inverseSelection'
    );

    window.getSelection()?.selectAllChildren(document.body);

    internal.changingRectangle({
      clientX: 200,
      clientY: 220,
    } as MouseEvent);

    expect(internal.isRectSelectionActivated).toBe(true);
    expect(internal.overlayRectangle.style.display).toBe('block');
    expect(toolbar.close).toHaveBeenCalled();
    expect(trySelectSpy).toHaveBeenCalledWith();
    expect(inverseSpy).toHaveBeenCalled();
    expect(window.getSelection()?.rangeCount).toBe(0);
  });

  describe('a drag that moves the band without a block under the pointer', () => {
    /**
     * Four 50px rows (0-200) across the editor. `scrollBy` moves the redactor
     * and every row up together, as a real scroll does.
     */
    const seedRows = (blockManager: BlockManagerModuleMock, blokWrapper: HTMLDivElement): { scrollBy: (amount: number) => void } => {
      const offset = { value: 0 };
      const rectAt = (top: number, height: number): DOMRect => ({
        top: top - offset.value,
        bottom: top + height - offset.value,
        left: 0,
        right: 800,
        width: 800,
        height,
        x: 0,
        y: top - offset.value,
        toJSON: () => ({}),
      });

      vi.spyOn(blokWrapper, 'getBoundingClientRect').mockImplementation(() => rectAt(0, 1000));

      for (let i = 0; i < 4; i++) {
        const holder = document.createElement('div');

        holder.getBoundingClientRect = vi.fn(() => rectAt(i * 50, 50));
        blockManager.blocks.push({ id: `b${i}`, holder, parentId: null } as unknown as BlockType);
      }

      return {
        scrollBy: (amount: number): void => {
          offset.value += amount;
        },
      };
    };

    type DragInternals = {
      changingRectangle: (event?: Pick<MouseEvent, 'clientX' | 'clientY'>) => void;
      processMouseMove: (event: MouseEvent) => void;
      mousedown: boolean;
      isRectSelectionActivated: boolean;
      overlayRectangle: HTMLDivElement;
      startX: number;
      startY: number;
    };

    const pressAt = (rectangleSelection: RectangleSelection, startX: number, startY: number): DragInternals => {
      const internal = rectangleSelection as unknown as DragInternals;

      internal.mousedown = true;
      internal.isRectSelectionActivated = false;
      internal.startX = startX;
      internal.startY = startY;

      return internal;
    };

    it('selects every crossed row when the pointer is below the last block', () => {
      const { rectangleSelection, blockManager, blockSelection, blokWrapper } = createRectangleSelection();

      rectangleSelection.prepare();
      seedRows(blockManager, blokWrapper);

      // Nothing at the pointer's row: the old probe stopped selection here.
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(null);

      const internal = pressAt(rectangleSelection, 100, 25);

      internal.changingRectangle({ clientX: 100, clientY: 400 });

      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(3);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
    });

    it('ends the gesture on a move with the primary button released, but not on leaving the body', () => {
      const { rectangleSelection, blockManager, blokWrapper } = createRectangleSelection();

      rectangleSelection.prepare();
      seedRows(blockManager, blokWrapper);

      const internal = pressAt(rectangleSelection, 100, 25);

      internal.processMouseMove(new MouseEvent('mousemove', { clientX: 100, clientY: 75, buttons: 1 }));
      document.body.dispatchEvent(new MouseEvent('mouseleave'));

      // A band dragged below a short page leaves the body and must live on.
      expect(internal.mousedown).toBe(true);
      expect(internal.isRectSelectionActivated).toBe(true);
      expect(internal.overlayRectangle.style.display).toBe('block');

      internal.processMouseMove(new MouseEvent('mousemove', { clientX: 100, clientY: 75, buttons: 0 }));

      expect(internal.mousedown).toBe(false);
      expect(internal.isRectSelectionActivated).toBe(false);
      expect(internal.overlayRectangle.style.display).toBe('none');
    });

    it('grows the band over content a scroll brings under the still pointer', () => {
      const { rectangleSelection, blockManager, blockSelection, blokWrapper } = createRectangleSelection();

      rectangleSelection.prepare();

      const page = seedRows(blockManager, blokWrapper);
      const internal = pressAt(rectangleSelection, 100, 25);

      internal.changingRectangle({ clientX: 100, clientY: 75 });
      blockSelection.selectBlockByIndex.mockClear();

      page.scrollBy(100);
      // An overflow box's scroll does not bubble; only a capture listener on document hears it.
      blokWrapper.dispatchEvent(new Event('scroll'));

      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(3);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
      // The anchor scrolled with its row, so the rows above stay in the band.
      expect(blockSelection.unSelectBlockByIndex).not.toHaveBeenCalledWith(0);
      expect(blockSelection.unSelectBlockByIndex).not.toHaveBeenCalledWith(1);
    });

    it('takes the band\'s final corner from the mouseup itself before ending', () => {
      const { rectangleSelection, blockManager, blockSelection, blokWrapper } = createRectangleSelection();

      rectangleSelection.prepare();
      seedRows(blockManager, blokWrapper);

      const internal = pressAt(rectangleSelection, 100, 25);

      internal.changingRectangle({ clientX: 100, clientY: 30 });
      blockSelection.selectBlockByIndex.mockClear();

      document.dispatchEvent(new MouseEvent('mouseup', { clientX: 100, clientY: 125 }));

      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
      expect(internal.mousedown).toBe(false);
      expect(internal.isRectSelectionActivated).toBe(false);
    });
  });

  it('clears selection state on mouse up', () => {
    const {
      rectangleSelection,
      blokWrapper,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    const internal = rectangleSelection as unknown as {
      processMouseUp: () => void;
      mousedown: boolean;
      startX: number;
      startY: number;
      isRectSelectionActivated: boolean;
      overlayRectangle: HTMLDivElement;
    };

    internal.mousedown = true;
    internal.startX = 100;
    internal.startY = 200;
    internal.isRectSelectionActivated = true;
    internal.overlayRectangle = blokWrapper.querySelector('[data-blok-testid="overlay-rectangle"]') as HTMLDivElement;
    internal.overlayRectangle.style.display = 'block';

    internal.processMouseUp();

    expect(internal.mousedown).toBe(false);
    expect(internal.startX).toBe(0);
    expect(internal.startY).toBe(0);
    expect(internal.isRectSelectionActivated).toBe(false);
    expect(internal.overlayRectangle.style.display).toBe('none');
  });

  it('extends selection to skipped blocks in downward direction', () => {
    const {
      rectangleSelection,
      blockSelection,
      blockManager,
    } = createRectangleSelection();

    // Populate blocks with sequential vertical positions (50px each)
    for (let i = 0; i < 5; i++) {
      const holder = document.createElement('div');

      holder.getBoundingClientRect = vi.fn(() => ({
        top: i * 50, bottom: (i + 1) * 50, left: 0, right: 800, width: 800, height: 50,
        x: 0, y: i * 50, toJSON: () => ({}),
      }));
      blockManager.blocks.push({ id: `b${i}`, holder, parentId: null } as unknown as BlockType);
    }

    const internal = rectangleSelection as unknown as {
      stackOfSelected: BlockType[];
      rectCrossesBlocks: boolean;
      anchorBlockIndex: number | null;
      trySelectNextBlock: (index: number) => void;
      startY: number;
      mouseY: number;
    };

    internal.rectCrossesBlocks = true;

    // Start selection at block 0, expand to 1
    internal.startY = 25;  // anchor at block 0 center (0-50)
    internal.mouseY = 25;
    internal.trySelectNextBlock(0);
    internal.mouseY = 75;  // block 1 center (50-100)
    internal.trySelectNextBlock(1);
    blockSelection.selectBlockByIndex.mockClear();

    // Jump to block 4 (skipping 2, 3)
    internal.mouseY = 225;  // block 4 center (200-250)
    internal.trySelectNextBlock(4);

    expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([0, 1, 2, 3, 4]);
    expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
    expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(3);
    expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(4);
  });

  it('shrinks selection stack when cursor moves backwards', () => {
    const {
      rectangleSelection,
      blockSelection,
      blockManager,
    } = createRectangleSelection();

    // Populate blocks with sequential vertical positions (50px each)
    for (let i = 0; i < 4; i++) {
      const holder = document.createElement('div');

      holder.getBoundingClientRect = vi.fn(() => ({
        top: i * 50, bottom: (i + 1) * 50, left: 0, right: 800, width: 800, height: 50,
        x: 0, y: i * 50, toJSON: () => ({}),
      }));
      blockManager.blocks.push({ id: `b${i}`, holder, parentId: null } as unknown as BlockType);
    }

    const internal = rectangleSelection as unknown as {
      stackOfSelected: BlockType[];
      rectCrossesBlocks: boolean;
      anchorBlockIndex: number | null;
      trySelectNextBlock: (index: number) => void;
      startY: number;
      mouseY: number;
    };

    internal.rectCrossesBlocks = true;

    // Build up selection from 0 to 3
    internal.startY = 25;  // anchor at block 0 center (0-50)
    internal.mouseY = 25;
    internal.trySelectNextBlock(0);
    internal.mouseY = 75;  // block 1 center (50-100)
    internal.trySelectNextBlock(1);
    internal.mouseY = 125;  // block 2 center (100-150)
    internal.trySelectNextBlock(2);
    internal.mouseY = 175;  // block 3 center (150-200)
    internal.trySelectNextBlock(3);
    blockSelection.selectBlockByIndex.mockClear();
    blockSelection.unSelectBlockByIndex.mockClear();

    // Shrink back to 1
    internal.mouseY = 75;  // block 1 center
    internal.trySelectNextBlock(1);

    expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([0, 1]);
    expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(3);
    expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(2);
  });

  it('unselects the right block when a block is inserted above the selection mid-drag', () => {
    const {
      rectangleSelection,
      blockSelection,
      blockManager,
    } = createRectangleSelection();

    for (let i = 0; i < 3; i++) {
      const holder = document.createElement('div');

      holder.getBoundingClientRect = vi.fn(() => ({
        top: i * 50, bottom: (i + 1) * 50, left: 0, right: 800, width: 800, height: 50,
        x: 0, y: i * 50, toJSON: () => ({}),
      }));
      blockManager.blocks.push({ id: `b${i}`, holder, parentId: null } as unknown as BlockType);
    }

    const internal = rectangleSelection as unknown as {
      rectCrossesBlocks: boolean;
      trySelectNextBlock: () => void;
      startY: number;
      mouseY: number;
    };

    internal.rectCrossesBlocks = true;
    internal.startY = 25;
    internal.mouseY = 75;
    internal.trySelectNextBlock();

    // A remote peer inserts an off-screen block at the top between two mousemoves.
    const insertedHolder = document.createElement('div');

    insertedHolder.getBoundingClientRect = vi.fn(() => ({
      top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}),
    }));
    blockManager.blocks.unshift({ id: 'inserted', holder: insertedHolder, parentId: null } as unknown as BlockType);
    blockSelection.selectBlockByIndex.mockClear();
    blockSelection.unSelectBlockByIndex.mockClear();

    // The lasso shrinks back to b0 (now at index 1): b1 (now at index 2) leaves it.
    internal.mouseY = 25;
    internal.trySelectNextBlock();

    expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(2);
    expect(blockSelection.unSelectBlockByIndex).not.toHaveBeenCalledWith(0);
    expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
  });

  it('attaches mousedown listener to document.body instead of container', () => {
    const {
      rectangleSelection,
    } = createRectangleSelection();

    const documentAddListenerSpy = vi.spyOn(document.body, 'addEventListener');

    rectangleSelection.prepare();

    const mousedownCalls = documentAddListenerSpy.mock.calls.filter(
      (call) => call[0] === 'mousedown'
    );

    expect(mousedownCalls.length).toBeGreaterThan(0);

    documentAddListenerSpy.mockRestore();
  });

  it('starts selection when pointer Y is within editor vertical bounds', () => {
    const {
      rectangleSelection,
      blokWrapper,
      modules,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    // Set blokWrapper as the redactor in the UI nodes
    if (modules.UI) {
      modules.UI.nodes.redactor = blokWrapper;
    }

    // Mock editor bounds: top=100, bottom=500
    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      bottom: 500,
      left: 200,
      right: 600,
      width: 400,
      height: 400,
      x: 200,
      y: 100,
      toJSON: () => ({}),
    });

    // Point outside editor horizontally (x=50) but within vertical range (y=300)
    const outsideElement = document.createElement('div');
    document.body.appendChild(outsideElement);
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(outsideElement);

    const internal = rectangleSelection as unknown as { mousedown: boolean };

    // pageY=300 is within editor's vertical range (100-500)
    rectangleSelection.startSelection(50, 300);

    expect(internal.mousedown).toBe(true);
  });

  it('ignores selection when pointer Y is outside editor vertical bounds', () => {
    const {
      rectangleSelection,
      blokWrapper,
      modules,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    // Set blokWrapper as the redactor in the UI nodes
    if (modules.UI) {
      modules.UI.nodes.redactor = blokWrapper;
    }

    // Mock editor bounds: top=100, bottom=500
    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      bottom: 500,
      left: 200,
      right: 600,
      width: 400,
      height: 400,
      x: 200,
      y: 100,
      toJSON: () => ({}),
    });

    const outsideElement = document.createElement('div');
    document.body.appendChild(outsideElement);
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(outsideElement);

    const internal = rectangleSelection as unknown as { mousedown: boolean };

    // pageY=50 is above editor's vertical range (100-500)
    rectangleSelection.startSelection(50, 50);

    expect(internal.mousedown).toBe(false);

    // pageY=600 is below editor's vertical range
    rectangleSelection.startSelection(50, 600);

    expect(internal.mousedown).toBe(false);
  });

  it('preserves existing selection when Shift key is held during selection start', () => {
    const {
      rectangleSelection,
      blockSelection,
      blokWrapper,
      modules,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    // Set blokWrapper as the redactor in the UI nodes
    if (modules.UI) {
      modules.UI.nodes.redactor = blokWrapper;
    }

    // Mock editor bounds
    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 1000,
      left: 0,
      right: 800,
      width: 800,
      height: 1000,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const internal = rectangleSelection as unknown as {
      stackOfSelected: BlockType[];
      mousedown: boolean;
    };

    // Pre-populate selection stack
    const stacked = [{ id: 'b0' }, { id: 'b1' }] as unknown as BlockType[];

    internal.stackOfSelected = [...stacked];
    blockSelection.allBlocksSelected = true;

    const startTarget = document.createElement('div');
    blokWrapper.appendChild(startTarget);
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(startTarget);

    // Start selection with Shift key
    rectangleSelection.startSelection(120, 240, true);

    // stackOfSelected should NOT be cleared
    expect(internal.stackOfSelected).toEqual(stacked);
    // allBlocksSelected should NOT be reset
    expect(blockSelection.allBlocksSelected).toBe(true);
    expect(internal.mousedown).toBe(true);
  });

  it('clears existing selection when Shift key is not held', () => {
    const {
      rectangleSelection,
      blockSelection,
      blokWrapper,
      modules,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    // Set blokWrapper as the redactor in the UI nodes
    if (modules.UI) {
      modules.UI.nodes.redactor = blokWrapper;
    }

    // Mock editor bounds
    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 1000,
      left: 0,
      right: 800,
      width: 800,
      height: 1000,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const internal = rectangleSelection as unknown as {
      stackOfSelected: BlockType[];
      mousedown: boolean;
    };

    // Pre-populate selection stack
    const stacked = [{ id: 'b0' }, { id: 'b1' }] as unknown as BlockType[];

    internal.stackOfSelected = [...stacked];
    blockSelection.allBlocksSelected = true;

    const startTarget = document.createElement('div');
    blokWrapper.appendChild(startTarget);
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(startTarget);

    // Start selection without Shift key
    rectangleSelection.startSelection(120, 240, false);

    // stackOfSelected should be cleared
    expect(internal.stackOfSelected).toEqual([]);
    // allBlocksSelected should be reset
    expect(blockSelection.allBlocksSelected).toBe(false);
    expect(internal.mousedown).toBe(true);
  });

  describe('toolbar close on horizontal bounds', () => {
    it('does not close toolbar when click is outside content area but inside redactor', () => {
      const {
        rectangleSelection,
        toolbar,
        blokWrapper,
        modules,
      } = createRectangleSelection();

      rectangleSelection.prepare();

      if (modules.UI) {
        modules.UI.nodes.redactor = blokWrapper;

        // Content area is narrower (200-600) than redactor (0-800)
        (modules.UI as unknown as Record<string, unknown>).contentRect = {
          top: 0,
          bottom: 500,
          left: 200,
          right: 600,
          width: 400,
          height: 500,
          x: 200,
          y: 0,
          toJSON: () => ({}),
        };
      }

      // Redactor is full-width (0-800)
      vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
        top: 0,
        bottom: 500,
        left: 0,
        right: 800,
        width: 800,
        height: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

      const startTarget = document.createElement('div');
      blokWrapper.appendChild(startTarget);
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(startTarget);

      // Click at x=50, which is inside redactor (0-800) but outside content (200-600)
      rectangleSelection.startSelection(50, 250);

      expect(toolbar.close).not.toHaveBeenCalled();
    });

    it('closes toolbar on first mousemove when click is within content area horizontal bounds', () => {
      const {
        rectangleSelection,
        toolbar,
        blokWrapper,
        modules,
      } = createRectangleSelection();

      rectangleSelection.prepare();

      if (modules.UI) {
        modules.UI.nodes.redactor = blokWrapper;

        // Content area is 200-600
        (modules.UI as unknown as Record<string, unknown>).contentRect = {
          top: 0,
          bottom: 500,
          left: 200,
          right: 600,
          width: 400,
          height: 500,
          x: 200,
          y: 0,
          toJSON: () => ({}),
        };
      }

      vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
        top: 0,
        bottom: 500,
        left: 0,
        right: 800,
        width: 800,
        height: 500,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

      const startTarget = document.createElement('div');
      blokWrapper.appendChild(startTarget);
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(startTarget);

      const internal = rectangleSelection as unknown as {
        mousedown: boolean;
        pendingToolbarClose: boolean;
        processMouseMove: (event: MouseEvent) => void;
      };

      // Click at x=300, which is inside content (200-600)
      rectangleSelection.startSelection(300, 250);

      // Toolbar close is deferred — not called immediately on startSelection
      expect(toolbar.close).not.toHaveBeenCalled();
      // But the pending flag must be set
      expect(internal.pendingToolbarClose).toBe(true);
      expect(internal.mousedown).toBe(true);

      // On the first mousemove the toolbar IS closed and the flag cleared
      internal.processMouseMove(new MouseEvent('mousemove', { clientX: 310, clientY: 250, buttons: 1 }));
      expect(toolbar.close).toHaveBeenCalled();
      expect(internal.pendingToolbarClose).toBe(false);
    });
  });

  describe('cancelActiveSelection', () => {
    it('clears active selection state', () => {
      const { rectangleSelection } = createRectangleSelection();

      // Start a selection
      rectangleSelection.startSelection(100, 100, false);

      // Cancel it
      rectangleSelection.cancelActiveSelection();

      expect(rectangleSelection.isRectActivated()).toBe(false);
    });

    it('is safe to call when no selection active', () => {
      const { rectangleSelection } = createRectangleSelection();

      expect(() => {
        rectangleSelection.cancelActiveSelection();
      }).not.toThrow();
    });

    it('clears mousedown flag', () => {
      const { rectangleSelection } = createRectangleSelection();

      rectangleSelection.startSelection(100, 100, false);
      rectangleSelection.cancelActiveSelection();

      // Verify internal state is reset by trying to start a new selection
      rectangleSelection.startSelection(200, 200, false);
      expect(rectangleSelection.isRectActivated()).toBe(false);
    });
  });

  describe('visual-position-based selection', () => {
    /**
     * Helper to create a block stub with mocked getBoundingClientRect for visual position tests
     */
    const createBlockWithPosition = (
      id: string,
      top: number,
      height: number,
      parentId: string | null = null
    ): BlockType => {
      const holder = document.createElement('div');

      holder.getBoundingClientRect = vi.fn(() => ({
        top,
        bottom: top + height,
        left: 100,
        right: 700,
        width: 600,
        height,
        x: 100,
        y: top,
        toJSON: () => ({}),
      }));

      return {
        id,
        name: 'paragraph',
        holder,
        parentId,
        tool: { ownsChildren: false },
      } as unknown as BlockType;
    };

    /**
     * Gives a column list the slot its columns mount into, from `slotTop` to its
     * bottom. Above the slot is the list's own padding, its own line.
     */
    const withColumnsSlot = (list: BlockType, slotTop: number): void => {
      const rect = list.holder.getBoundingClientRect();
      const slot = document.createElement('div');

      list.holder.setAttribute('data-blok-element', '');
      slot.setAttribute('data-blok-nested-blocks', '');
      slot.getBoundingClientRect = vi.fn(() => new DOMRect(rect.left, slotTop, rect.width, rect.bottom - slotTop));
      list.holder.appendChild(slot);
    };

    describe('trySelectNextBlock uses visual positions', () => {
      it('excludes blocks with zero height (hidden/collapsed) from selection', () => {
        const {
          rectangleSelection,
          blockManager,
          blockSelection,
        } = createRectangleSelection();

        const block0 = createBlockWithPosition('b0', 0, 50);
        const block1 = createBlockWithPosition('b1', 50, 30);
        const block2 = createBlockWithPosition('b2', 0, 0); // hidden — zero height
        const block3 = createBlockWithPosition('b3', 80, 50);

        blockManager.blocks.push(block0, block1, block2, block3);

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          anchorBlockIndex: number | null;
          trySelectNextBlock: (index: number) => void;
          stackOfSelected: BlockType[];
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;

        // block0: 0-50, block1: 50-80, block2: 0-0 (hidden), block3: 80-130
        internal.startY = 25;   // anchor at block 0 center
        internal.mouseY = 25;
        internal.trySelectNextBlock(0);
        internal.mouseY = 105;  // block 3 center (80+25=105)
        internal.trySelectNextBlock(3);

        // Block 2 has zero height and should NOT be selected
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(2);
        // Blocks 0, 1, 3 should be selected (they are visually in range)
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(3);
      });

      /**
       * Nested-block tools keep their children in the same flat block array, and
       * every child holder is visually INSIDE its root's holder. A lasso that
       * crosses the root therefore overlapped the root AND all of its children,
       * selecting a 3x3 table as 1 + 9 + ... blocks. Duplicating that selection
       * then duplicated the table AND its cell blocks again.
       */
      it('selects only the root block when the band crosses a table (not its cell blocks)', () => {
        const {
          rectangleSelection,
          blockManager,
          blockSelection,
        } = createRectangleSelection();

        const paragraph = createBlockWithPosition('paragraph', 0, 50);
        const table = createBlockWithPosition('table', 50, 150);
        // Cell paragraphs live at the TAIL of the flat array, inside the table's box
        const cell1 = createBlockWithPosition('cell-1', 60, 40, 'table');
        const cell2 = createBlockWithPosition('cell-2', 100, 40, 'table');
        const cell3 = createBlockWithPosition('cell-3', 140, 40, 'table');

        blockManager.blocks.push(paragraph, table, cell1, cell2, cell3);

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          anchorBlockIndex: number | null;
          trySelectNextBlock: (index: number) => void;
          stackOfSelected: BlockType[];
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;

        // Band from the paragraph down through the whole table
        internal.startY = 25;
        internal.mouseY = 25;
        internal.trySelectNextBlock(0);
        internal.mouseY = 190;
        internal.trySelectNextBlock(1);

        expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([0, 1]);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(2);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(3);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(4);
      });

      /** A band over a block in a column selects that block, never the column or its list (RULES C5). */
      it('selects the blocks inside a column layout, never the layout containers', () => {
        const {
          rectangleSelection,
          blockManager,
          blockSelection,
        } = createRectangleSelection();

        const columnList = Object.assign(
          createBlockWithPosition('column_list', 0, 120),
          { name: 'column_list', tool: { ownsChildren: true } }
        );
        const column = Object.assign(
          createBlockWithPosition('column', 0, 120, 'column_list'),
          { name: 'column', tool: { ownsChildren: false } }
        );
        const columnChild = createBlockWithPosition('column-child', 10, 40, 'column');

        withColumnsSlot(columnList, 10);
        blockManager.blocks.push(columnList, column, columnChild);

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          trySelectNextBlock: () => void;
          stackOfSelected: BlockType[];
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;

        // A straight band over the column (100..700): in a column only the rows under it count.
        Object.assign(internal, { startX: 150, mouseX: 150 });
        internal.startY = 15;
        internal.mouseY = 15;
        internal.trySelectNextBlock();
        internal.mouseY = 115;
        internal.trySelectNextBlock();

        expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([2]);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(0);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(1);
      });

      it('selects the root table even when the lasso is anchored on a cell block', () => {
        const {
          rectangleSelection,
          blockManager,
          blockSelection,
        } = createRectangleSelection();

        const table = createBlockWithPosition('table', 0, 150);
        const cell1 = createBlockWithPosition('cell-1', 10, 40, 'table');
        const cell2 = createBlockWithPosition('cell-2', 60, 40, 'table');

        blockManager.blocks.push(table, cell1, cell2);

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          trySelectNextBlock: (index: number) => void;
          stackOfSelected: BlockType[];
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;

        internal.startY = 20;
        internal.mouseY = 20;
        internal.trySelectNextBlock(1);
        internal.mouseY = 140;
        internal.trySelectNextBlock(2);

        expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([0]);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(1);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(2);
      });

      it('excludes blocks that are visually outside the anchor-to-current range', () => {
        const {
          rectangleSelection,
          blockManager,
          blockSelection,
        } = createRectangleSelection();

        // Block 2 has indices within [0, 3] but is visually far below
        const block0 = createBlockWithPosition('b0', 0, 50);     // top=0, bottom=50
        const block1 = createBlockWithPosition('b1', 50, 30);    // top=50, bottom=80
        const block2 = createBlockWithPosition('b2', 500, 50);   // top=500, bottom=550 (far below)
        const block3 = createBlockWithPosition('b3', 80, 50);    // top=80, bottom=130

        blockManager.blocks.push(block0, block1, block2, block3);

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          anchorBlockIndex: number | null;
          trySelectNextBlock: (index: number) => void;
          stackOfSelected: BlockType[];
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;

        // block0: 0-50, block1: 50-80, block2: 500-550 (far below), block3: 80-130
        internal.startY = 25;   // anchor at block 0 center
        internal.mouseY = 25;
        internal.trySelectNextBlock(0);
        internal.mouseY = 105;  // block 3 center (80+25=105)
        internal.trySelectNextBlock(3);

        // Visual range: top=0 (block 0) to bottom=130 (block 3)
        // Block 2 at top=500 is visually outside this range
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(3);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(2);
      });

      /**
       * Superseded by the top-level-only lasso law. Nested children's holders are
       * mounted INSIDE their parent's holder (BlockHierarchy.setBlockParent), so a
       * band that reaches a child always overlaps its root too — selecting both
       * meant Duplicate duplicated the container AND its children again. The root
       * block now represents its whole subtree.
       */
      it('selects the toggle root and not its children when the band reaches into a toggle', () => {
        const {
          rectangleSelection,
          blockManager,
          blockSelection,
        } = createRectangleSelection();

        // Simulates: paragraph, toggle heading, toggle child, toggle child, paragraph
        const block0 = createBlockWithPosition('paragraph-1', 0, 50);
        const block1 = createBlockWithPosition('toggle-1', 50, 30, null);
        const block2 = createBlockWithPosition('child-1', 80, 50, 'toggle-1');
        const block3 = createBlockWithPosition('child-2', 130, 50, 'toggle-1');
        const block4 = createBlockWithPosition('paragraph-2', 180, 50);

        blockManager.blocks.push(block0, block1, block2, block3, block4);

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          anchorBlockIndex: number | null;
          trySelectNextBlock: (index: number) => void;
          stackOfSelected: BlockType[];
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;

        // Anchor at block 0, pointer on the toggle child at index 3: the lasso
        // must select the containing root rather than the child.
        // block0: 0-50, block1: 50-80, block2: 80-130, block3: 130-180, block4: 180-230
        internal.startY = 25;   // anchor at block 0 center
        internal.mouseY = 25;
        internal.trySelectNextBlock(0);
        internal.mouseY = 155;  // block 3 center (130+25=155)
        internal.trySelectNextBlock(3);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
        // Toggle children are represented by their root — never selected alongside it
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(2);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(3);
        // Block 4 is outside the visual range
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(4);
      });
    });

    /**
     * A container's holder spans its whole subtree, so a band crossing only a
     * CHILD's row also crosses the container. Which one the lasso selects must
     * match what the ⠿ handle on that row points at (resolveHoveredBlockWrapper):
     * the container only owns the rows it renders ITSELF — everything below its
     * nested-children slot belongs to the child on that line.
     */
    describe('a band inside a container selects the child on that line', () => {
      /**
       * Toggle heading whose own title line is `top..childrenTop` and whose
       * children live in a real [data-blok-nested-blocks] slot below it.
       */
      const createContainerWithChildrenSlot = (
        id: string,
        top: number,
        height: number,
        childrenTop: number,
        options: { name?: string; parentId?: string | null; ownsChildren?: boolean } = {}
      ): BlockType => {
        const block = createBlockWithPosition(id, top, height, options.parentId ?? null);
        const slot = document.createElement('div');

        block.holder.setAttribute('data-blok-element', '');

        slot.setAttribute('data-blok-nested-blocks', '');
        slot.getBoundingClientRect = vi.fn(() => ({
          top: childrenTop,
          bottom: top + height,
          left: 100,
          right: 700,
          width: 600,
          height: top + height - childrenTop,
          x: 100,
          y: childrenTop,
          toJSON: () => ({}),
        }));
        block.holder.appendChild(slot);

        return Object.assign(block, {
          name: options.name ?? 'header',
          tool: { ownsChildren: options.ownsChildren ?? false },
        });
      };

      /**
       * Toggle heading (50-300, title 50-80) containing a table (80-130) whose
       * own cell blocks (85-125) are tool-owned, then a plain child paragraph.
       */
      const seedToggleWithTable = (blockManager: BlockManagerModuleMock): void => {
        const paragraphAbove = createBlockWithPosition('paragraph-1', 0, 50);
        const toggle = createContainerWithChildrenSlot('toggle-1', 50, 250, 80);
        const table = Object.assign(
          createBlockWithPosition('table-1', 80, 50, 'toggle-1'),
          { name: 'table', tool: { ownsChildren: true } }
        );
        const cell = createBlockWithPosition('cell-1', 85, 40, 'table-1');
        const childParagraph = createBlockWithPosition('child-1', 130, 50, 'toggle-1');
        const paragraphBelow = createBlockWithPosition('paragraph-2', 300, 50);

        blockManager.blocks.push(paragraphAbove, toggle, table, cell, childParagraph, paragraphBelow);
      };

      const dragBand = (rectangleSelection: RectangleSelection, from: number, to: number, index: number): void => {
        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          trySelectNextBlock: (index: number) => void;
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;
        internal.startY = from;
        internal.mouseY = from;
        internal.trySelectNextBlock(index);
        internal.mouseY = to;
        internal.trySelectNextBlock(index);
      };

      it('selects the nested table, not the toggle heading, when the band only crosses the table row', () => {
        const { rectangleSelection, blockManager, blockSelection } = createRectangleSelection();

        seedToggleWithTable(blockManager);

        dragBand(rectangleSelection, 95, 100, 3);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(1);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(3);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(4);
      });

      it('selects a plain toggle child, not the toggle heading, when the band only crosses that child', () => {
        const { rectangleSelection, blockManager, blockSelection } = createRectangleSelection();

        seedToggleWithTable(blockManager);

        dragBand(rectangleSelection, 145, 150, 4);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(4);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(1);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(2);
      });

      it('still selects the toggle heading alone when the band crosses its own title line', () => {
        const { rectangleSelection, blockManager, blockSelection } = createRectangleSelection();

        seedToggleWithTable(blockManager);

        dragBand(rectangleSelection, 60, 150, 1);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(2);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(4);
      });

      /**
       * The gutter (the redactor's own inline padding, where the +/⠿ controls
       * float) belongs to the row beside it. A NESTED row's content column
       * starts further right than its container's, so measuring only the
       * content box made every nested row horizontally unreachable from the
       * gutter — the lasso then matched the container alone.
       */
      it('reaches a nested row from a band drawn entirely in the gutter', () => {
        const { rectangleSelection, blockManager, blockSelection, blokWrapper, modules } = createRectangleSelection();

        if (modules.UI) {
          modules.UI.nodes.redactor = blokWrapper;
        }

        vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
          top: 0, bottom: 500, left: 40, right: 760, width: 720, height: 500,
          x: 40, y: 0, toJSON: () => ({}),
        });

        seedToggleWithTable(blockManager);

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          trySelectNextBlock: (index: number) => void;
          startX: number;
          mouseX: number;
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;
        // Band drawn in the gutter only: x 50..90, left of every block's content (100..700).
        internal.startX = 50;
        internal.mouseX = 90;
        internal.startY = 95;
        internal.mouseY = 95;
        internal.trySelectNextBlock(3);
        internal.mouseY = 100;
        internal.trySelectNextBlock(3);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(1);
      });

      /** A band over the rows of a column selects those rows, not the list (RULES C5). */
      // Notion r6 item 5: a straight band over the left column takes only its rows.
      it('takes only the rows of the column a straight band runs over', () => {
        const { rectangleSelection, blockManager, blockSelection } = createRectangleSelection();
        const rect = (el: HTMLElement, left: number, top: number, width: number, height: number): void => {
          vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, top, width, height));
        };
        const row = Object.assign(createBlockWithPosition('row-1', 0, 100), { name: 'column_list', tool: { ownsChildren: true, isLayout: true } });
        const left = Object.assign(createBlockWithPosition('col-l', 0, 100, 'row-1'), { name: 'column', tool: { ownsChildren: false, isLayout: true } });
        const right = Object.assign(createBlockWithPosition('col-r', 0, 100, 'row-1'), { name: 'column', tool: { ownsChildren: false, isLayout: true } });
        const l1 = createBlockWithPosition('l1', 10, 40, 'col-l');
        const r1 = createBlockWithPosition('r1', 10, 40, 'col-r');

        rect(left.holder, 100, 0, 280, 100);
        rect(right.holder, 420, 0, 280, 100);
        rect(l1.holder, 100, 10, 280, 40);
        rect(r1.holder, 420, 10, 280, 40);
        withColumnsSlot(row, 10);
        blockManager.blocks.push(row, left, l1, right, r1);

        Object.assign(rectangleSelection, { startX: 200, mouseX: 200 });
        dragBand(rectangleSelection, 15, 30, 2);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(4);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(0);
      });

      // RULES C5: the list's padding above its columns is its own line, so a band from there takes the list.
      it('takes the column list itself when the band starts on its own line and runs into a column\'s rows', () => {
        const { rectangleSelection, blockManager, blockSelection } = createRectangleSelection();
        const rect = (el: HTMLElement, left: number, top: number, width: number, height: number): void => {
          vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, top, width, height));
        };
        const row = Object.assign(createBlockWithPosition('row-1', 0, 100), { name: 'column_list', tool: { ownsChildren: true, isLayout: true } });
        const left = Object.assign(createBlockWithPosition('col-l', 0, 100, 'row-1'), { name: 'column', tool: { ownsChildren: false, isLayout: true } });
        const right = Object.assign(createBlockWithPosition('col-r', 0, 100, 'row-1'), { name: 'column', tool: { ownsChildren: false, isLayout: true } });
        const l1 = createBlockWithPosition('l1', 10, 40, 'col-l');
        const r1 = createBlockWithPosition('r1', 10, 40, 'col-r');

        rect(left.holder, 100, 0, 280, 100);
        rect(right.holder, 420, 0, 280, 100);
        rect(l1.holder, 100, 10, 280, 40);
        rect(r1.holder, 420, 10, 280, 40);
        withColumnsSlot(row, 10);
        blockManager.blocks.push(row, left, l1, right, r1);

        Object.assign(rectangleSelection, { startX: 200, mouseX: 200 });
        dragBand(rectangleSelection, 5, 30, 2);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
        [1, 2, 3, 4].forEach(index => expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(index));
      });

      // Notion r6 item 5: over a column's empty area the band takes the whole list.
      it('takes the column list itself when the band reaches a column but none of its rows (RULES C5)', () => {
        const { rectangleSelection, blockManager, blockSelection } = createRectangleSelection();
        const rect = (el: HTMLElement, left: number, top: number, width: number, height: number): void => {
          vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, top, width, height));
        };
        const row = Object.assign(createBlockWithPosition('row-1', 0, 120), { name: 'column_list', tool: { ownsChildren: true, isLayout: true } });
        const left = Object.assign(createBlockWithPosition('col-l', 0, 120, 'row-1'), { name: 'column', tool: { ownsChildren: false, isLayout: true } });
        const right = Object.assign(createBlockWithPosition('col-r', 0, 120, 'row-1'), { name: 'column', tool: { ownsChildren: false, isLayout: true } });
        const l1 = createBlockWithPosition('l1', 10, 40, 'col-l');
        const l2 = createBlockWithPosition('l2', 50, 40, 'col-l');
        const r1 = createBlockWithPosition('r1', 10, 40, 'col-r');

        rect(row.holder, 100, 0, 600, 120);
        rect(left.holder, 100, 0, 280, 120);
        rect(right.holder, 420, 0, 280, 120);
        rect(l1.holder, 100, 10, 280, 40);
        rect(l2.holder, 100, 50, 280, 40);
        rect(r1.holder, 420, 10, 280, 40);
        withColumnsSlot(row, 10);
        blockManager.blocks.push(row, left, l1, l2, right, r1);

        // In the right column, under its only row.
        Object.assign(rectangleSelection, { startX: 500, mouseX: 500 });
        dragBand(rectangleSelection, 70, 100, 2);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
        [2, 3, 5].forEach(index => expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(index));
      });

      it('selects the blocks inside a column, never the column or its row', () => {
        const { rectangleSelection, blockManager, blockSelection } = createRectangleSelection();

        const row = Object.assign(
          createBlockWithPosition('row-1', 0, 100),
          { name: 'column_list', tool: { ownsChildren: true } }
        );
        const column = Object.assign(
          createBlockWithPosition('column-1', 0, 100, 'row-1'),
          { name: 'column', tool: { ownsChildren: false } }
        );
        const inner = createBlockWithPosition('inner-1', 10, 40, 'column-1');

        withColumnsSlot(row, 10);
        blockManager.blocks.push(row, column, inner);

        Object.assign(rectangleSelection, { startX: 150, mouseX: 150 });
        dragBand(rectangleSelection, 20, 40, 2);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(0);
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(1);
      });
    });

    /**
     * The lasso is throttled, so the first mousemove it PROCESSES can already be
     * far from where the band started — the anchor block is whatever sits under
     * the pointer then. Clamping the selected range to the anchor/current
     * holders on top of the band therefore made a fast drag select a different
     * set than the rectangle it drew: rows above the anchor were silently
     * dropped. The drawn rectangle is the selection.
     */
    describe('the selection matches the drawn rectangle regardless of the anchor', () => {
      it('selects every row the band covers even when the first processed move is far from the start', () => {
        const { rectangleSelection, blockManager, blockSelection } = createRectangleSelection();

        const block0 = createBlockWithPosition('b0', 0, 50);
        const block1 = createBlockWithPosition('b1', 50, 50);
        const block2 = createBlockWithPosition('b2', 100, 50);
        const block3 = createBlockWithPosition('b3', 150, 50);

        blockManager.blocks.push(block0, block1, block2, block3);

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          trySelectNextBlock: (index: number) => void;
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;
        internal.startY = 25;
        // The throttled first move already sits on block 3 — the band still spans 25..175.
        internal.mouseY = 175;
        internal.trySelectNextBlock(3);

        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(3);
      });
    });

    describe('trySelectNextBlock constrains selection to rubber band coordinates', () => {
      it('does not select blocks outside the rubber band Y range even if block holders overlap', () => {
        const {
          rectangleSelection,
          blockManager,
          blockSelection,
        } = createRectangleSelection();

        /**
         * Layout: blocks with overlapping holders (8px padding overlap, realistic scenario)
         *
         *   Block 0 (header):     top=80,   bottom=186
         *   Block 1 (paragraph):  top=178,  bottom=254   ← overlaps block 0 by 8px
         *   Block 2 (header):     top=246,  bottom=332   ← overlaps block 1 by 8px
         *   Block 3 (header):     top=324,  bottom=429   ← overlaps block 2 by 8px
         *   Block 4 (header):     top=421,  bottom=507   ← overlaps block 3 by 8px
         *   Block 5 (header):     top=499,  bottom=569   ← overlaps block 4 by 8px
         *   Block 6 (header):     top=561,  bottom=622   ← overlaps block 5 by 8px
         *
         * Rubber band: startY=300, mouseY=500  (viewport Y coords, scrollY=0)
         *   → visually covers blocks 2, 3, 4 (and partially 5 at top=499)
         *   → should NOT select block 1 (bottom=254 < 300) or block 6 (top=561 > 500)
         *
         * Bug: the old algorithm used anchorBlock.holder.top (246) and
         * currentBlock.holder.bottom (569) as the range, which extends beyond
         * the rubber band and catches blocks 1 and 6.
         */
        const block0 = createBlockWithPosition('b0', 80, 106);   // top=80,  bottom=186
        const block1 = createBlockWithPosition('b1', 178, 76);   // top=178, bottom=254
        const block2 = createBlockWithPosition('b2', 246, 86);   // top=246, bottom=332
        const block3 = createBlockWithPosition('b3', 324, 105);  // top=324, bottom=429
        const block4 = createBlockWithPosition('b4', 421, 86);   // top=421, bottom=507
        const block5 = createBlockWithPosition('b5', 499, 70);   // top=499, bottom=569
        const block6 = createBlockWithPosition('b6', 561, 61);   // top=561, bottom=622

        blockManager.blocks.push(block0, block1, block2, block3, block4, block5, block6);

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          anchorBlockIndex: number | null;
          trySelectNextBlock: (index: number) => void;
          stackOfSelected: BlockType[];
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;

        // Simulate the rubber band from Y=300 to Y=500 (page coordinates, no scroll)
        internal.startY = 300;
        internal.mouseY = 500;

        // Anchor at block 2 (first block detected at Y=300, inside its bounds 246-332)
        // Mouse moves to block 5 (at Y=500, inside its bounds 499-569)
        internal.trySelectNextBlock(2);
        internal.trySelectNextBlock(5);

        // Blocks 2, 3, 4, 5 are within or overlap the rubber band [300, 500]
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(3);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(4);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(5);

        // Block 1 (bottom=254) is entirely above the rubber band start (300) — must NOT be selected
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(1);

        // Block 6 (top=561) is entirely below the rubber band end (500) — must NOT be selected
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(6);

        // Block 0 (bottom=186) is far above — must NOT be selected
        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(0);
      });

      it('does not select a block in the other column when the band covers only one column', () => {
        const {
          rectangleSelection,
          blockManager,
          blockSelection,
        } = createRectangleSelection();

        const blockAt = (
          id: string,
          box: { left: number; right: number },
          parentId: string | null,
          extras: { name?: string; ownsChildren?: boolean; content?: { left: number; right: number } } = {}
        ): BlockType => {
          const holder = document.createElement('div');
          const rect = (left: number, right: number): DOMRect => ({
            top: 100, bottom: 200, left, right, width: right - left, height: 100,
            x: left, y: 100, toJSON: () => ({}),
          });

          holder.getBoundingClientRect = vi.fn(() => rect(box.left, box.right));

          if (extras.content !== undefined) {
            const { left, right } = extras.content;
            const contentEl = document.createElement('div');

            contentEl.setAttribute('data-blok-element-content', '');
            contentEl.getBoundingClientRect = vi.fn(() => rect(left, right));
            holder.appendChild(contentEl);
          }

          return {
            id,
            name: extras.name ?? 'paragraph',
            holder,
            parentId,
            tool: { ownsChildren: extras.ownsChildren ?? false },
          } as unknown as BlockType;
        };

        /**
         * A column row (0-1280): left column 0-600 with content 100-300,
         * right column 640-1280 with content 700-900. Same vertical span.
         */
        blockManager.blocks.push(
          blockAt('row', { left: 0, right: 1280 }, null, { name: 'column_list', ownsChildren: true }),
          blockAt('col-left', { left: 0, right: 600 }, 'row', { name: 'column' }),
          blockAt('left-inner', { left: 0, right: 600 }, 'col-left', { content: { left: 100, right: 300 } }),
          blockAt('col-right', { left: 640, right: 1280 }, 'row', { name: 'column' }),
          blockAt('right-inner', { left: 640, right: 1280 }, 'col-right', { content: { left: 700, right: 900 } })
        );

        const internal = rectangleSelection as unknown as {
          rectCrossesBlocks: boolean;
          trySelectNextBlock: () => void;
          startX: number;
          mouseX: number;
          startY: number;
          mouseY: number;
        };

        internal.rectCrossesBlocks = true;

        // Band x 50-350 covers only the left column; y 110-190 covers both rows, below the list's own top.
        withColumnsSlot(blockManager.blocks[0], 100);
        internal.startX = 50;
        internal.mouseX = 350;
        internal.startY = 110;
        internal.mouseY = 190;

        internal.trySelectNextBlock();

        expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalledWith(4);
        expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
      });
    });

    describe('rectCrossesBlocks spans the redactor and every block holder', () => {
      it('counts a band outside the redactor as crossing only where a block holder reaches', () => {
        const {
          rectangleSelection,
          blockManager,
          blokWrapper,
        } = createRectangleSelection();

        // A narrow redactor, so only the holders can make the band cross.
        vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
          top: 0, bottom: 500, left: 0, right: 300, width: 300, height: 500,
          x: 0, y: 0, toJSON: () => ({}),
        });

        // Root toggle has a wide holder, its child a narrow one.
        const rootHolder = document.createElement('div');
        const childHolder = document.createElement('div');

        rootHolder.getBoundingClientRect = vi.fn(() => ({
          top: 50, bottom: 100, left: 100, right: 700, width: 600, height: 50,
          x: 100, y: 50, toJSON: () => ({}),
        }));
        childHolder.getBoundingClientRect = vi.fn(() => ({
          top: 80, bottom: 130, left: 200, right: 400, width: 200, height: 50,
          x: 200, y: 80, toJSON: () => ({}),
        }));

        blockManager.blocks.push(
          { id: 'toggle-1', name: 'header', holder: rootHolder, parentId: null, tool: { ownsChildren: false } } as unknown as BlockType,
          { id: 'child-1', name: 'paragraph', holder: childHolder, parentId: 'toggle-1', tool: { ownsChildren: false } } as unknown as BlockType
        );

        const internal = rectangleSelection as unknown as {
          mousedown: boolean;
          startX: number;
          startY: number;
          isRectSelectionActivated: boolean;
          rectCrossesBlocks: boolean;
          overlayRectangle: HTMLDivElement;
          changingRectangle: (event: Pick<MouseEvent, 'clientX' | 'clientY'>) => void;
        };

        internal.mousedown = true;
        internal.isRectSelectionActivated = true;
        internal.overlayRectangle = document.createElement('div');

        // Band x 750-790: right of the redactor and of every holder.
        internal.startX = 750;
        internal.startY = 50;
        internal.changingRectangle({ clientX: 790, clientY: 120 });

        expect(internal.rectCrossesBlocks).toBe(false);

        // Band x 450-650: right of the redactor and the child, inside the root holder.
        internal.startX = 450;
        internal.changingRectangle({ clientX: 650, clientY: 120 });

        expect(internal.rectCrossesBlocks).toBe(true);
      });
    });

    describe('changingRectangle measures the full row for rectCrossesBlocks', () => {
      it('sets rectCrossesBlocks to true when rubber band is in the margin but overlaps the full-width block holder X range', () => {
        const {
          rectangleSelection,
          blockManager,
          blokWrapper,
          modules,
        } = createRectangleSelection();

        if (modules.UI) {
          modules.UI.nodes.redactor = blokWrapper;
        }

        vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
          top: 0, bottom: 500, left: 0, right: 1280, width: 1280, height: 500,
          x: 0, y: 0, toJSON: () => ({}),
        });

        // Root block whose holder is full-width but content element is centered (315–965)
        const rootHolder = document.createElement('div');

        rootHolder.getBoundingClientRect = vi.fn(() => ({
          top: 300, bottom: 400, left: 0, right: 1280, width: 1280, height: 100,
          x: 0, y: 300, toJSON: () => ({}),
        }));

        const contentEl = document.createElement('div');

        contentEl.setAttribute('data-blok-element-content', '');
        contentEl.getBoundingClientRect = vi.fn(() => ({
          top: 300, bottom: 400, left: 315, right: 965, width: 650, height: 100,
          x: 315, y: 300, toJSON: () => ({}),
        }));
        rootHolder.appendChild(contentEl);

        const rootBlock = {
          id: 'root-1',
          holder: rootHolder,
          parentId: null,
        } as unknown as BlockType;

        blockManager.blocks.push(rootBlock);
        blockManager.getBlockByChildNode.mockReturnValue(rootBlock);
        blockManager.resolveToRootBlock.mockReturnValue(rootBlock);

        const internal = rectangleSelection as unknown as {
          mousedown: boolean;
          mouseX: number;
          mouseY: number;
          startX: number;
          startY: number;
          isRectSelectionActivated: boolean;
          rectCrossesBlocks: boolean;
          overlayRectangle: HTMLDivElement;
          changingRectangle: (event: MouseEvent) => void;
        };

        internal.mousedown = true;
        internal.isRectSelectionActivated = true;
        internal.overlayRectangle = document.createElement('div');

        // Rubber band is in the left margin: x=50–200, does NOT overlap content at x=315–965
        internal.startX = 50;
        internal.startY = 200;
        internal.mouseX = 200;
        internal.mouseY = 350;

        const elementFromPointSpy = vi.spyOn(document, 'elementFromPoint').mockReturnValue(rootHolder);

        const mouseEvent = new MouseEvent('mousemove', { clientX: 200, clientY: 350 });

        internal.changingRectangle(mouseEvent);

        // Rubber band x=[50,200] overlaps full-width holder x=[0,1280] → rectCrossesBlocks must be true
        expect(internal.rectCrossesBlocks).toBe(true);

        elementFromPointSpy.mockRestore();
      });

      it('sets rectCrossesBlocks to true when rubber band overlaps the block content element X range', () => {
        const {
          rectangleSelection,
          blockManager,
          blokWrapper,
          modules,
        } = createRectangleSelection();

        if (modules.UI) {
          modules.UI.nodes.redactor = blokWrapper;
        }

        vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
          top: 0, bottom: 500, left: 0, right: 1280, width: 1280, height: 500,
          x: 0, y: 0, toJSON: () => ({}),
        });

        // Root block whose holder is full-width but content element is centered (315–965)
        const rootHolder = document.createElement('div');

        rootHolder.getBoundingClientRect = vi.fn(() => ({
          top: 300, bottom: 400, left: 0, right: 1280, width: 1280, height: 100,
          x: 0, y: 300, toJSON: () => ({}),
        }));

        const contentEl = document.createElement('div');

        contentEl.setAttribute('data-blok-element-content', '');
        contentEl.getBoundingClientRect = vi.fn(() => ({
          top: 300, bottom: 400, left: 315, right: 965, width: 650, height: 100,
          x: 315, y: 300, toJSON: () => ({}),
        }));
        rootHolder.appendChild(contentEl);

        const rootBlock = {
          id: 'root-1',
          holder: rootHolder,
          parentId: null,
        } as unknown as BlockType;

        blockManager.blocks.push(rootBlock);
        blockManager.getBlockByChildNode.mockReturnValue(rootBlock);
        blockManager.resolveToRootBlock.mockReturnValue(rootBlock);

        const internal = rectangleSelection as unknown as {
          mousedown: boolean;
          mouseX: number;
          mouseY: number;
          startX: number;
          startY: number;
          isRectSelectionActivated: boolean;
          rectCrossesBlocks: boolean;
          overlayRectangle: HTMLDivElement;
          changingRectangle: (event: MouseEvent) => void;
        };

        internal.mousedown = true;
        internal.isRectSelectionActivated = true;
        internal.overlayRectangle = document.createElement('div');

        // Rubber band overlaps content at x=315–965: x=200–500
        internal.startX = 200;
        internal.startY = 200;
        internal.mouseX = 500;
        internal.mouseY = 350;

        const elementFromPointSpy = vi.spyOn(document, 'elementFromPoint').mockReturnValue(rootHolder);

        const mouseEvent = new MouseEvent('mousemove', { clientX: 500, clientY: 350 });

        internal.changingRectangle(mouseEvent);

        // Rubber band x=[200,500] overlaps content x=[315,965] → rectCrossesBlocks must be true
        expect(internal.rectCrossesBlocks).toBe(true);

        elementFromPointSpy.mockRestore();
      });
    });
  });

  describe('trySelectNextBlock - direction changes', () => {
    /**
     * Helper to populate blockManager.blocks with sequential vertical positions
     * Each block is 50px tall, positioned sequentially from top=0
     */
    const populateBlocksWithPositions = (blockManager: BlockManagerModuleMock, count: number): void => {
      for (let i = 0; i < count; i++) {
        const holder = document.createElement('div');

        holder.getBoundingClientRect = vi.fn(() => ({
          top: i * 50, bottom: (i + 1) * 50, left: 0, right: 800, width: 800, height: 50,
          x: 0, y: i * 50, toJSON: () => ({}),
        }));
        blockManager.blocks.push({ id: `b${i}`, holder, parentId: null } as unknown as BlockType);
      }
    };

    it('should deselect blocks when selection shrinks downward then back', () => {
      const {
        rectangleSelection,
        blockSelection,
        blockManager,
      } = createRectangleSelection();

      populateBlocksWithPositions(blockManager, 5);

      const internal = rectangleSelection as unknown as {
        stackOfSelected: BlockType[];
        rectCrossesBlocks: boolean;
        anchorBlockIndex: number | null;
        trySelectNextBlock: (index: number) => void;
        startY: number;
        mouseY: number;
      };

      internal.rectCrossesBlocks = true;

      // Expand down: 0, 1, 2, 3, 4 — block i at i*50 to (i+1)*50, center = i*50+25
      internal.startY = 25;  // anchor at block 0 center
      internal.mouseY = 25;
      internal.trySelectNextBlock(0);
      internal.mouseY = 75;
      internal.trySelectNextBlock(1);
      internal.mouseY = 125;
      internal.trySelectNextBlock(2);
      internal.mouseY = 175;
      internal.trySelectNextBlock(3);
      internal.mouseY = 225;
      internal.trySelectNextBlock(4);

      blockSelection.selectBlockByIndex.mockClear();
      blockSelection.unSelectBlockByIndex.mockClear();

      // Shrink back to 2
      internal.mouseY = 125;
      internal.trySelectNextBlock(2);

      expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(3);
      expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(4);
      expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([0, 1, 2]);
    });

    it('should deselect blocks when selection shrinks upward then back', () => {
      const {
        rectangleSelection,
        blockSelection,
        blockManager,
      } = createRectangleSelection();

      populateBlocksWithPositions(blockManager, 6);

      const internal = rectangleSelection as unknown as {
        stackOfSelected: BlockType[];
        rectCrossesBlocks: boolean;
        anchorBlockIndex: number | null;
        trySelectNextBlock: (index: number) => void;
        startY: number;
        mouseY: number;
      };

      internal.rectCrossesBlocks = true;

      // Expand up from 5: block i at i*50 to (i+1)*50, center = i*50+25
      internal.startY = 275;  // anchor at block 5 center (250+25)
      internal.mouseY = 275;
      internal.trySelectNextBlock(5);
      internal.mouseY = 225;
      internal.trySelectNextBlock(4);
      internal.mouseY = 175;
      internal.trySelectNextBlock(3);
      internal.mouseY = 125;
      internal.trySelectNextBlock(2);
      internal.mouseY = 75;
      internal.trySelectNextBlock(1);

      blockSelection.selectBlockByIndex.mockClear();
      blockSelection.unSelectBlockByIndex.mockClear();

      // Shrink to 3
      internal.mouseY = 175;
      internal.trySelectNextBlock(3);

      expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(1);
      expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(2);
      expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([3, 4, 5]);
    });

    it('should handle zigzag (down then up then down) correctly', () => {
      const {
        rectangleSelection,
        blockManager,
      } = createRectangleSelection();

      populateBlocksWithPositions(blockManager, 6);

      const internal = rectangleSelection as unknown as {
        stackOfSelected: BlockType[];
        rectCrossesBlocks: boolean;
        anchorBlockIndex: number | null;
        trySelectNextBlock: (index: number) => void;
        startY: number;
        mouseY: number;
      };

      internal.rectCrossesBlocks = true;

      // Expand down 0->4 — block i at i*50 to (i+1)*50, center = i*50+25
      internal.startY = 25;  // anchor at block 0 center
      internal.mouseY = 25;
      internal.trySelectNextBlock(0);
      internal.mouseY = 75;
      internal.trySelectNextBlock(1);
      internal.mouseY = 125;
      internal.trySelectNextBlock(2);
      internal.mouseY = 175;
      internal.trySelectNextBlock(3);
      internal.mouseY = 225;
      internal.trySelectNextBlock(4);

      // Shrink to 2
      internal.mouseY = 125;
      internal.trySelectNextBlock(2);

      // Expand again to 5
      internal.mouseY = 275;
      internal.trySelectNextBlock(5);

      expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([0, 1, 2, 3, 4, 5]);
    });

    it('should correctly handle complete reversal past anchor', () => {
      const {
        rectangleSelection,
        blockSelection,
        blockManager,
      } = createRectangleSelection();

      populateBlocksWithPositions(blockManager, 6);

      const internal = rectangleSelection as unknown as {
        stackOfSelected: BlockType[];
        rectCrossesBlocks: boolean;
        anchorBlockIndex: number | null;
        trySelectNextBlock: (index: number) => void;
        startY: number;
        mouseY: number;
      };

      internal.rectCrossesBlocks = true;

      // Start at 3, expand down to 5 — block i at i*50 to (i+1)*50, center = i*50+25
      internal.startY = 175;  // anchor at block 3 center (150+25)
      internal.mouseY = 175;
      internal.trySelectNextBlock(3);
      internal.mouseY = 225;
      internal.trySelectNextBlock(4);
      internal.mouseY = 275;
      internal.trySelectNextBlock(5);

      blockSelection.selectBlockByIndex.mockClear();
      blockSelection.unSelectBlockByIndex.mockClear();

      // Shrink past anchor to 1
      internal.mouseY = 75;
      internal.trySelectNextBlock(1);

      // Anchor stays at 3, selection flips direction
      expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([1, 2, 3]);
      expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(4);
      expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(5);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(2);
    });

    it('should handle single block selection (anchor == current)', () => {
      const {
        rectangleSelection,
        blockSelection,
        blockManager,
      } = createRectangleSelection();

      populateBlocksWithPositions(blockManager, 4);

      const internal = rectangleSelection as unknown as {
        stackOfSelected: BlockType[];
        rectCrossesBlocks: boolean;
        anchorBlockIndex: number | null;
        trySelectNextBlock: (index: number) => void;
        startY: number;
        mouseY: number;
      };

      internal.rectCrossesBlocks = true;

      // block 3 is at 150-200, center = 175
      internal.startY = 175;
      internal.mouseY = 175;
      internal.trySelectNextBlock(3);

      expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([3]);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(3);
    });
  });

  it('disables navigation mode when starting a new selection', () => {
    const {
      rectangleSelection,
      blockSelection,
      blokWrapper,
      modules,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    // Set blokWrapper as the redactor in the UI nodes
    if (modules.UI) {
      modules.UI.nodes.redactor = blokWrapper;
    }

    // Mock editor bounds to allow selection
    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 500,
      left: 0,
      right: 800,
      width: 800,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const startTarget = document.createElement('div');

    blokWrapper.appendChild(startTarget);

    const elementFromPointSpy = vi.spyOn(document, 'elementFromPoint').mockReturnValue(startTarget);

    rectangleSelection.startSelection(120, 240);

    expect(blockSelection.disableNavigationMode).toHaveBeenCalled();

    // Observable state: selection is now active after starting
    expect(rectangleSelection.isRectActivated()).toBe(true);

    elementFromPointSpy.mockRestore();
  });

  it('does not deselect previously selected blocks when Shift+dragging a new range', () => {
    const {
      rectangleSelection,
      blockSelection,
      blockManager,
      blokWrapper,
      modules,
    } = createRectangleSelection();

    rectangleSelection.prepare();

    if (modules.UI) {
      modules.UI.nodes.redactor = blokWrapper;
    }

    vi.spyOn(blokWrapper, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 1000,
      left: 0,
      right: 800,
      width: 800,
      height: 1000,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Create 6 blocks with sequential vertical positions (50px each)
    for (let i = 0; i < 6; i++) {
      const holder = document.createElement('div');

      holder.getBoundingClientRect = vi.fn(() => ({
        top: i * 50, bottom: (i + 1) * 50, left: 0, right: 800, width: 800, height: 50,
        x: 0, y: i * 50, toJSON: () => ({}),
      }));
      blockManager.blocks.push({ id: `b${i}`, holder, parentId: null, selected: false } as unknown as BlockType);
    }

    const internal = rectangleSelection as unknown as {
      stackOfSelected: BlockType[];
      rectCrossesBlocks: boolean;
      anchorBlockIndex: number | null;
      trySelectNextBlock: (index: number) => void;
      startY: number;
      mouseY: number;
    };

    internal.rectCrossesBlocks = true;

    // First drag: select blocks 0-2 — block i at i*50 to (i+1)*50, center = i*50+25
    internal.startY = 25;   // anchor at block 0 center
    internal.mouseY = 25;
    internal.trySelectNextBlock(0);
    internal.mouseY = 125;  // block 2 center (100+25)
    internal.trySelectNextBlock(2);
    expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([0, 1, 2]);

    // Simulate mouseup (endSelection) — resets startY/mouseY to 0
    rectangleSelection.endSelection();

    // Mark blocks 0-2 as selected (simulating what BlockSelection would have done)
    for (let i = 0; i < 3; i++) {
      (blockManager.blocks[i] as unknown as { selected: boolean }).selected = true;
    }

    blockSelection.selectBlockByIndex.mockClear();
    blockSelection.unSelectBlockByIndex.mockClear();

    // Second drag with Shift: startSelection sets startY=240 (block 4 area: 200-250)
    const startTarget = document.createElement('div');

    blokWrapper.appendChild(startTarget);
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(startTarget);
    rectangleSelection.startSelection(120, 240, true);

    // Drag over blocks 4-5
    internal.rectCrossesBlocks = true;
    internal.mouseY = 225;  // block 4 center (200+25)
    internal.trySelectNextBlock(4);
    internal.mouseY = 275;  // block 5 center (250+25)
    internal.trySelectNextBlock(5);

    // Blocks 4-5 should be selected in the current drag
    expect(stackIndices(internal.stackOfSelected, blockManager.blocks)).toEqual([4, 5]);
    expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(4);
    expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(5);

    // Blocks 0-2 should NOT have been deselected
    expect(blockSelection.unSelectBlockByIndex).not.toHaveBeenCalledWith(0);
    expect(blockSelection.unSelectBlockByIndex).not.toHaveBeenCalledWith(1);
    expect(blockSelection.unSelectBlockByIndex).not.toHaveBeenCalledWith(2);
  });

  describe('a block whose items take the lasso (data-blok-selection-owner)', () => {
    const rect = (left: number, top: number, right: number, bottom: number): DOMRect => ({
      left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}),
    });

    /** A paragraph at 0-50 and a database at 50-450 whose item area spans 100-450. */
    const setup = (): {
      internal: { trySelectNextBlock: () => void; stackOfSelected: BlockType[]; rectCrossesBlocks: boolean; startX: number; startY: number; mouseX: number; mouseY: number };
      area: HTMLElement;
      blockSelection: BlockSelectionModuleMock;
    } => {
      const { rectangleSelection, blockManager, blockSelection } = createRectangleSelection();
      const block = (id: string, top: number, bottom: number): BlockType => {
        const holder = document.createElement('div');

        holder.setAttribute('data-blok-element', '');
        holder.getBoundingClientRect = () => rect(100, top, 700, bottom);
        document.body.appendChild(holder);

        return { id, name: id, holder, parentId: null, tool: { ownsChildren: false } } as unknown as BlockType;
      };
      const paragraph = block('paragraph', 0, 50);
      const database = block('database', 50, 450);
      const area = document.createElement('div');

      area.setAttribute('data-blok-selection-owner', '');
      area.getBoundingClientRect = () => rect(100, 100, 700, 450);
      database.holder.appendChild(area);
      blockManager.blocks.push(paragraph, database);

      const internal = rectangleSelection as unknown as {
        trySelectNextBlock: () => void; stackOfSelected: BlockType[]; rectCrossesBlocks: boolean; startX: number; startY: number; mouseX: number; mouseY: number;
      };

      internal.rectCrossesBlocks = true;
      internal.startX = 50;
      internal.startY = 120;

      return { internal, area, blockSelection };
    };

    const takeLasso = (area: HTMLElement): Array<{ left: number; top: number; right: number; bottom: number } | null> => {
      const seen: Array<{ left: number; top: number; right: number; bottom: number } | null> = [];

      area.addEventListener('blok-lasso', (event) => {
        if (event instanceof CustomEvent) {
          event.preventDefault();
          seen.push((event as CustomEvent<{ rect: { left: number; top: number; right: number; bottom: number } | null }>).detail.rect);
        }
      });

      return seen;
    };

    it('hands the band to the tool, in client coordinates, and selects no block', () => {
      const { internal, area, blockSelection } = setup();
      const seen = takeLasso(area);

      internal.mouseX = 300;
      internal.mouseY = 200;
      internal.trySelectNextBlock();

      expect(blockSelection.selectBlockByIndex).not.toHaveBeenCalled();
      expect(seen).toEqual([{ left: 50, top: 120, right: 300, bottom: 200 }]);
      expect(internal.stackOfSelected).toEqual([]);
    });

    it('selects the block as before when nothing inside takes the band', () => {
      const { internal, blockSelection } = setup();

      internal.mouseX = 300;
      internal.mouseY = 200;
      internal.trySelectNextBlock();

      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
    });

    it('selects the block when the band misses the item area', () => {
      const { internal, area, blockSelection } = setup();
      const seen = takeLasso(area);

      internal.startY = 60;
      internal.mouseX = 300;
      internal.mouseY = 90;
      internal.trySelectNextBlock();

      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
      expect(seen).toEqual([]);
    });

    it('does not hand a container\'s band to the item area of a block nested inside it', () => {
      const { internal, area, blockSelection } = setup();
      const nested = document.createElement('div');
      const seen = takeLasso(area);

      nested.setAttribute('data-blok-element', '');
      area.replaceWith(nested);
      nested.appendChild(area);

      internal.mouseX = 300;
      internal.mouseY = 200;
      internal.trySelectNextBlock();

      expect(seen).toEqual([]);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);
    });

    it('takes the band back once it also crosses another block, then hands it over again', () => {
      const { internal, area, blockSelection } = setup();
      const seen = takeLasso(area);

      internal.mouseX = 300;
      internal.mouseY = 200;
      internal.trySelectNextBlock();
      internal.mouseY = 20;
      internal.trySelectNextBlock();

      expect(seen).toEqual([{ left: 50, top: 120, right: 300, bottom: 200 }, null]);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(0);
      expect(blockSelection.selectBlockByIndex).toHaveBeenCalledWith(1);

      internal.mouseY = 200;
      internal.trySelectNextBlock();

      expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(0);
      expect(blockSelection.unSelectBlockByIndex).toHaveBeenCalledWith(1);
      expect(seen.at(-1)).toEqual({ left: 50, top: 120, right: 300, bottom: 200 });
      expect(internal.stackOfSelected).toEqual([]);
    });
  });

  // RULES E2 + Q3: a press on a block's box selects it; past 6px it drags it, but never where editing is off.
  describe('a press on a block box', () => {
    const pressBox = (readOnly: boolean): { trackSelectionDrag: Mock; selectBlock: Mock; prevented: boolean } => {
      const trackSelectionDrag = vi.fn();
      const selectBlock = vi.fn();
      const { rectangleSelection, blokWrapper, blockManager } = createRectangleSelection({
        ReadOnly: { isEnabled: readOnly } as unknown as BlokModules['ReadOnly'],
        DragManager: { trackSelectionDrag } as unknown as BlokModules['DragManager'],
        BlockSelection: { selectBlock } as unknown as BlokModules['BlockSelection'],
      });
      const blockHolder = document.createElement('div');
      const content = document.createElement('div');
      const rect = (top: number, bottom: number): DOMRect => ({ left: 0, right: 400, top, bottom, x: 0, y: top, width: 400, height: bottom - top, toJSON: () => ({}) });

      blockHolder.setAttribute('data-blok-id', 'b1');
      content.setAttribute('data-blok-element-content', '');
      blockHolder.appendChild(content);
      blokWrapper.appendChild(blockHolder);
      vi.spyOn(blockHolder, 'getBoundingClientRect').mockReturnValue(rect(0, 40));
      vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(rect(10, 30));
      const block = { id: 'b1', holder: blockHolder, inputs: [], selected: false, tool: { clickSelects: true } } as unknown as BlockType;

      blockManager.getBlockByChildNode.mockReturnValue(block);
      const press = new MouseEvent('mousedown', { button: 0, clientX: 100, clientY: 5, cancelable: true, bubbles: true });

      Object.defineProperty(press, 'target', { value: content });
      (rectangleSelection as unknown as { processMouseDown: (event: MouseEvent) => void }).processMouseDown(press);

      return { trackSelectionDrag, selectBlock, prevented: press.defaultPrevented };
    };

    it('selects the block and tracks the press as a drag where editing is on', () => {
      const { trackSelectionDrag, selectBlock, prevented } = pressBox(false);

      expect(selectBlock).toHaveBeenCalledTimes(1);
      expect(prevented).toBe(true);
      expect(trackSelectionDrag).toHaveBeenCalledTimes(1);
    });

    it('still selects the block on a read-only page, but never drags it', () => {
      const { trackSelectionDrag, selectBlock } = pressBox(true);

      expect(trackSelectionDrag).not.toHaveBeenCalled();
      expect(selectBlock).toHaveBeenCalledTimes(1);
    });
  });
});
