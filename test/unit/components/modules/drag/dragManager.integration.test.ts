/**
 * Integration tests for DragManager sub-components
 * Tests interactions between AutoScroll, DropTargetDetector, and other components
 */

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { DragController as DragManager } from "../../../../../src/components/modules/drag/DragController";
import { EventsDispatcher } from "../../../../../src/components/utils/events";
import type { BlokEventMap } from "../../../../../src/components/events";
import type { BlokModules } from "../../../../../src/types-internal/blok-modules";
import type { Block } from "../../../../../src/components/block";
import { DATA_ATTR } from "../../../../../src/components/constants";
import { PageLink } from "../../../../../src/tools/page-link";
import type { API } from "../../../../../types";
import { noteStructureChange, registerBlockArray } from "../../../../../src/components/utils/block-structure";
import { flatIndexForPlacement } from "../../../../../src/components/utils/tree-order";
import type { TreePlacement } from "../../../../../src/components/utils/tree-order";
import * as tooltip from "../../../../../src/components/utils/tooltip";
import * as announcer from "../../../../../src/components/utils/announcer";
import { finishColumnDropAnimations } from "../../../../../src/components/modules/drag/utils/ColumnDropAnimation";
import { selectMany } from "../../../helpers/select-many";

vi.mock(
  "../../../../../src/components/modules/drag/utils/ColumnDropAnimation",
  () => ({
    animateColumnWidths: vi.fn(),
    finishColumnDropAnimations: vi.fn(),
  }),
);

/**
 * Store for original document.elementFromPoint
 */
let originalElementFromPoint: typeof document.elementFromPoint;

type DragManagerSetup = {
  dragManager: DragManager;
  modules: BlokModules;
  blocks: Block[];
  wrapper: HTMLDivElement;
};

type ModuleOverrides = Partial<BlokModules>;

/**
 * Creates a mock block for testing
 */
const createBlockStub = (
  options: {
    id?: string;
    name?: string;
    selected?: boolean;
    stretched?: boolean;
    listDepth?: number | null;
    contentIds?: string[];
    parentId?: string | null;
  } = {},
): Block => {
  const holder = document.createElement("div");

  holder.setAttribute("data-blok-element", "");

  // Create content element structure
  const contentElement = document.createElement("div");

  contentElement.setAttribute("data-blok-element-content", "");
  holder.appendChild(contentElement);

  // Add tool content
  const toolElement = document.createElement("div");

  toolElement.textContent = "Block content";
  contentElement.appendChild(toolElement);

  // Add list depth if provided
  if (options.listDepth !== undefined && options.listDepth !== null) {
    const listWrapper = document.createElement("div");

    listWrapper.setAttribute("data-list-depth", String(options.listDepth));
    contentElement.appendChild(listWrapper);
  }

  // Mock getBoundingClientRect
  holder.getBoundingClientRect = vi.fn(() => ({
    top: 0,
    bottom: 50,
    left: 0,
    right: 100,
    width: 100,
    height: 50,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }));

  contentElement.getBoundingClientRect = vi.fn(() => ({
    top: 0,
    bottom: 50,
    left: 0,
    right: 100,
    width: 100,
    height: 50,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }));

  let isSelected = options.selected ?? false;

  const block = {
    id: options.id ?? `block-${Math.random().toString(16).slice(2)}`,
    name: options.name ?? "paragraph",
    holder,
    stretched: options.stretched ?? false,
    contentIds: options.contentIds ?? [],
    parentId: options.parentId ?? null,
    tool: { isLayout: options.name === "column" || options.name === "column_list" },
    call: vi.fn(),
  };

  Object.defineProperty(block, "selected", {
    configurable: true,
    enumerable: true,
    get: () => isSelected,
    set: (value: boolean) => {
      isSelected = value;
    },
  });

  return block as unknown as Block;
};

/**
 * Creates a DragManager instance with mocked dependencies
 */
const createDragManager = (
  overrides: ModuleOverrides = {},
): DragManagerSetup => {
  const wrapper = document.createElement("div");

  wrapper.setAttribute("data-blok-editor", "");

  const blocks = [
    createBlockStub({ id: "block-1" }),
    createBlockStub({ id: "block-2" }),
    createBlockStub({ id: "block-3" }),
    createBlockStub({ id: "block-4" }),
    createBlockStub({ id: "block-5" }),
  ];

  const blockManager = {
    blocks,
    getBlockIndex: vi.fn((block: Block) => blocks.indexOf(block)),
    getBlockByIndex: vi.fn((index: number) => blocks[index]),
    getBlockById: vi.fn((id: string) => blocks.find((b) => b.id === id)),
    move: vi.fn(),
    insert: vi.fn(),
    setBlockParent: vi.fn(),
    setBlockIndent: vi.fn(),
    transactForTool: vi.fn((callback: () => void) => callback()),
  };

  const blockSelection = {
    selectedBlocks: [] as Block[],
    clearSelection: vi.fn(),
    selectBlock: vi.fn(),
    ...selectMany,
  };

  const toolbar = {
    close: vi.fn(),
    moveAndOpen: vi.fn(),
    settleAt: vi.fn(),
    skipNextSettingsToggle: vi.fn(),
  };

  const ui = {
    nodes: {
      wrapper,
      redactor: document.createElement("div"),
      holder: document.createElement("div"),
    },
    contentRect: { left: 0, right: 650 },
  };

  const i18n = {
    t: vi.fn((key: string, vars?: Record<string, unknown>) => {
      let text = key;

      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          text = text.replace(`{${k}}`, String(v));
        }
      }

      return text;
    }),
    has: vi.fn(() => false),
  };

  // Side (left/right) drops are gated on the columns tool being registered.
  const tools = {
    blockTools: new Map([['column_list', {}], ['column', {}]]),
  };

  const defaults: ModuleOverrides = {
    BlockManager: blockManager as unknown as BlokModules["BlockManager"],
    BlockSelection: blockSelection as unknown as BlokModules["BlockSelection"],
    Toolbar: toolbar as unknown as BlokModules["Toolbar"],
    UI: ui as unknown as BlokModules["UI"],
    I18n: i18n as unknown as BlokModules["I18n"],
    Tools: tools as unknown as BlokModules["Tools"],
    ReadOnly: { isEnabled: false } as unknown as BlokModules["ReadOnly"],
  };

  const yjsManager = {
    transact: vi.fn((callback: () => void) => callback()),
    transactMoves: vi.fn((callback: () => void) => callback()),
    beginApiCall: vi.fn(),
    joinMovesToStep: vi.fn((callback: () => void) => callback()),
  };

  const mergedState = {
    ...defaults,
    YjsManager: yjsManager as unknown as BlokModules["YjsManager"],
    ...overrides,
  } as BlokModules;
  const dragManager = new DragManager({
    config: {},
    eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
  });

  dragManager.state = mergedState;

  // Call prepare to initialize internal components
  void dragManager.prepare();

  return {
    dragManager,
    modules: mergedState,
    blocks,
    wrapper,
  };
};

/**
 * Simulates a mouse event
 */
const createMouseEvent = (
  type: string,
  options: Partial<MouseEventInit> = {},
): MouseEvent => {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: 0,
    clientY: 0,
    button: 0,
    ...options,
  });
};

describe("DragManager - Component Integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(tooltip, "hide").mockImplementation(() => undefined);
    vi.spyOn(announcer, "announce").mockImplementation(() => undefined);

    // Mock document.elementFromPoint
    originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn().mockReturnValue(null);

    // Use fake timers for throttled announcements
    vi.useFakeTimers();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    document.elementFromPoint = originalElementFromPoint;
    vi.useRealTimers();
  });

  describe("layout work per mouse move", () => {
    const rect = { top: 200, bottom: 250, left: 0, right: 100, width: 100, height: 50, x: 0, y: 200, toJSON: () => ({}) };
    // The drop looks under the pointer once more, after the preview is gone.
    const preview = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-testid="drag-preview"]');
    const startDrag = (register: (blocks: Block[]) => void = () => undefined): Block[] => {
      const { dragManager, blocks, wrapper } = createDragManager();

      register(blocks);
      document.body.appendChild(wrapper);
      wrapper.append(...blocks.map(({ holder }) => holder));
      const handle = document.createElement("div");

      dragManager.setupDragHandle(handle, blocks[0]);
      handle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 100 }));

      return blocks;
    };

    it("leaves the preview shown: it takes no pointer, so the hit test looks past it", () => {
      const blocks = startDrag();
      const shown: string[] = [];

      vi.mocked(document.elementFromPoint).mockImplementation(() => {
        shown.push(preview()?.style.display ?? "gone");

        return blocks[3].holder;
      });
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));

      expect(shown).toEqual(["block"]);
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("looks again without the preview when something in it does take the pointer", () => {
      const blocks = startDrag();

      (blocks[3].holder.getBoundingClientRect as Mock).mockReturnValue(rect);
      vi.mocked(document.elementFromPoint).mockImplementation(() =>
        preview()?.style.display === "block" ? preview()?.firstElementChild ?? null : blocks[3].holder
      );
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));

      expect(blocks[3].holder).toHaveAttribute("data-drop-indicator");
      expect(preview()?.style.display).toBe("block");
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("measures the target before it shows the line", () => {
      const blocks = startDrag();
      const target = blocks[3].holder;
      const measured: boolean[] = [];

      (target.getBoundingClientRect as Mock).mockImplementation(() => {
        measured.push(target.hasAttribute("data-drop-indicator"));

        return rect;
      });
      vi.mocked(document.elementFromPoint).mockReturnValue(target);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));

      expect(target).toHaveAttribute("data-drop-indicator");
      expect(measured.length).toBeGreaterThan(0);
      expect(measured).not.toContain(true);
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    describe("with a real target on the mouse event", () => {
      const moveOver = (target: HTMLElement, box: DOMRect): void => {
        (target.getBoundingClientRect as Mock).mockReturnValue(box);
        Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1000 });
        Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: 1000 });
        vi.mocked(document.elementFromPoint).mockClear();
        target.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));
      };

      afterEach(() => {
        Reflect.deleteProperty(document.documentElement, "clientWidth");
        Reflect.deleteProperty(document.documentElement, "clientHeight");
      });

      it("takes what the browser found for the event and does not search the page again", () => {
        const target = startDrag()[3].holder;

        moveOver(target, new DOMRect(0, 200, 100, 50));

        expect(document.elementFromPoint).not.toHaveBeenCalled();
        expect(target).toHaveAttribute("data-drop-indicator", "bottom");
        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      it("searches when the pointer is outside the target, as for a scroller that captured the mouse", () => {
        const target = startDrag()[3].holder;

        moveOver(target, new DOMRect(0, 500, 100, 50));

        expect(document.elementFromPoint).toHaveBeenCalledWith(50, 240);
        document.dispatchEvent(createMouseEvent("mouseup"));
      });
    });

    it("writes nothing to the target while the drop stays the same", () => {
      const blocks = startDrag(registerBlockArray);
      const target = blocks[3].holder;

      (target.getBoundingClientRect as Mock).mockReturnValue(rect);
      vi.mocked(document.elementFromPoint).mockReturnValue(target);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));
      expect(target).toHaveAttribute("data-drop-indicator", "bottom");

      const writes = new MutationObserver(() => undefined);

      writes.observe(target, { attributes: true, subtree: true });
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 51, clientY: 241 }));

      expect(writes.takeRecords()).toHaveLength(0);
      expect(target).toHaveAttribute("data-drop-indicator", "bottom");
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("draws the line again when a block changed its place under a still drop", () => {
      const blocks = startDrag(registerBlockArray);
      const target = blocks[3].holder;

      (target.getBoundingClientRect as Mock).mockReturnValue(rect);
      vi.mocked(document.elementFromPoint).mockReturnValue(target);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));

      const writes = new MutationObserver(() => undefined);

      writes.observe(target, { attributes: true });
      noteStructureChange();
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));

      expect(writes.takeRecords().length).toBeGreaterThan(0);
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("moves the ghost after the hit test, which then lays out nothing", () => {
      const blocks = startDrag();
      const place = (): string => `${preview()?.style.left} ${preview()?.style.transform}`;
      const seen: string[] = [];
      const before = place();

      vi.mocked(document.elementFromPoint).mockImplementation(() => {
        seen.push(place());

        return blocks[3].holder;
      });
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));

      expect(seen).toEqual([before]);
      expect(place()).not.toBe(before);
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("clears the old target only after it measured the new one", () => {
      const blocks = startDrag();
      const [, , old, next] = blocks.map(block => block.holder);
      const marked: boolean[] = [];

      (old.getBoundingClientRect as Mock).mockReturnValue(rect);
      vi.mocked(document.elementFromPoint).mockReturnValue(old);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));
      expect(old).toHaveAttribute("data-drop-indicator");

      (next.getBoundingClientRect as Mock).mockImplementation(() => {
        marked.push(old.hasAttribute("data-drop-indicator"));

        return rect;
      });
      vi.mocked(document.elementFromPoint).mockReturnValue(next);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 240 }));

      expect(marked.length).toBeGreaterThan(0);
      expect(marked).not.toContain(false);
      expect(old).not.toHaveAttribute("data-drop-indicator");
      expect(next).toHaveAttribute("data-drop-indicator");
      document.dispatchEvent(createMouseEvent("mouseup"));
    });
  });

  describe("duplicateBlocksInPlace (Cmd+D)", () => {
    it("duplicates a single block right below it and opens the toolbar on the copy", async () => {
      const { dragManager, blocks, modules } = createDragManager();
      const blockManager = modules.BlockManager as unknown as {
        insert: ReturnType<typeof vi.fn>;
        getBlockIndex: (block: Block) => number;
      };
      const toolbar = modules.Toolbar as unknown as { moveAndOpen: ReturnType<typeof vi.fn> };

      (blocks[0] as unknown as { save: () => Promise<unknown> }).save = vi
        .fn()
        .mockResolvedValue({ data: { text: "Hello" }, tunes: {} });

      const dup = createBlockStub({ id: "dup-1" });
      blockManager.insert.mockReturnValue(dup);

      const result = await dragManager.duplicateBlocksInPlace(blocks[0]);

      // The source block was saved and a copy of its tool/data inserted below it.
      expect(blockManager.insert).toHaveBeenCalledWith(
        expect.objectContaining({ tool: "paragraph", placement: { parentId: null, afterId: "block-1" } })
      );
      expect(result).toEqual([dup]);
      expect(toolbar.moveAndOpen).toHaveBeenCalledWith(dup, undefined, { place: "before-paint" });
    });

    it("duplicates a multi-block selection together with each block's unselected nested descendants (M9)", async () => {
      const { dragManager, blocks, modules } = createDragManager();
      const blockManager = modules.BlockManager as unknown as {
        insert: ReturnType<typeof vi.fn>;
      };
      const blockSelection = modules.BlockSelection as unknown as {
        selectedBlocks: Block[];
      };

      // block-1 is a container whose child block-3 is NOT part of the selection;
      // block-1 and block-2 are the two selected blocks.
      (blocks[0] as unknown as { contentIds: string[] }).contentIds = ["block-3"];
      (blocks[2] as unknown as { parentId: string | null }).parentId = "block-1";

      for (const block of [blocks[0], blocks[1], blocks[2]]) {
        (block as unknown as { save: () => Promise<unknown> }).save = vi
          .fn()
          .mockResolvedValue({ data: { text: block.id }, tunes: {} });
      }

      blocks[0].selected = true;
      blocks[1].selected = true;
      blockSelection.selectedBlocks = [blocks[0], blocks[1]];

      blockManager.insert.mockImplementation(() => createBlockStub({ id: `dup-${Math.random().toString(16).slice(2)}` }));

      await dragManager.duplicateBlocksInPlace(blocks[0]);

      // Without descendant expansion only the two selected blocks duplicate (2
      // inserts). The unselected nested child must travel with its parent, so
      // all three blocks duplicate.
      expect(blockManager.insert).toHaveBeenCalledTimes(3);
    });
  });

  describe("AutoScroll + DropTargetDetector integration", () => {
    it("should detect drop target during drag operation", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      expect(dragManager.isDragging).toBe(true);

      const targetBlock = blocks[3];
      vi.mocked(document.elementFromPoint).mockReturnValue(targetBlock.holder);
      (targetBlock.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 200,
        bottom: 250,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 200,
        toJSON: () => ({}),
      });

      // Move over target
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 240 }),
      );

      // Drop target should be detected
      expect(targetBlock.holder).toHaveAttribute("data-drop-indicator");

      // Cleanup
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("does not show a vertical drop indicator inside the moved DOM footprint", () => {
      const { dragManager, blocks, modules, wrapper } = createDragManager();
      const sourceBlock = blocks[0];
      const nestedTarget = blocks[1];
      const blockSelection = modules.BlockSelection as unknown as {
        selectedBlocks: Block[];
      };

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));
      sourceBlock.holder.appendChild(nestedTarget.holder);

      sourceBlock.selected = true;
      blockSelection.selectedBlocks = [sourceBlock];

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, sourceBlock);
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      vi.mocked(document.elementFromPoint).mockReturnValue(nestedTarget.holder);
      (nestedTarget.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 200,
        bottom: 250,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 200,
        toJSON: () => ({}),
      });

      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 225 }),
      );

      expect(nestedTarget.holder).not.toHaveAttribute("data-drop-indicator");

      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("does not show a side-drop indicator inside the moved DOM footprint", () => {
      const { dragManager, blocks, modules, wrapper } = createDragManager();
      const sourceBlock = blocks[0];
      const nestedTarget = blocks[1];
      const blockSelection = modules.BlockSelection as unknown as {
        selectedBlocks: Block[];
      };

      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 1024,
      });
      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));
      sourceBlock.holder.appendChild(nestedTarget.holder);

      sourceBlock.selected = true;
      blockSelection.selectedBlocks = [sourceBlock];

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, sourceBlock);
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      vi.mocked(document.elementFromPoint).mockReturnValue(nestedTarget.holder);
      (nestedTarget.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 200,
        bottom: 250,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 200,
        toJSON: () => ({}),
      });

      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 2, clientY: 225 }),
      );

      expect(nestedTarget.holder).not.toHaveAttribute("data-drop-indicator");

      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("does not show a side-drop indicator on a logical descendant with a sibling holder", () => {
      const { dragManager, blocks, modules, wrapper } = createDragManager();
      const sourceBlock = blocks[0];
      const childTarget = blocks[1];
      const blockSelection = modules.BlockSelection as unknown as {
        selectedBlocks: Block[];
      };

      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 1024,
      });
      sourceBlock.contentIds = [childTarget.id];
      (childTarget as unknown as { parentId: string | null }).parentId =
        sourceBlock.id;

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      sourceBlock.selected = true;
      blockSelection.selectedBlocks = [sourceBlock];

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, sourceBlock);
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      vi.mocked(document.elementFromPoint).mockReturnValue(childTarget.holder);
      (childTarget.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 200,
        bottom: 250,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 200,
        toJSON: () => ({}),
      });

      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 2, clientY: 225 }),
      );

      expect(childTarget.holder).not.toHaveAttribute("data-drop-indicator");

      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("does not show a duplicate indicator after a source becomes stale", () => {
      const { dragManager, blocks, wrapper } = createDragManager();
      const sourceBlock = blocks[0];
      const targetBlock = blocks[2];

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, sourceBlock);
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      blocks.splice(blocks.indexOf(sourceBlock), 1);
      vi.mocked(document.elementFromPoint).mockReturnValue(targetBlock.holder);
      (targetBlock.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 200,
        bottom: 250,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 200,
        toJSON: () => ({}),
      });

      document.dispatchEvent(
        createMouseEvent("mousemove", {
          altKey: true,
          clientX: 50,
          clientY: 225,
        }),
      );

      expect(targetBlock.holder).not.toHaveAttribute("data-drop-indicator");

      document.dispatchEvent(createMouseEvent("mouseup", { altKey: true }));
    });
  });

  describe("a press on a block's body (a drag surface), as Notion", () => {
    const pressAndMove = (pressOn: (surface: HTMLElement) => HTMLElement): boolean => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const surface = document.createElement("div");
      const text = document.createElement("div");
      const button = document.createElement("button");

      surface.setAttribute(DATA_ATTR.dragSurface, "");
      text.setAttribute("contenteditable", "true");
      surface.append(text, button);
      blocks[0].holder.querySelector("[data-blok-element-content]")?.appendChild(surface);
      dragManager.setupDragHandle(surface, blocks[0]);

      pressOn(surface).dispatchEvent(createMouseEvent("mousedown", { clientX: 50, clientY: 20 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 80 }));

      const dragging = dragManager.isDragging;

      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

      return dragging;
    };

    it("drags the block from a press on the body itself", () => {
      expect(pressAndMove((surface) => surface)).toBe(true);
    });

    // preventDefault on the press also stops the browser from taking the focus away.
    it("takes the caret out of the text it stood in, so the next key goes to the pressed block", () => {
      const editable = document.createElement("div");

      editable.setAttribute("contenteditable", "true");
      editable.tabIndex = 0;
      document.body.appendChild(editable);
      editable.textContent = "text";
      editable.focus();
      window.getSelection()?.collapse(editable.firstChild, 2);
      expect(editable).toHaveFocus();

      pressAndMove((surface) => surface);

      expect(window.getSelection()?.rangeCount).toBe(0);
      expect(editable).not.toHaveFocus();
    });

    it("leaves a press on text inside the body to the text", () => {
      expect(pressAndMove((surface) => surface.querySelector("[contenteditable]") as HTMLElement)).toBe(false);
    });

    it("leaves a press on a control inside the body to the control", () => {
      expect(pressAndMove((surface) => surface.querySelector("button") as HTMLElement)).toBe(false);
    });
  });

  describe("Alt over the dragged block itself", () => {
    const rect = (top: number): DOMRect => ({
      top, bottom: top + 50, left: 0, right: 100, width: 100, height: 50, x: 0, y: top, toJSON: () => ({}),
    });

    const dragOverSelf = (altKey: boolean): { source: Block; wrapper: HTMLElement } => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block, index) => {
        wrapper.appendChild(block.holder);
        (block.holder.getBoundingClientRect as Mock).mockReturnValue(rect(index * 50));
      });

      const source = blocks[1];
      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, source);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 50, clientY: 60 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(source.holder);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 70 }));
      document.dispatchEvent(createMouseEvent("mousemove", { altKey, clientX: 50, clientY: 80 }));

      return { source, wrapper };
    };

    it("offers no slot over the dragged block without Alt", () => {
      const { wrapper } = dragOverSelf(false);

      expect(wrapper.querySelector("[data-drop-indicator]")).toBeNull();

      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("offers the slot above the dragged block with Alt, as Notion's copy above me", () => {
      const { source } = dragOverSelf(true);

      expect(source.holder).toHaveAttribute("data-drop-indicator", "top");

      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
  });

  describe("List item drop indicator alignment", () => {
    it("anchors the drop line from the list item marker to the block's end edge", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      // The dragged source must itself be a list item — the marker-aligned tuck
      // only previews a real list reorder. A non-list source lands at root, so it
      // keeps a full-width indicator (covered separately below).
      blocks[0].holder.setAttribute("data-list-depth", "0");

      // Turn block-4 into a list item: a listitem (starting at the marker) that
      // holds a text content container (starting past the marker).
      const targetBlock = blocks[3];
      targetBlock.holder.setAttribute("data-list-depth", "0");

      const itemContent = targetBlock.holder.querySelector(
        "[data-blok-element-content]",
      ) as HTMLElement;
      const item = document.createElement("div");
      item.setAttribute("role", "listitem");
      const container = document.createElement("div");
      container.setAttribute("data-blok-testid", "list-content-container");
      container.textContent = "Fifth item";
      item.appendChild(container);
      itemContent.appendChild(item);
      itemContent.getBoundingClientRect = vi.fn(() => new DOMRect(0, 200, 296, 50));

      // Holder spans the full content width (0..300). The list item (marker)
      // starts at 16; the text content starts at 40 (past the marker).
      (targetBlock.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 200,
        bottom: 250,
        left: 0,
        right: 300,
        width: 300,
        height: 50,
        x: 0,
        y: 200,
        toJSON: () => ({}),
      });
      item.getBoundingClientRect = vi.fn(() => ({
        top: 200,
        bottom: 250,
        left: 16,
        right: 280,
        width: 264,
        height: 50,
        x: 16,
        y: 200,
        toJSON: () => ({}),
      }));
      container.getBoundingClientRect = vi.fn(() => ({
        top: 200,
        bottom: 250,
        left: 40,
        right: 280,
        width: 240,
        height: 50,
        x: 40,
        y: 200,
        toJSON: () => ({}),
      }));

      // The rendered text ends at x=120 (shorter than the flex container).
      const realCreateRange = document.createRange.bind(document);
      vi.spyOn(document, "createRange").mockImplementation(() => {
        const range = realCreateRange();
        range.getBoundingClientRect = () =>
          ({
            top: 200,
            bottom: 218,
            left: 40,
            right: 120,
            width: 80,
            height: 18,
            x: 40,
            y: 200,
            toJSON: () => ({}),
          });
        return range;
      });

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      vi.mocked(document.elementFromPoint).mockReturnValue(targetBlock.holder);
      // Bottom half of the target -> drop below it. clientX sits at the content
      // origin (contentRect.left = 0) so the cursor selects depth 0 — this test
      // pins the marker-to-text geometry at the target's own depth, not the
      // horizontal drag-to-indent behaviour covered elsewhere.
      // y 245 sits below the central band, so no side (column) zone competes.
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 0, clientY: 245 }),
      );

      expect(targetBlock.holder).toHaveAttribute("data-drop-indicator");
      // Line starts at the list item marker (item left edge), not after it.
      expect(
        targetBlock.holder.style.getPropertyValue("--drop-indicator-side-left"),
      ).toBe("16px");
      // Line runs to the block's end edge (content right 296), not the text end (120).
      expect(
        targetBlock.holder.style.getPropertyValue("--drop-indicator-side-right"),
      ).toBe("4px");
      // Indentation is baked into side-left, so the CSS depth multiplier is off.
      expect(
        targetBlock.holder.style.getPropertyValue("--drop-indicator-depth"),
      ).toBe("0");
      // Depth 0 is the shallowest slot, so there is no hint line.
      expect(targetBlock.holder).not.toHaveAttribute("data-drop-indicator-lead");

      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("clears the hint lines when the indicator moves to a root block", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      // block-4 is a nested list item: a paragraph dropped under it nests, so
      // the root slot shows as a hint line. block-3 is a plain root block.
      const listTarget = blocks[3];
      (listTarget as unknown as { name: string }).name = "list";
      listTarget.holder.setAttribute("data-list-depth", "1");
      listTarget.holder.setAttribute("data-blok-precedes", "list");
      const listContent = listTarget.holder.querySelector(
        "[data-blok-element-content]",
      ) as HTMLElement;
      const container = document.createElement("div");
      container.setAttribute("data-blok-testid", "list-content-container");
      container.textContent = "List item";
      listContent.appendChild(container);
      container.getBoundingClientRect = vi.fn(
        () => new DOMRect(40, 200, 240, 50),
      );
      (listTarget.holder.getBoundingClientRect as Mock).mockReturnValue(
        new DOMRect(0, 200, 300, 50),
      );

      const plainTarget = blocks[2];
      (plainTarget.holder.getBoundingClientRect as Mock).mockReturnValue(
        new DOMRect(0, 120, 300, 50),
      );

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      // First hover the list item -> the root hint line shows.
      vi.mocked(document.elementFromPoint).mockReturnValue(listTarget.holder);
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 240 }),
      );
      // The drop nests under this row, so it shows the halo and its hint lines sit on its content.
      const listRowContent = listTarget.holder.querySelector("[data-blok-element-content]") as HTMLElement;

      expect(listRowContent).toHaveAttribute("data-drop-indicator-lead");
      expect(listRowContent.style.getPropertyValue("--drop-hint-layers")).toContain("linear-gradient");

      // Then move to a plain block -> the list block's lead-in is cleared and
      // the plain block never gets one.
      vi.mocked(document.elementFromPoint).mockReturnValue(plainTarget.holder);
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 160 }),
      );

      expect(plainTarget.holder).not.toHaveAttribute("data-drop-indicator-lead");
      expect(listTarget.holder).not.toHaveAttribute("data-drop-indicator-lead");
      expect(listRowContent).not.toHaveAttribute("data-drop-indicator-lead");
      expect(listRowContent.style.getPropertyValue("--drop-hint-layers")).toBe("");

      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("tucks the indicator (nested preview) when a non-list block is dropped after a deeper list item", () => {
      // Any block nests inside a list now. Dropping a non-list block after a
      // depth-1 list item predicts a deeper depth, so the indicator tucks under
      // the item's text to preview the nested slot the block will land at. A
      // list row follows, so the shallower lines share its y and show as hints.
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      // Source (blocks[0]) is a plain paragraph — it will nest, not stay at root.
      const listTarget = blocks[3];
      // A real list item's tool name is what makes it a legal nesting parent for
      // a non-list block; without it the drop would bail to root.
      (listTarget as unknown as { name: string }).name = "list";
      listTarget.holder.setAttribute("data-list-depth", "1");
      listTarget.holder.setAttribute("data-blok-precedes", "list");
      const listContent = listTarget.holder.querySelector(
        "[data-blok-element-content]",
      ) as HTMLElement;
      const item = document.createElement("div");
      item.setAttribute("role", "listitem");
      const container = document.createElement("div");
      container.setAttribute("data-blok-testid", "list-content-container");
      container.textContent = "List item";
      item.appendChild(container);
      listContent.appendChild(item);
      item.getBoundingClientRect = vi.fn(() => new DOMRect(16, 200, 264, 50));
      container.getBoundingClientRect = vi.fn(() => new DOMRect(40, 200, 240, 50));
      (listTarget.holder.getBoundingClientRect as Mock).mockReturnValue(
        new DOMRect(0, 200, 300, 50),
      );

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      vi.mocked(document.elementFromPoint).mockReturnValue(listTarget.holder);
      // Depth 2's line starts two 30px steps in from the block box (6px out of the content).
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 60, clientY: 240 }),
      );

      expect(listTarget.holder).toHaveAttribute("data-drop-indicator");
      // Nested preview at depth 2: depths 0 and 1 show as blue hint lines.
      expect(listTarget.holder).toHaveAttribute("data-drop-indicator-lead");
      expect(listTarget.holder.style.getPropertyValue("--drop-hint-layers").match(/linear-gradient/g)).toHaveLength(2);

      document.dispatchEvent(createMouseEvent("mouseup"));
    });
  });

  describe("DragStateMachine + DragOperations integration", () => {
    it("should not execute operation when state machine is cancelled", () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start tracking but cancel before threshold
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );

      // Cancel before passing threshold
      dragManager.cancelTracking();
      document.dispatchEvent(createMouseEvent("mouseup"));

      // No operation should have been executed
      expect(modules.BlockManager.move).not.toHaveBeenCalled();
      expect(modules.BlockManager.insert).not.toHaveBeenCalled();
    });

    it("should execute correct operation based on state at drop time", () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      // Set up target for drop
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 100,
        bottom: 150,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 130 }),
      );

      // Drop without Alt key - should move
      document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));

      // Verify the move operation was called with correct parameters
      expect(modules.BlockManager.move).toHaveBeenCalledWith(
        2,
        0,
        false,
      );

      // Verify drag state is cleaned up (observable behavior)
      expect(dragManager.isDragging).toBe(false);
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.dragging);
    });

    it("shows the grabbing cursor over the whole page while dragging, as Notion does", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));
      document.documentElement.style.cursor = "";

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 120, clientY: 100 }));

      expect(document.documentElement.style.cursor).toBe("grabbing");

      document.dispatchEvent(createMouseEvent("mouseup"));

      expect(document.documentElement.style.cursor).toBe("");
    });

    it("draws an empty quote's first-child line across its children slot, as Notion's nested line", () => {
      const { dragManager, blocks, wrapper } = createDragManager();
      const quote = blocks[2];

      (quote as unknown as { name: string }).name = "quote";
      const slot = document.createElement("div");

      slot.setAttribute("data-blok-nested-blocks", "");
      slot.getBoundingClientRect = vi.fn(() => new DOMRect(25, 140, 60, 0));
      quote.holder.querySelector("[data-blok-element-content]")!.appendChild(slot);
      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));
      (quote.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 100, 100, 40));

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(quote.holder);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 135 }));

      expect(quote.holder.getAttribute("data-drop-indicator")).toBe("bottom");
      expect(quote.holder.style.getPropertyValue("--drop-indicator-side-left")).toBe("25px");

      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("spreads the halo of a list item with children over its whole subtree, as Notion's", () => {
      const item = createBlockStub({ id: "item", name: "list", listDepth: 0, contentIds: ["child"] });
      const child = createBlockStub({ id: "child", name: "list", listDepth: 1, parentId: "item" });
      const tail = createBlockStub({ id: "tail" });
      const source = createBlockStub({ id: "source" });
      const all = [item, child, tail, source];
      const { dragManager, wrapper } = createDragManager({
        BlockManager: {
          blocks: all,
          getBlockIndex: vi.fn((block: Block) => all.indexOf(block)),
          getBlockByIndex: vi.fn((index: number) => all[index]),
          getBlockById: vi.fn((id: string) => all.find((b) => b.id === id)),
          getBlockDepth: vi.fn((block: Block) => (block.parentId === null ? 0 : 1)),
          move: vi.fn(),
          insert: vi.fn(),
          setBlockParent: vi.fn(),
          setBlockIndent: vi.fn(),
          transactForTool: vi.fn((callback: () => void) => callback()),
        } as unknown as BlokModules["BlockManager"],
      });

      document.body.appendChild(wrapper);
      all.forEach((block) => wrapper.appendChild(block.holder));
      (item.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 100, 50));
      (child.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 100, 100, 50));
      (tail.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 150, 100, 50));
      (source.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 300, 100, 50));

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, source);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 320 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 320 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(item.holder);
      // Bottom of the item, near its left edge: the slot is still its first child's.
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 5, clientY: 45 }));

      expect(item.holder).toHaveAttribute("data-blok-drop-parent");
      // The child's holder ends 100px below the item's: the halo reaches there.
      expect(item.holder.style.getPropertyValue("--drop-parent-extend")).toBe("100px");

      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("tints the list item a drop nests under, as Notion does", () => {
      const item = createBlockStub({ id: "item", name: "list", listDepth: 0, contentIds: ["child"] });
      const child = createBlockStub({ id: "child", name: "list", listDepth: 1, parentId: "item" });
      const tail = createBlockStub({ id: "tail" });
      const source = createBlockStub({ id: "source" });
      const all = [item, child, tail, source];
      const { dragManager, wrapper } = createDragManager({
        BlockManager: {
          blocks: all,
          getBlockIndex: vi.fn((block: Block) => all.indexOf(block)),
          getBlockByIndex: vi.fn((index: number) => all[index]),
          getBlockById: vi.fn((id: string) => all.find((b) => b.id === id)),
          move: vi.fn(),
          insert: vi.fn(),
          setBlockParent: vi.fn(),
          setBlockIndent: vi.fn(),
          transactForTool: vi.fn((callback: () => void) => callback()),
        } as unknown as BlokModules["BlockManager"],
      });

      document.body.appendChild(wrapper);
      all.forEach((block) => wrapper.appendChild(block.holder));
      (child.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 100, 100, 50));
      // A list row below: the shallower lines share the drop line's y, so they show as hints.
      child.holder.setAttribute("data-blok-precedes", "list");

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, source);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(child.holder);
      // Bottom of the child, far right: the drop nests under it.
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 90, clientY: 145 }));

      expect(child.holder.getAttribute("data-drop-indicator")).toBe("bottom");
      expect(child.holder).toHaveAttribute("data-blok-drop-parent");
      expect(item.holder).not.toHaveAttribute("data-blok-drop-parent");
      // The halo needs the holder's ::after for the whole row: the shallower
      // lines move to the row's content, or they would squash the halo to a line.
      expect(child.holder).not.toHaveAttribute("data-drop-indicator-lead");
      expect(child.holder.querySelector("[data-blok-element-content]")).toHaveAttribute("data-drop-indicator-lead");

      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("drags a block by touch after a long press, as Notion does on a phone", () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 100, 100, 50));

      const touch = (type: string, x: number, y: number, target: EventTarget): void => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        const point = { clientX: x, clientY: y, identifier: 1, target };

        Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : [point] });
        Object.defineProperty(event, "changedTouches", { value: [point] });
        target.dispatchEvent(event);
      };
      const press = blocks[0].holder.querySelector("[data-blok-element-content]") as HTMLElement;

      touch("touchstart", 50, 20, press);
      vi.advanceTimersByTime(499);
      touch("touchmove", 50, 22, press);

      expect(dragManager.isDragging).toBe(false);

      vi.advanceTimersByTime(1);
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      touch("touchmove", 50, 140, press);

      expect(dragManager.isDragging).toBe(true);
      expect(blocks[2].holder).toHaveAttribute("data-drop-indicator");
      // Notion's ghost is fainter on a phone.
      expect(document.querySelector<HTMLElement>('[data-blok-testid="drag-preview"]')?.style.opacity).toBe("0.25");

      vi.mocked(modules.BlockSelection.clearSelection).mockClear();
      touch("touchend", 50, 140, press);

      expect(dragManager.isDragging).toBe(false);
      expect(modules.BlockManager.move).toHaveBeenCalled();
      // Notion's phone drop leaves nothing selected.
      expect(modules.BlockSelection.clearSelection).toHaveBeenCalled();
      expect(Math.max(...vi.mocked(modules.BlockSelection.clearSelection).mock.invocationCallOrder))
        .toBeGreaterThan(Math.max(0, ...vi.mocked(modules.BlockSelection.selectBlock).mock.invocationCallOrder));

      // Let the drop's one-shot click guard expire, and drop the document listeners.
      vi.advanceTimersByTime(1);
      dragManager.destroy();
    });

    it("reads a touch drop at one x whatever the finger's x, as Notion's phone picks it by y", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 100, 100, 50));

      const touch = (type: string, x: number, y: number, target: EventTarget): void => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        const point = { clientX: x, clientY: y, identifier: 1, target };

        Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : [point] });
        Object.defineProperty(event, "changedTouches", { value: [point] });
        target.dispatchEvent(event);
      };
      const press = blocks[0].holder.querySelector("[data-blok-element-content]") as HTMLElement;

      touch("touchstart", 50, 20, press);
      vi.advanceTimersByTime(500);
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      touch("touchmove", 5, 140, press);
      touch("touchmove", 95, 140, press);

      const xs = vi.mocked(document.elementFromPoint).mock.calls.map(([x]) => x);

      expect(xs.length).toBeGreaterThan(1);
      expect(new Set(xs).size).toBe(1);

      touch("touchend", 95, 140, press);
      vi.advanceTimersByTime(1);
      dragManager.destroy();
    });

    it("listens to touchmove only while a press is held, so page scrolling never waits for it", () => {
      const add = vi.spyOn(document, "addEventListener");
      const remove = vi.spyOn(document, "removeEventListener");
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const touchmoves = (spy: typeof add): number => spy.mock.calls.filter(([type]) => type === "touchmove").length;

      expect(touchmoves(add)).toBe(0);

      const press = blocks[0].holder.querySelector("[data-blok-element-content]") as HTMLElement;
      const start = new Event("touchstart", { bubbles: true });

      Object.defineProperty(start, "touches", { value: [{ clientX: 50, clientY: 20, identifier: 1, target: press }] });
      press.dispatchEvent(start);

      expect(touchmoves(add)).toBe(1);

      const end = new Event("touchend", { bubbles: true });

      Object.defineProperty(end, "touches", { value: [] });
      Object.defineProperty(end, "changedTouches", { value: [{ clientX: 50, clientY: 20, identifier: 1, target: press }] });
      press.dispatchEvent(end);

      expect(touchmoves(remove)).toBe(1);
      dragManager.destroy();
    });

    it("ends the drag when a second finger lands, and moves nothing", () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 100, 100, 50));

      const press = blocks[0].holder.querySelector("[data-blok-element-content]") as HTMLElement;
      const touch = (type: string, points: Array<[number, number]>): void => {
        const event = new Event(type, { bubbles: true, cancelable: true });

        Object.defineProperty(event, "touches", {
          value: points.map(([clientX, clientY], identifier) => ({ clientX, clientY, identifier, target: press })),
        });
        press.dispatchEvent(event);
      };

      touch("touchstart", [[50, 20]]);
      vi.advanceTimersByTime(500);
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      touch("touchmove", [[50, 140]]);

      expect(dragManager.isDragging).toBe(true);

      touch("touchstart", [[50, 140], [80, 60]]);

      expect(dragManager.isDragging).toBe(false);
      expect(document.querySelector('[data-blok-testid="drag-preview"]')).toBeNull();
      expect(modules.BlockManager.move).not.toHaveBeenCalled();
      dragManager.destroy();
    });

    it("lets a touch that moves before the long press scroll, with no drag", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const touch = (type: string, x: number, y: number, target: EventTarget): void => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        const point = { clientX: x, clientY: y, identifier: 1, target };

        Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : [point] });
        Object.defineProperty(event, "changedTouches", { value: [point] });
        target.dispatchEvent(event);
      };
      const press = blocks[0].holder.querySelector("[data-blok-element-content]") as HTMLElement;

      touch("touchstart", 50, 20, press);
      touch("touchmove", 50, 60, press);
      vi.advanceTimersByTime(600);
      touch("touchmove", 50, 140, press);

      expect(dragManager.isDragging).toBe(false);
      touch("touchend", 50, 140, press);
      dragManager.destroy();
    });

    describe("a still long press on a phone, which has no + and ⋮⋮", () => {
      const original = window.matchMedia;
      const media = (phone: boolean): void => {
        Object.defineProperty(window, "matchMedia", {
          configurable: true,
          value: vi.fn((query: string) => ({ matches: phone && query.includes("pointer: coarse"), media: query })),
        });
      };

      afterEach(() => {
        Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
      });

      const holdStill = (
        phone: boolean,
        nest?: (blocks: Block[]) => void,
      ): { opened: Mock; end: Event; modules: BlokModules; blocks: Block[] } => {
        media(phone);
        const open = vi.fn(() => Promise.resolve());
        const { dragManager, blocks, wrapper, modules } = createDragManager({
          BlockSettings: { open, opened: false } as unknown as BlokModules["BlockSettings"],
        });

        document.body.appendChild(wrapper);
        blocks.forEach((block) => {
          block.holder.setAttribute("data-blok-testid", "block-wrapper");
          wrapper.appendChild(block.holder);
        });
        nest?.(blocks);
        const press = blocks[1].holder.querySelector("[data-blok-element-content]") as HTMLElement;
        const event = (type: string): Event => {
          const made = new Event(type, { bubbles: true, cancelable: true });
          const point = { clientX: 50, clientY: 70, identifier: 1, target: press };

          Object.defineProperty(made, "touches", { value: type === "touchend" ? [] : [point] });
          Object.defineProperty(made, "changedTouches", { value: [point] });

          return made;
        };

        press.dispatchEvent(event("touchstart"));
        vi.advanceTimersByTime(600);
        const end = event("touchend");

        press.dispatchEvent(end);
        dragManager.destroy();

        return { opened: open, end, modules, blocks };
      };

      it("opens the block menu of the pressed block on release, and moves nothing", () => {
        const { opened, end, modules, blocks } = holdStill(true);

        expect(opened).toHaveBeenCalledTimes(1);
        expect(opened.mock.calls[0][0]).toBe(blocks[1]);
        expect(modules.BlockManager.move).not.toHaveBeenCalled();
        // The release's own click would land on the page behind the sheet.
        expect(end.defaultPrevented).toBe(true);
      });

      // The same block the tap and hover paths pick (resolveHoveredBlockWrapper).
      const nestIn = (parent: Block, child: Block, slot: string): void => {
        const container = document.createElement("div");

        container.setAttribute(slot, "");
        container.appendChild(child.holder);
        parent.holder.querySelector("[data-blok-element-content]")?.appendChild(container);
      };

      it("opens the callout's menu for a hold on the callout's own text line", () => {
        const { opened, modules, blocks } = holdStill(true, (all) => nestIn(all[0], all[1], "data-blok-child-toolbar"));

        expect(opened).toHaveBeenCalledTimes(1);
        expect(opened.mock.calls[0][0]).toBe(blocks[0]);
        expect(modules.Toolbar.moveAndOpen).toHaveBeenCalledWith(blocks[0]);
        // The menu's actions (Delete, Duplicate) act on the current block.
        expect(modules.BlockManager.currentBlock).toBe(blocks[0]);
      });

      it("opens the table's menu for a hold on a block inside a table cell", () => {
        const { opened, modules, blocks } = holdStill(true, (all) => nestIn(all[0], all[1], "data-blok-table-cell-blocks"));

        expect(opened).toHaveBeenCalledTimes(1);
        expect(opened.mock.calls[0][0]).toBe(blocks[0]);
        expect(modules.Toolbar.moveAndOpen).toHaveBeenCalledWith(blocks[0]);
        // The menu's actions (Delete, Duplicate) act on the current block.
        expect(modules.BlockManager.currentBlock).toBe(blocks[0]);
      });

      it("opens nothing where the + and ⋮⋮ show, a tablet or a mouse", () => {
        const { opened, end } = holdStill(false);

        expect(opened).not.toHaveBeenCalled();
        expect(end.defaultPrevented).toBe(false);
      });
    });

    it("asks for the + and handle at the resting pointer after a drop, not beside a block it picked itself", () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 100, 100, 50));

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 20 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 20 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 140 }));
      (modules.Toolbar.moveAndOpen as Mock).mockClear();
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 140 }));

      expect(modules.Toolbar.settleAt).toHaveBeenLastCalledWith({ x: 50, y: 140 });
      expect(modules.Toolbar.moveAndOpen).not.toHaveBeenCalled();
    });

    it("fires the moved() hook on a same-slot drop so list items can re-nest (regression)", () => {
      // Regression (commit 7baeee54): dropping a block at the slot it already
      // occupies (drop on the bottom edge of its immediate predecessor) makes
      // fromIndex === toIndex, so the flat array does not change. The moved()
      // lifecycle hook MUST still fire — list items recompute their depth only
      // there — otherwise dropping a top-level item at the end of a nested
      // sub-list it already follows silently does nothing.
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      // Drag block-2 (index 1) and drop it on the BOTTOM edge of block-1
      // (index 0) — the slot block-2 already occupies.
      const sourceBlock = blocks[1];
      const targetBlock = blocks[0];

      // The dragged row sits below the target: the pointer is on the target, not on it.
      (sourceBlock.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 50, 100, 50));
      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, sourceBlock);

      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      // target block-1 occupies the top of the editor (rect top 0, bottom 50);
      // drop near its bottom edge (central X to avoid the side-drop zones).
      vi.mocked(document.elementFromPoint).mockReturnValue(targetBlock.holder);
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 45 }),
      );

      document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));

      // No flat-array reorder happened (same slot)...
      expect(modules.BlockManager.move).not.toHaveBeenCalled();
      // ...but the moved() hook fired on the dragged block so depth can recompute.
      expect(sourceBlock.call).toHaveBeenCalledWith(
        "moved",
        expect.objectContaining({ fromIndex: 1, toIndex: 1 }),
      );
    });

    it("does NOT re-fire moved() on a flat root-level list reorder, so a dragged subtree keeps its child depths (regression)", () => {
      // The post-drop moved() re-fire exists ONLY to recompute depth for a list
      // item whose STRUCTURAL parent the drop actually changed (it is gated on
      // that). A flat list reorder at root level changes no structural parent, so
      // re-firing would be spurious — and harmful: moved()'s flat path re-runs the
      // maxAllowedDepth cap against the new previous block, collapsing the depths of
      // a dragged nested subtree (a depth-2 grandchild capped to 1). The structural
      // depth recompute IS covered by the save round-trip tests (block-operations)
      // and the nested-drag E2E specs; here we lock in that a plain root reorder
      // triggers NO re-fire.
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      // Shift the content origin far to the right so the central drop X (50, chosen
      // to clear the side-drop zones) reads as the content's LEFT edge — i.e. the
      // cursor selects depth 0 (a plain root reorder), not a horizontal nest.
      (modules.UI.contentRect as { left: number }).left = 1000;

      // Drag the list item at index 1 down past block-4 (index 3) — a real
      // reorder, not a same-slot drop.
      const sourceBlock = blocks[1];
      (sourceBlock as unknown as { name: string }).name = "list";
      sourceBlock.holder.setAttribute("data-list-depth", "0");

      const targetBlock = blocks[3];
      (targetBlock.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 200,
        bottom: 250,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 200,
        toJSON: () => ({}),
      });

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, sourceBlock);

      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      vi.mocked(document.elementFromPoint).mockReturnValue(targetBlock.holder);
      // Bottom half of block-4 -> drop below it (a real move at root depth).
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 240 }),
      );

      document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));

      // A real reorder happened...
      expect(modules.BlockManager.move).toHaveBeenCalled();
      // ...but the drop changed no structural parent (root-level reorder), so the
      // structural re-fire pass must NOT call moved() on the dragged list item.
      // (The stub's BlockManager.move is a no-op, so the in-move moved() doesn't
      // fire either — the re-fire pass is the only thing that could, and it must not.)
      expect(sourceBlock.call).not.toHaveBeenCalledWith(
        "moved",
        expect.objectContaining({}),
      );
    });

    it("should abort handleDrop completely when target became stale mid-drag (Layer 13)", () => {
      // Regression: wrong-block-dropped family.
      //
      // After Layer 9, `DragOperations.moveBlocks` correctly returns an empty
      // result when the target block is no longer in the array. But
      // `DragController.handleDrop` continued running downstream code:
      //   - `resolveParentForDrop(staleTarget)` read stale parentId
      //   - the empty movedBlocks loop was a no-op (safe)
      //   - `getBlockByIndex(-1)` was called for a11y (guarded)
      //   - `Toolbar.moveAndOpen(sourceBlock)` opened on a potentially dead source
      //
      // This is defense-in-depth: when moveBlocks aborts, handleDrop must also
      // abort completely — no downstream side effects that could leak stale
      // state into the toolbar, parent resolution, or a11y layer.
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);

      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      const targetBlock = blocks[2];

      vi.mocked(document.elementFromPoint).mockReturnValue(targetBlock.holder);
      (targetBlock.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 100,
        bottom: 150,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 130 }),
      );

      // Simulate remote Yjs update / undo that removes the target AFTER drag
      // tracking captured it, BUT before mouseup fires.
      vi.mocked(modules.BlockManager.getBlockIndex).mockImplementation(
        (block: Block) => {
          if (block === targetBlock) return -1;

          return blocks.indexOf(block);
        },
      );

      document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));

      // No move ever happens
      expect(modules.BlockManager.move).not.toHaveBeenCalled();
      // No parent re-assignment — resolveParentForDrop must NOT leak side effects
      expect(modules.BlockManager.setBlockParent).not.toHaveBeenCalled();
      // The refused drop still places the + and handle at the pointer, once.
      expect(modules.Toolbar.settleAt).toHaveBeenCalledTimes(1);
      expect(modules.Toolbar.moveAndOpen).not.toHaveBeenCalled();
      // Drag state still cleaned up
      expect(dragManager.isDragging).toBe(false);
    });
  });

  describe("DragPreview + DragA11y integration", () => {
    it("should announce drag start when preview is shown", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      // Preview should be in DOM (visible)
      const preview = document.body.querySelector(
        '[class*="fixed"][class*="pointer-events-none"]',
      );
      expect(preview).not.toBeNull();

      // Announcement should have been made
      expect(announcer.announce).toHaveBeenCalledWith(
        expect.stringContaining("drag"),
        { politeness: "assertive" },
      );

      // Cleanup
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("should announce drop position when target changes", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      // Clear previous calls
      vi.mocked(announcer.announce).mockClear();

      // Move over first target
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[1].holder);
      (blocks[1].holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 50,
        bottom: 100,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 50,
        toJSON: () => ({}),
      });
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 90 }),
      );

      // Move over second target
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 100,
        bottom: 150,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 140 }),
      );

      // Fast forward time to trigger throttled announcement
      vi.advanceTimersByTime(300);

      // Verify the announcement was made with correct message key (observable behavior: user feedback)
      expect(announcer.announce).toHaveBeenCalledWith("a11y.dropPosition", {
        politeness: "polite",
      });

      // Verify the drop indicator is shown on the final target block (observable DOM state)
      expect(blocks[2].holder).toHaveAttribute("data-drop-indicator");

      // Cleanup
      document.dispatchEvent(createMouseEvent("mouseup"));
    });
  });

  describe("ListItemDescendants + DropTargetDetector integration", () => {
    it("should properly detect list item structure during drag", () => {
      const { dragManager, modules, wrapper } = createDragManager();

      // Create a list structure:
      // - parent (depth 0) <- being dragged
      //   - child (depth 1) <- should come along
      // - sibling (depth 0) <- valid target
      const parentBlock = createBlockStub({ id: "parent", listDepth: 0 });
      const childBlock = createBlockStub({ id: "child", listDepth: 1 });
      const siblingBlock = createBlockStub({ id: "sibling", listDepth: 0 });

      const allBlocks = [parentBlock, childBlock, siblingBlock];
      (modules.BlockManager as unknown as { blocks: Block[] }).blocks =
        allBlocks;
      (modules.BlockManager.getBlockIndex as Mock).mockImplementation(
        (block: Block) => allBlocks.indexOf(block),
      );
      (modules.BlockManager.getBlockByIndex as Mock).mockImplementation(
        (index: number) => allBlocks[index],
      );

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, parentBlock);

      // Start drag (parent with its descendant child)
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      expect(dragManager.isDragging).toBe(true);

      // Verify multi-block dragging is set (because descendants are included)
      expect(wrapper).toHaveAttribute(DATA_ATTR.draggingMulti, "true");

      // Cleanup
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("should allow dropping on sibling (not descendant)", () => {
      const { dragManager, modules, wrapper } = createDragManager();

      const parentBlock = createBlockStub({ id: "parent", listDepth: 0 });
      const childBlock = createBlockStub({ id: "child", listDepth: 1 });
      const siblingBlock = createBlockStub({ id: "sibling", listDepth: 0 });

      const allBlocks = [parentBlock, childBlock, siblingBlock];
      (modules.BlockManager as unknown as { blocks: Block[] }).blocks =
        allBlocks;
      (modules.BlockManager.getBlockIndex as Mock).mockImplementation(
        (block: Block) => allBlocks.indexOf(block),
      );
      (modules.BlockManager.getBlockByIndex as Mock).mockImplementation(
        (index: number) => allBlocks[index],
      );

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, parentBlock);

      // Start drag
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      expect(dragManager.isDragging).toBe(true);

      // Try to drop on sibling (should work)
      vi.mocked(document.elementFromPoint).mockReturnValue(siblingBlock.holder);
      (siblingBlock.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 200,
        bottom: 250,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 200,
        toJSON: () => ({}),
      });
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 225 }),
      );

      // Sibling should have drop indicator
      expect(siblingBlock.holder).toHaveAttribute("data-drop-indicator");

      // Cleanup
      document.dispatchEvent(createMouseEvent("mouseup"));
    });
  });

  describe("Hierarchy descendants (toggle/parent-child blocks)", () => {
    it("should include toggle children (via contentIds) in the drag operation", () => {
      const { dragManager, modules, wrapper } = createDragManager();

      // Create a toggle structure using the parentId/contentIds hierarchy model:
      // - toggleBlock (contentIds: ['child-1', 'child-2'])
      //   - child1 (parentId: 'toggle')
      //   - child2 (parentId: 'toggle')
      // - unrelated (no parent)
      const toggleBlock = createBlockStub({
        id: "toggle",
        contentIds: ["child-1", "child-2"],
      });
      const child1 = createBlockStub({
        id: "child-1",
        parentId: "toggle",
      });
      const child2 = createBlockStub({
        id: "child-2",
        parentId: "toggle",
      });
      const unrelatedBlock = createBlockStub({ id: "unrelated" });

      const allBlocks = [toggleBlock, child1, child2, unrelatedBlock];
      (modules.BlockManager as unknown as { blocks: Block[] }).blocks =
        allBlocks;
      (modules.BlockManager.getBlockIndex as Mock).mockImplementation(
        (block: Block) => allBlocks.indexOf(block),
      );
      (modules.BlockManager.getBlockByIndex as Mock).mockImplementation(
        (index: number) => allBlocks[index],
      );
      (modules.BlockManager.getBlockById as Mock).mockImplementation(
        (id: string) => allBlocks.find((b) => b.id === id),
      );

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, toggleBlock);

      // Start drag (toggle with its children)
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      expect(dragManager.isDragging).toBe(true);

      // Verify multi-block dragging is set (because toggle children are included)
      expect(wrapper).toHaveAttribute(DATA_ATTR.draggingMulti, "true");

      // Cleanup
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("should include nested hierarchy descendants recursively", () => {
      const { dragManager, modules, wrapper } = createDragManager();

      // Create a nested toggle structure:
      // - toggleBlock (contentIds: ['child-1'])
      //   - child1 (parentId: 'toggle', contentIds: ['grandchild-1'])
      //     - grandchild1 (parentId: 'child-1')
      const toggleBlock = createBlockStub({
        id: "toggle",
        contentIds: ["child-1"],
      });
      const child1 = createBlockStub({
        id: "child-1",
        parentId: "toggle",
        contentIds: ["grandchild-1"],
      });
      const grandchild1 = createBlockStub({
        id: "grandchild-1",
        parentId: "child-1",
      });

      const allBlocks = [toggleBlock, child1, grandchild1];
      (modules.BlockManager as unknown as { blocks: Block[] }).blocks =
        allBlocks;
      (modules.BlockManager.getBlockIndex as Mock).mockImplementation(
        (block: Block) => allBlocks.indexOf(block),
      );
      (modules.BlockManager.getBlockByIndex as Mock).mockImplementation(
        (index: number) => allBlocks[index],
      );
      (modules.BlockManager.getBlockById as Mock).mockImplementation(
        (id: string) => allBlocks.find((b) => b.id === id),
      );

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, toggleBlock);

      // Start drag
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      expect(dragManager.isDragging).toBe(true);

      // Should be multi-block (toggle + child + grandchild = 3 blocks)
      expect(wrapper).toHaveAttribute(DATA_ATTR.draggingMulti, "true");

      // Cleanup
      document.dispatchEvent(createMouseEvent("mouseup"));
    });

    it("should not include hierarchy children for selected block drags", () => {
      const { dragManager, modules, wrapper } = createDragManager();

      // Toggle with children, but block is selected (multi-selection drag)
      const toggleBlock = createBlockStub({
        id: "toggle",
        selected: true,
        contentIds: ["child-1"],
      });
      const child1 = createBlockStub({
        id: "child-1",
        parentId: "toggle",
      });

      const allBlocks = [toggleBlock, child1];
      (modules.BlockManager as unknown as { blocks: Block[] }).blocks =
        allBlocks;
      (modules.BlockManager.getBlockIndex as Mock).mockImplementation(
        (block: Block) => allBlocks.indexOf(block),
      );
      (modules.BlockManager.getBlockByIndex as Mock).mockImplementation(
        (index: number) => allBlocks[index],
      );
      (modules.BlockManager.getBlockById as Mock).mockImplementation(
        (id: string) => allBlocks.find((b) => b.id === id),
      );

      // Set up block selection to return the toggle as selected
      (
        modules.BlockSelection as unknown as { selectedBlocks: Block[] }
      ).selectedBlocks = [toggleBlock];

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, toggleBlock);

      // Start drag
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      expect(dragManager.isDragging).toBe(true);

      // Should NOT be multi-block because selected blocks use selection, not hierarchy
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.draggingMulti);

      // Cleanup
      document.dispatchEvent(createMouseEvent("mouseup"));
    });
  });

  describe("component cleanup coordination", () => {
    it("should clean up all components after drag completes", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      expect(dragManager.isDragging).toBe(true);

      // Set up target for drop - use the second block as a valid target
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[1].holder);
      (blocks[1].holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 50,
        bottom: 100,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 50,
        toJSON: () => ({}),
      });

      // Drop immediately without additional mousemove after setting target
      document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));

      // Verify cleanup - all attributes removed
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.dragging);
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.draggingMulti);
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.duplicating);

      // Preview removed
      const preview = document.body.querySelector(
        '[class*="fixed"][class*="pointer-events-none"]',
      );
      expect(preview).toBeNull();
    });

    it("should prevent drag from starting when cancelled during tracking phase", () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement("div");
      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start tracking but don't pass drag threshold
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );

      expect(dragManager.isDragging).toBe(false);

      // Cancel via public API during tracking phase (simulates external cancellation like menu opening)
      dragManager.cancelTracking();

      // Move mouse enough that would normally trigger drag
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      // Drag should not have started
      expect(dragManager.isDragging).toBe(false);

      // No drag attributes should be set
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.dragging);
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.draggingMulti);

      // No operations should have been executed
      expect(modules.BlockManager.move).not.toHaveBeenCalled();
      expect(modules.BlockManager.insert).not.toHaveBeenCalled();
    });
  });

  describe("Drop parent-child relationship updates", () => {
    /**
     * Helper to perform a full drag-drop operation.
     * Sets up the drag from sourceBlock, positions cursor over targetBlock,
     * and releases the mouse to trigger handleDrop.
     */
    const performDragDrop = (
      dragManager: DragManager,
      wrapper: HTMLDivElement,
      sourceBlock: Block,
      targetBlock: Block,
      edge: "top" | "bottom",
    ): void => {
      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, sourceBlock);

      // Start drag from source
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      // Position cursor over target block
      vi.mocked(document.elementFromPoint).mockReturnValue(
        targetBlock.holder,
      );

      // Within 7px of an edge: the line wins over a closed toggle's onto zone.
      const targetY = edge === "top" ? 105 : 146;

      (targetBlock.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 100,
        bottom: 150,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: targetY }),
      );

      // Drop
      document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));
    };

    /**
     * Creates a BlockManager mock that actually reorders its blocks array on move,
     * so that DragOperations.moveSingleBlock can retrieve the correct moved block.
     */
    const createBlockManagerMock = (
      allBlocks: Block[],
    ): BlokModules["BlockManager"] => {
      const blocks = [...allBlocks];

      return {
        blocks,
        getBlockIndex: vi.fn((block: Block) => blocks.indexOf(block)),
        getBlockByIndex: vi.fn((index: number) => blocks[index]),
        getBlockById: vi.fn((id: string) =>
          blocks.find((b) => b.id === id),
        ),
        move: vi.fn((toIndex: number, fromIndex: number) => {
          const [block] = blocks.splice(fromIndex, 1);

          blocks.splice(toIndex, 0, block);
        }),
        insert: vi.fn(),
        setBlockParent: vi.fn(),
        setBlockIndent: vi.fn(),
      } as unknown as BlokModules["BlockManager"];
    };

    it("should set parent to toggle id when dropping on bottom of a toggle block", () => {
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
      });

      // Add the toggle-open DOM attribute that toggle tools set
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const paragraphBlock = createBlockStub({
        id: "paragraph-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [paragraphBlock, toggleBlock];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        paragraphBlock,
        toggleBlock,
        "bottom",
      );

      // setBlockParent should be called with the dragged block and the toggle's id
      expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
        expect.objectContaining({ id: "paragraph-1" }),
        "toggle-1",
      );
    });

    it("nests the dropped block as the first child of a block showing its own drop-into zone", () => {
      const tabBlock = createBlockStub({
        id: "tab-1",
        name: "tab",
        parentId: null,
      });
      const zone = document.createElement("div");

      zone.setAttribute("data-blok-drop-into", "");
      tabBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(zone);

      const paragraphBlock = createBlockStub({
        id: "paragraph-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [paragraphBlock, tabBlock];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        paragraphBlock,
        tabBlock,
        "bottom",
      );

      const paragraphParents = vi
        .mocked(modules.BlockManager.setBlockParent)
        .mock.calls.filter(([block]) => block === paragraphBlock)
        .map(([, parentId]) => parentId);

      expect(paragraphParents.at(-1)).toBe("tab-1");
    });

    it("should set parent to target's parent when dropping on bottom of a child block", () => {
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
        contentIds: ["child-1"],
      });
      const childBlock = createBlockStub({
        id: "child-1",
        name: "paragraph",
        parentId: "toggle-1",
      });
      const looseBlock = createBlockStub({
        id: "loose-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [looseBlock, toggleBlock, childBlock];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        looseBlock,
        childBlock,
        "bottom",
      );

      // setBlockParent should be called with the toggle's id (the child's parent)
      expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
        expect.objectContaining({ id: "loose-1" }),
        "toggle-1",
      );
    });

    it("should set parent to null when dropping on bottom of a root-level non-toggle block", () => {
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
        contentIds: ["nested-1"],
      });
      const nestedBlock = createBlockStub({
        id: "nested-1",
        name: "paragraph",
        parentId: "toggle-1",
      });
      const rootBlock = createBlockStub({
        id: "root-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [toggleBlock, nestedBlock, rootBlock];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        nestedBlock,
        rootBlock,
        "bottom",
      );

      // setBlockParent should be called with null (root level)
      expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
        expect.objectContaining({ id: "nested-1" }),
        null,
      );
    });

    it("should set parent to toggle heading id when dropping on bottom of a toggle heading", () => {
      // Bug 1: Toggle headings (header with data-blok-toggle-open) were ignored
      // because resolveParentForDrop only checked block.name === 'toggle'
      const toggleHeading = createBlockStub({
        id: "toggle-heading-1",
        name: "header",
        parentId: null,
      });

      // Add the toggle-open DOM attribute that toggle headings have
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleHeading.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const paragraphBlock = createBlockStub({
        id: "paragraph-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [paragraphBlock, toggleHeading];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        paragraphBlock,
        toggleHeading,
        "bottom",
      );

      // setBlockParent should be called with the toggle heading's id
      expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
        expect.objectContaining({ id: "paragraph-1" }),
        "toggle-heading-1",
      );
    });

    it("should set parent to nested toggle id when dropping on bottom of a nested toggle", () => {
      // Bug 5: Nested toggles (parentId !== null) couldn't accept children
      // because resolveParentForDrop required parentId === null
      const outerToggle = createBlockStub({
        id: "outer-toggle",
        name: "toggle",
        parentId: null,
        contentIds: ["inner-toggle"],
      });

      // Add toggle-open attribute to outer toggle
      const outerToggleWrapper = document.createElement("div");

      outerToggleWrapper.setAttribute("data-blok-toggle-open", "true");
      outerToggle.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(outerToggleWrapper);

      const innerToggle = createBlockStub({
        id: "inner-toggle",
        name: "toggle",
        parentId: "outer-toggle",
      });

      // Add toggle-open attribute to inner toggle
      const innerToggleWrapper = document.createElement("div");

      innerToggleWrapper.setAttribute("data-blok-toggle-open", "true");
      innerToggle.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(innerToggleWrapper);

      const looseBlock = createBlockStub({
        id: "loose-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [looseBlock, outerToggle, innerToggle];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        looseBlock,
        innerToggle,
        "bottom",
      );

      // setBlockParent should be called with the INNER toggle's id (not the outer toggle)
      expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
        expect.objectContaining({ id: "loose-1" }),
        "inner-toggle",
      );
    });

    it("should preserve internal hierarchy when dragging a toggle with children", () => {
      // Bug 3: When dragging a toggle with auto-collected children,
      // handleDrop applied the same newParentId to ALL moved blocks,
      // orphaning the children from their toggle parent
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
        contentIds: ["child-a", "child-b"],
      });

      // Add toggle-open attribute
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const childA = createBlockStub({
        id: "child-a",
        name: "paragraph",
        parentId: "toggle-1",
      });
      const childB = createBlockStub({
        id: "child-b",
        name: "paragraph",
        parentId: "toggle-1",
      });
      const targetBlock = createBlockStub({
        id: "target-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [toggleBlock, childA, childB, targetBlock];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        toggleBlock,
        targetBlock,
        "bottom",
      );

      // setBlockParent SHOULD be called for child-a and child-b with their existing parentId
      // to restore their DOM placement inside the toggle container (which move() displaces).
      // The logical parent relationship is unchanged — only the DOM is being fixed.
      const setBlockParentCalls = vi.mocked(
        modules.BlockManager.setBlockParent,
      ).mock.calls;

      const child_a_call = setBlockParentCalls.find(
        ([block]) => (block).id === "child-a",
      );
      const child_b_call = setBlockParentCalls.find(
        ([block]) => (block).id === "child-b",
      );

      // Called with their own parentId (toggle-1), not with the new drop parentId
      expect(child_a_call).toBeDefined();
      expect(child_a_call?.[1]).toBe("toggle-1");
      expect(child_b_call).toBeDefined();
      expect(child_b_call?.[1]).toBe("toggle-1");
    });

    it("should NOT hide block and NOT reparent when dropping onto bottom edge of a collapsed toggle", () => {
      // Previously (buggy): dropping on a closed toggle reparented the block as a
      // hidden child. Now the block should stay at root level and remain visible,
      // because the drop indicator showed root level for a closed toggle.
      const collapsedToggle = createBlockStub({
        id: "collapsed-toggle",
        name: "toggle",
        parentId: null,
      });

      // Add toggle-open attribute set to "false" (collapsed)
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "false");
      collapsedToggle.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const paragraphBlock = createBlockStub({
        id: "paragraph-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [paragraphBlock, collapsedToggle];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        paragraphBlock,
        collapsedToggle,
        "bottom",
      );

      // setBlockParent should NOT be called with "collapsed-toggle" — the block
      // must not become a child of the closed toggle
      expect(modules.BlockManager.setBlockParent).not.toHaveBeenCalledWith(
        expect.anything(),
        "collapsed-toggle",
      );
      // The block should NOT be hidden (it stays at root level, not a child)
      expect(paragraphBlock.holder.classList.contains("hidden")).toBe(false);
    });

    it("should call setBlockParent when reordering between toggle children (same parent)", () => {
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
        contentIds: ["child-1", "child-2"],
      });
      const child1 = createBlockStub({
        id: "child-1",
        name: "paragraph",
        parentId: "toggle-1",
      });
      const child2 = createBlockStub({
        id: "child-2",
        name: "paragraph",
        parentId: "toggle-1",
      });

      const allBlocks = [toggleBlock, child1, child2];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      // Drag child-2 to bottom of child-1 (both are already children of toggle-1)
      performDragDrop(dragManager, wrapper, child2, child1, "bottom");

      // setBlockParent MUST be called even though child-2 already has toggle-1 as parent,
      // so that the DOM order within [data-blok-toggle-children] is synced to match the flat array
      expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
        expect.objectContaining({ id: "child-2" }),
        "toggle-1",
      );
    });

    it("should call rendered() on affected parent blocks after reparenting", () => {
      // After dropping a block into a toggle, the toggle tool needs its rendered()
      // lifecycle called so it can update body placeholder visibility.
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
      });

      // Add the toggle-open DOM attribute
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const paragraphBlock = createBlockStub({
        id: "paragraph-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [paragraphBlock, toggleBlock];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        paragraphBlock,
        toggleBlock,
        "bottom",
      );

      // The toggle (new parent) should have call('rendered') invoked
      expect(toggleBlock.call).toHaveBeenCalledWith("rendered");
    });

    it("should call rendered() on old parent when dragging last child out of a toggle", () => {
      // When the last child is dragged out, the old parent toggle needs
      // rendered() called so it can show the body placeholder again.
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
        contentIds: ["child-1"],
      });

      // Add toggle-open attribute
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const childBlock = createBlockStub({
        id: "child-1",
        name: "paragraph",
        parentId: "toggle-1",
      });

      const rootTarget = createBlockStub({
        id: "root-target",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [toggleBlock, childBlock, rootTarget];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      // Drag child out of toggle to below root-target
      performDragDrop(dragManager, wrapper, childBlock, rootTarget, "bottom");

      // The old parent toggle should have call('rendered') invoked
      expect(toggleBlock.call).toHaveBeenCalledWith("rendered");
    });

    it("keeps a toggle child dropped on its own toggle title inside, as Notion does", () => {
      // Notion keeps the child in the toggle (first-child slot). It leaves the
      // toggle only from left of the last child, or from below the toggle.
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
        contentIds: ["child-1"],
      });

      // Add toggle-open DOM attribute so isToggleableBlock returns true
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const childBlock = createBlockStub({
        id: "child-1",
        name: "paragraph",
        parentId: "toggle-1",
      });

      const allBlocks = [toggleBlock, childBlock];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      // Drag the child onto the bottom edge of its own toggle parent
      performDragDrop(dragManager, wrapper, childBlock, toggleBlock, "bottom");

      expect(modules.BlockManager.setBlockParent).not.toHaveBeenCalledWith(
        expect.objectContaining({ id: "child-1" }),
        null,
      );
    });

    it("should set parentId to null (root level) when dropping onto bottom edge of a CLOSED toggle", () => {
      // Bug: resolveParentForDrop uses isToggleableBlock which returns true for both
      // open AND closed toggles. DropTargetDetector only shows "entering toggle"
      // indicator for OPEN toggles, so for a closed toggle the indicator shows root
      // level — but the block was being reparented as a hidden child. The fix is to
      // only reparent when the toggle is open.
      const closedToggle = createBlockStub({
        id: "closed-toggle",
        name: "toggle",
        parentId: null,
      });

      // Add the toggle-open DOM attribute set to "false" (closed toggle)
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "false");
      closedToggle.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const paragraphBlock = createBlockStub({
        id: "paragraph-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [paragraphBlock, closedToggle];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(
        dragManager,
        wrapper,
        paragraphBlock,
        closedToggle,
        "bottom",
      );

      // setBlockParent should NOT be called with "closed-toggle" — the block
      // must remain at root level (no reparenting to the closed toggle).
      // Note: since the block is already at root (parentId === null), setBlockParent
      // is skipped entirely rather than being called with null.
      expect(modules.BlockManager.setBlockParent).not.toHaveBeenCalledWith(
        expect.anything(),
        "closed-toggle",
      );
      // The block should NOT be hidden since it stays at root level
      expect(paragraphBlock.holder.classList.contains("hidden")).toBe(false);
    });

    it("should call setBlockParent when reordering a toggle child within the same toggle", () => {
      // Bug: reordering within a toggle was silently skipped because
      // movedBlock.parentId === newParentId, so setBlockParent was never called
      // and the DOM order in [data-blok-toggle-children] was never synced.
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
        contentIds: ["child-a", "child-b"],
      });

      // Add the toggle-open DOM attribute
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const childA = createBlockStub({
        id: "child-a",
        name: "paragraph",
        parentId: "toggle-1",
      });
      const childB = createBlockStub({
        id: "child-b",
        name: "paragraph",
        parentId: "toggle-1",
      });

      const allBlocks = [toggleBlock, childA, childB];
      const blockManagerMock = createBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      // Drag childA (first child) onto the bottom half of childB (second child)
      // This should reorder them to [childB, childA] within the toggle
      performDragDrop(dragManager, wrapper, childA, childB, "bottom");

      // setBlockParent must be called to sync the DOM order within the toggle container,
      // even though childA's parentId (toggle-1) hasn't changed
      expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
        expect.objectContaining({ id: "child-a" }),
        "toggle-1",
      );
    });

    describe("toggle own-marker, source roots and escape placement", () => {
      /** Puts a toggle marker on the block's own content, like the toggle tools do. */
      const markToggle = (block: Block, open: boolean): void => {
        const marker = document.createElement("div");

        marker.setAttribute("data-blok-toggle-open", String(open));
        block.holder.querySelector("[data-blok-element-content]")!.appendChild(marker);
      };

      /** Mounts child holders inside the parent's children container. */
      const nestHolders = (parent: Block, children: Block[]): void => {
        const container = document.createElement("div");

        container.setAttribute("data-blok-toggle-children", "");
        children.forEach((child) => container.appendChild(child.holder));
        parent.holder.querySelector("[data-blok-element-content]")!.appendChild(container);
      };

      const setup = (allBlocks: Block[]): ReturnType<typeof createDragManager> => {
        const setupResult = createDragManager({
          BlockManager: createBlockManagerMock(allBlocks),
        });

        document.body.appendChild(setupResult.wrapper);
        allBlocks.forEach((block) => {
          if (block.holder.parentElement === null) {
            setupResult.wrapper.appendChild(block.holder);
          }
        });

        return setupResult;
      };

      const order = (modules: BlokModules): string[] =>
        modules.BlockManager.blocks.map((block) => block.id);

      /**
       * Drags `source` to just below `container`'s whole box (its holder spans
       * 100..150 and wraps its shown children): Notion drops after the container.
       */
      const dropBelow = (
        dragManager: ReturnType<typeof createDragManager>["dragManager"],
        source: Block,
        container: Block,
        altKey = false,
      ): void => {
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, source);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 100 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(container.holder);
        (container.holder.getBoundingClientRect as Mock).mockReturnValue({
          top: 100, bottom: 150, left: 0, right: 100, width: 100, height: 50, x: 0, y: 100, toJSON: () => ({}),
        });
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 160 }));
        document.dispatchEvent(createMouseEvent("mouseup", { altKey }));
      };

      it("does not swallow a block dropped below a COLLAPSED toggle that holds an open nested toggle", () => {
        const collapsed = createBlockStub({ id: "collapsed", name: "toggle", contentIds: ["inner"] });
        const inner = createBlockStub({ id: "inner", name: "toggle", parentId: "collapsed" });
        const paragraph = createBlockStub({ id: "para" });

        markToggle(collapsed, false);
        markToggle(inner, true);
        nestHolders(collapsed, [inner]);

        const { dragManager, modules, wrapper } = setup([paragraph, collapsed, inner]);

        performDragDrop(dragManager, wrapper, paragraph, collapsed, "bottom");

        expect(modules.BlockManager.setBlockParent).not.toHaveBeenCalledWith(
          expect.objectContaining({ id: "para" }),
          "collapsed",
        );
        expect(paragraph.holder.classList.contains("hidden")).toBe(false);
      });

      it("does not hide a block dropped into a callout that holds a collapsed toggle", () => {
        const callout = createBlockStub({ id: "callout", name: "callout", contentIds: ["inner", "sib"] });
        const inner = createBlockStub({ id: "inner", name: "toggle", parentId: "callout" });
        const sibling = createBlockStub({ id: "sib", parentId: "callout" });
        const paragraph = createBlockStub({ id: "para" });

        markToggle(inner, false);
        nestHolders(callout, [inner, sibling]);

        const { dragManager, modules, wrapper } = setup([paragraph, callout, inner, sibling]);

        performDragDrop(dragManager, wrapper, paragraph, sibling, "bottom");

        expect(paragraph.holder.classList.contains("hidden")).toBe(false);
        expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
          expect.objectContaining({ id: "para" }),
          "callout",
        );
      });

      it("lets a nested toggle WITH children leave its parent from below the parent", () => {
        const a = createBlockStub({ id: "a" });
        const outer = createBlockStub({ id: "outer", name: "toggle", contentIds: ["inner"] });
        const inner = createBlockStub({ id: "inner", name: "toggle", parentId: "outer", contentIds: ["leaf"] });
        const leaf = createBlockStub({ id: "leaf", parentId: "inner" });
        const b = createBlockStub({ id: "b" });

        markToggle(outer, true);
        markToggle(inner, true);
        nestHolders(outer, [inner]);

        const { dragManager, modules } = setup([a, outer, inner, leaf, b]);

        dropBelow(dragManager, inner, outer);

        expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
          expect.objectContaining({ id: "inner" }),
          null,
        );
        expect(modules.BlockManager.setBlockParent).not.toHaveBeenCalledWith(
          expect.objectContaining({ id: "inner" }),
          "outer",
        );
      });

      it("lands an escaping child after the toggle's last descendant, not in the first-child slot", () => {
        const a = createBlockStub({ id: "a" });
        const outer = createBlockStub({ id: "outer", name: "toggle", contentIds: ["inner", "x"] });
        const inner = createBlockStub({ id: "inner", name: "toggle", parentId: "outer", contentIds: ["leaf"] });
        const leaf = createBlockStub({ id: "leaf", parentId: "inner" });
        const x = createBlockStub({ id: "x", parentId: "outer" });
        const b = createBlockStub({ id: "b" });

        markToggle(outer, true);
        markToggle(inner, true);
        nestHolders(outer, [inner, x]);

        const { dragManager, modules } = setup([a, outer, inner, leaf, x, b]);

        dropBelow(dragManager, inner, outer);

        expect(order(modules)).toEqual(["a", "outer", "x", "inner", "leaf", "b"]);
        expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
          expect.objectContaining({ id: "inner" }),
          null,
        );
      });

      it("announces the position an escaping child really lands at", () => {
        const a = createBlockStub({ id: "a" });
        const outer = createBlockStub({ id: "outer", name: "toggle", contentIds: ["inner", "x"] });
        const inner = createBlockStub({ id: "inner", name: "toggle", parentId: "outer", contentIds: ["leaf"] });
        const leaf = createBlockStub({ id: "leaf", parentId: "inner" });
        const x = createBlockStub({ id: "x", parentId: "outer" });
        const b = createBlockStub({ id: "b" });

        markToggle(outer, true);
        markToggle(inner, true);
        nestHolders(outer, [inner, x]);

        const { dragManager, modules } = setup([a, outer, inner, leaf, x, b]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, inner);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 100 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(outer.holder);
        (outer.holder.getBoundingClientRect as Mock).mockReturnValue({
          top: 100, bottom: 150, left: 0, right: 100, width: 100, height: 50, x: 0, y: 100, toJSON: () => ({}),
        });
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 160 }));
        vi.advanceTimersByTime(300);

        // Lands as a, outer, x, inner, leaf, b: position 4 of 6.
        expect(modules.I18n.t).toHaveBeenLastCalledWith("a11y.dropPosition", { position: 4, total: 6 });

        document.dispatchEvent(createMouseEvent("mouseup"));
        expect(order(modules)).toEqual(["a", "outer", "x", "inner", "leaf", "b"]);
      });

      it("starts a line inside a container at the child's own box, not one indent before it", () => {
        const callout = createBlockStub({ id: "co", name: "callout", contentIds: ["c1", "c2"] });
        const c1 = createBlockStub({ id: "c1", parentId: "co" });
        const c2 = createBlockStub({ id: "c2", parentId: "co" });
        const paragraph = createBlockStub({ id: "para" });

        nestHolders(callout, [c1, c2]);
        c1.holder.setAttribute("data-blok-depth", "1");
        (callout.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 200));
        (callout.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 200));
        (c1.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 40, 400, 40));
        (c1.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(21, 40, 357, 40));

        const { dragManager } = setup([paragraph, callout, c1, c2]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(c1.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 200, clientY: 75 }));

        expect(c1.holder.getAttribute("data-drop-indicator")).toBe("bottom");
        expect(c1.holder.style.getPropertyValue("--drop-indicator-side-left")).toBe("21px");

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      it("ends a line inside a container 6px further in per level, as Notion's nested block box", () => {
        const callout = createBlockStub({ id: "co", name: "callout", contentIds: ["c1", "c2"] });
        const c1 = createBlockStub({ id: "c1", parentId: "co" });
        const c2 = createBlockStub({ id: "c2", parentId: "co" });
        const paragraph = createBlockStub({ id: "para" });

        nestHolders(callout, [c1, c2]);
        (callout.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 200));
        (callout.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 200));
        (c1.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 40, 400, 40));
        (c1.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(21, 40, 357, 40));

        const { dragManager } = setup([paragraph, callout, c1, c2]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(c1.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 200, clientY: 75 }));

        expect(c1.holder.getAttribute("data-drop-indicator")).toBe("bottom");
        // Content ends 22px before the holder; one level in adds 6.
        expect(c1.holder.style.getPropertyValue("--drop-indicator-side-right")).toBe("28px");

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      // Notion r14: bullet > open toggle > child: the child line ends 12px in, two levels.
      it("counts a container's own flat nesting in its children's line end", () => {
        const bullet = createBlockStub({ id: "b1", name: "list" });
        const callout = createBlockStub({ id: "co", name: "callout", parentId: "b1", contentIds: ["c1", "c2"] });
        const c1 = createBlockStub({ id: "c1", parentId: "co" });
        const c2 = createBlockStub({ id: "c2", parentId: "co" });
        const paragraph = createBlockStub({ id: "para" });

        nestHolders(callout, [c1, c2]);
        (bullet.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, -40, 400, 40));
        (callout.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(30, 0, 370, 200));
        (callout.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(30, 0, 370, 200));
        (c1.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(30, 40, 370, 40));
        (c1.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(51, 40, 327, 40));

        const { dragManager } = setup([paragraph, bullet, callout, c1, c2]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(c1.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 200, clientY: 75 }));

        expect(c1.holder.getAttribute("data-drop-indicator")).toBe("bottom");
        // Content ends 22px before the holder; two levels in add 12.
        expect(c1.holder.style.getPropertyValue("--drop-indicator-side-right")).toBe("34px");

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      it("steps a right-to-left list item's line in on its left, the end of its line", () => {
        const callout = createBlockStub({ id: "co", name: "callout", contentIds: ["c1", "c2"] });
        const c1 = createBlockStub({ id: "c1", name: "list", parentId: "co", listDepth: 0 });
        const c2 = createBlockStub({ id: "c2", parentId: "co" });
        const paragraph = createBlockStub({ id: "para" });
        const content = c1.holder.querySelector("[data-blok-element-content]") as HTMLElement;
        const item = document.createElement("div");
        const text = document.createElement("div");

        item.setAttribute("role", "listitem");
        item.style.direction = "rtl";
        text.setAttribute("data-blok-testid", "list-content-container");
        item.appendChild(text);
        content.appendChild(item);
        nestHolders(callout, [c1, c2]);
        (callout.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 200));
        (c1.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 40, 400, 40));
        (content.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(21, 40, 357, 40));
        item.getBoundingClientRect = vi.fn(() => new DOMRect(21, 40, 357, 40));
        text.getBoundingClientRect = vi.fn(() => new DOMRect(21, 40, 330, 40));

        const { dragManager } = setup([paragraph, callout, c1, c2]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(c1.holder);
        // Under the raised child line's half: the row's own line, not its child's.
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 370, clientY: 79 }));

        expect(c1.holder.getAttribute("data-drop-indicator")).toBe("bottom");
        // The line ends on the left in RTL: the content starts 21px in, plus one level.
        expect(c1.holder.style.getPropertyValue("--drop-indicator-side-left")).toBe("27px");

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      it("ends the halo of a nested container 6px further in", () => {
        const outer = createBlockStub({ id: "out", name: "callout", contentIds: ["q"] });
        const quote = createBlockStub({ id: "q", name: "quote", parentId: "out", contentIds: ["c1"] });
        const c1 = createBlockStub({ id: "c1", parentId: "q" });
        const paragraph = createBlockStub({ id: "para" });

        nestHolders(outer, [quote]);
        nestHolders(quote, [c1]);
        (outer.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 200));
        (outer.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 200));
        (quote.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(10, 20, 380, 100));
        (quote.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(10, 20, 370, 100));
        (c1.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(20, 40, 360, 40));
        (c1.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(20, 40, 360, 40));

        const { dragManager } = setup([paragraph, outer, quote, c1]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(c1.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 200, clientY: 75 }));

        expect(quote.holder).toHaveAttribute("data-blok-drop-parent");
        // Content ends 10px before the holder; the quote is one level in.
        expect(quote.holder.style.getPropertyValue("--drop-parent-right")).toBe("16px");

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      it("shows no root line under the last child of a toggle whose box reaches 6px under it (a paragraph follows), as Notion does", () => {
        const toggle = createBlockStub({ id: "t", name: "toggle", contentIds: ["c"] });
        const child = createBlockStub({ id: "c", parentId: "t" });
        const paragraph = createBlockStub({ id: "para" });

        markToggle(toggle, true);
        nestHolders(toggle, [child]);
        (toggle.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 100, 106));
        (toggle.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 100, 100));
        (child.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(32, 50, 68, 50));

        const { dragManager } = setup([paragraph, toggle, child]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(child.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 60, clientY: 95 }));

        expect(child.holder.getAttribute("data-drop-indicator")).toBe("bottom");
        expect(child.holder).not.toHaveAttribute("data-drop-indicator-lead");

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      it("stacks the root line under the last child of a toggle that closes up on it (a toggle follows), as Notion does", () => {
        const toggle = createBlockStub({ id: "t", name: "toggle", contentIds: ["c"] });
        const child = createBlockStub({ id: "c", parentId: "t" });
        const paragraph = createBlockStub({ id: "para" });

        markToggle(toggle, true);
        nestHolders(toggle, [child]);
        (toggle.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 100, 100));
        (toggle.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 100, 100));
        (child.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(32, 50, 68, 50));

        const { dragManager } = setup([paragraph, toggle, child]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(child.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 60, clientY: 95 }));

        expect(child.holder.getAttribute("data-drop-indicator")).toBe("bottom");
        expect(child.holder).toHaveAttribute("data-drop-indicator-lead");
        expect(child.holder.style.getPropertyValue("--drop-hint-reach")).toBe("32px");

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      /*
       * Notion r6 item 11: three open toggles and a last child. Every line inside
       * the outermost toggle is drawn with the deeper ones, all on the last row's
       * bottom; the line after the outermost toggle never joins them.
       */
      describe("under the last child of nested toggles", () => {
        const chainSetup = (): { t1: Block; t3: Block; d: Block; dragManager: ReturnType<typeof createDragManager>["dragManager"] } => {
          const t1 = createBlockStub({ id: "t1", name: "toggle", contentIds: ["t2"] });
          const t2 = createBlockStub({ id: "t2", name: "toggle", parentId: "t1", contentIds: ["t3"] });
          const t3 = createBlockStub({ id: "t3", name: "toggle", parentId: "t2", contentIds: ["d"] });
          const d = createBlockStub({ id: "d", parentId: "t3" });
          const paragraph = createBlockStub({ id: "para" });
          const place = (block: Block, rect: DOMRect): void => {
            (block.holder.getBoundingClientRect as Mock).mockReturnValue(rect);
            (block.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(rect);
          };

          [t1, t2, t3].forEach((toggle) => markToggle(toggle, true));
          nestHolders(t1, [t2]);
          nestHolders(t2, [t3]);
          nestHolders(t3, [d]);
          // Only the outermost toggle holds the 6px that closes the levels.
          place(t1, new DOMRect(0, 0, 650, 206));
          place(t2, new DOMRect(32, 30, 618, 176));
          place(t3, new DOMRect(64, 60, 586, 146));
          place(d, new DOMRect(96, 160, 554, 40));

          const { dragManager } = setup([paragraph, t1, t2, t3, d]);
          const dragHandle = document.createElement("div");

          dragManager.setupDragHandle(dragHandle, paragraph);
          dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
          document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));

          return { t1, t3, d, dragManager };
        };
        const layers = (el: HTMLElement): number => (el.style.getPropertyValue("--drop-hint-layers").match(/linear-gradient/g) ?? []).length;

        it("adds the line after the outermost toggle when its box closes up on the last row", () => {
          const { t1, d } = chainSetup();

          (t1.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 650, 200));
          vi.mocked(document.elementFromPoint).mockReturnValue(d.holder);
          document.dispatchEvent(createMouseEvent("mousemove", { clientX: 300, clientY: 195 }));

          expect(layers(d.holder)).toBe(3);

          document.dispatchEvent(createMouseEvent("mouseup"));
        });

        it("stacks the lines of every level inside the outermost toggle under the deepest one", () => {
          const { d } = chainSetup();

          vi.mocked(document.elementFromPoint).mockReturnValue(d.holder);
          document.dispatchEvent(createMouseEvent("mousemove", { clientX: 300, clientY: 195 }));

          expect(d.holder.getAttribute("data-drop-indicator")).toBe("bottom");
          expect(layers(d.holder)).toBe(2);

          document.dispatchEvent(createMouseEvent("mouseup"));
        });

        it("draws a level's line on the last row's bottom, with the shallower lines", () => {
          const { t3 } = chainSetup();

          vi.mocked(document.elementFromPoint).mockReturnValue(t3.holder);
          document.dispatchEvent(createMouseEvent("mousemove", { clientX: 70, clientY: 195 }));

          expect(t3.holder.getAttribute("data-drop-indicator")).toBe("bottom");
          expect(t3.holder.style.getPropertyValue("--drop-line-shift")).toBe("-6px");
          expect(layers(t3.holder)).toBe(1);

          document.dispatchEvent(createMouseEvent("mouseup"));
        });

        it("draws the line after the outermost toggle alone, on its own bottom", () => {
          const { t1 } = chainSetup();

          vi.mocked(document.elementFromPoint).mockReturnValue(t1.holder);
          document.dispatchEvent(createMouseEvent("mousemove", { clientX: -10, clientY: 195 }));

          expect(t1.holder.getAttribute("data-drop-indicator")).toBe("bottom");
          expect(t1.holder.style.getPropertyValue("--drop-line-shift")).toBe("");
          expect(t1.holder).not.toHaveAttribute("data-drop-indicator-lead");

          document.dispatchEvent(createMouseEvent("mouseup"));
        });
      });

      // Notion r6 items 11, 12: beside a toggle's child the bar sits 8px out of the child's
      // block box, which ends 6px further in per level; a toggle has no border to keep clear of.
      it("puts the side bar beside a toggle's child 8px out of its nested block box", () => {
        const toggle = createBlockStub({ id: "t", name: "toggle", contentIds: ["c"] });
        const child = createBlockStub({ id: "c", parentId: "t" });
        const paragraph = createBlockStub({ id: "para" });

        markToggle(toggle, true);
        nestHolders(toggle, [child]);
        (toggle.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 100));
        (toggle.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 100));
        (child.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(32, 50, 368, 50));
        (child.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(32, 50, 368, 50));

        const { dragManager } = setup([paragraph, toggle, child]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(child.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 404, clientY: 95 }));

        expect(child.holder.getAttribute("data-drop-indicator")).toBe("right");
        expect(child.holder.style.getPropertyValue("--drop-indicator-side-right")).toBe("6px");

        // A side drop would build columns, which this harness does not mock.
        dragManager.cancelTracking();
      });

      // Notion r14: undo under a held drag may move the blocks, so the drag finds its target again.
      it("finds its target again at the last pointer when asked, after a history step", () => {
        const first = createBlockStub({ id: "a" });
        const second = createBlockStub({ id: "b" });
        const paragraph = createBlockStub({ id: "para" });

        (first.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 40));
        (first.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 40));
        (second.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 40, 400, 40));
        (second.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 40, 400, 40));

        const { dragManager } = setup([paragraph, first, second]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(first.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 200, clientY: 35 }));

        expect(first.holder.getAttribute("data-drop-indicator")).toBe("bottom");

        // The step put "b" under the pointer.
        (first.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 40, 400, 40));
        (first.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 40, 400, 40));
        (second.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 40));
        (second.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 40));
        vi.mocked(document.elementFromPoint).mockReturnValue(second.holder);
        dragManager.retarget();

        expect(first.holder).not.toHaveAttribute("data-drop-indicator");
        expect(second.holder.getAttribute("data-drop-indicator")).toBe("bottom");
        expect(dragManager.isDragging).toBe(true);

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      // Notion r14: beside a flat nested child the bar is the root parent's, as tall as its whole subtree.
      it("puts the side bar of a flat nested child on its root parent, over the whole subtree", () => {
        const parent = createBlockStub({ id: "b1", name: "list" });
        const child = createBlockStub({ id: "b1c", name: "list", parentId: "b1" });
        const paragraph = createBlockStub({ id: "para" });

        document.body.append(parent.holder, child.holder);
        (parent.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 30));
        (parent.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 400, 30));
        (child.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 30, 400, 40));
        (child.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 30, 400, 40));

        const { dragManager } = setup([paragraph, parent, child]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(child.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 440, clientY: 50 }));

        expect(parent.holder.getAttribute("data-drop-indicator")).toBe("right");
        expect(child.holder).not.toHaveAttribute("data-drop-indicator");
        expect(parent.holder.style.getPropertyValue("--drop-indicator-side-bottom")).toBe("-40px");

        dragManager.cancelTracking();
        parent.holder.remove();
        child.holder.remove();
      });

      it("shows no container-level line under a callout's last child, as Notion does", () => {
        const callout = createBlockStub({ id: "co", name: "callout", contentIds: ["c"] });
        const child = createBlockStub({ id: "c", parentId: "co" });
        const paragraph = createBlockStub({ id: "para" });

        nestHolders(callout, [child]);
        (callout.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 100, 100));
        (callout.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 0, 100, 100));
        (child.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(32, 50, 68, 50));

        const { dragManager } = setup([paragraph, callout, child]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 300 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 300 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(child.holder);
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 60, clientY: 95 }));

        expect(child.holder.getAttribute("data-drop-indicator")).toBe("bottom");
        expect(child.holder).not.toHaveAttribute("data-drop-indicator-lead");

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      it("keeps a toggle's drop line full width when the toggle holds a list item", () => {
        const toggle = createBlockStub({ id: "t", name: "toggle", contentIds: ["l"] });
        const item = createBlockStub({ id: "l", name: "list", parentId: "t" });
        const paragraph = createBlockStub({ id: "para" });
        const listItem = document.createElement("div");
        const text = document.createElement("div");

        item.holder.setAttribute("data-blok-id", "l");
        listItem.setAttribute("role", "listitem");
        text.setAttribute("data-blok-testid", "list-content-container");
        listItem.getBoundingClientRect = vi.fn(() => ({
          top: 110, bottom: 130, left: 40, right: 100, width: 60, height: 20, x: 40, y: 110, toJSON: () => ({}),
        }));
        listItem.appendChild(text);
        item.holder.querySelector("[data-blok-element-content]")!.appendChild(listItem);
        (item.holder.getBoundingClientRect as Mock).mockReturnValue({
          top: 120, bottom: 150, left: 0, right: 100, width: 100, height: 30, x: 0, y: 120, toJSON: () => ({}),
        });
        markToggle(toggle, true);
        nestHolders(toggle, [item]);

        const { dragManager } = setup([paragraph, toggle, item]);
        const dragHandle = document.createElement("div");

        dragManager.setupDragHandle(dragHandle, paragraph);
        dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 100 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(toggle.holder);
        (toggle.holder.getBoundingClientRect as Mock).mockReturnValue({
          top: 100, bottom: 150, left: 0, right: 100, width: 100, height: 50, x: 0, y: 100, toJSON: () => ({}),
        });
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 105 }));

        expect(toggle.holder.getAttribute("data-drop-indicator")).toBe("top");
        expect({
          left: toggle.holder.style.getPropertyValue("--drop-indicator-side-left"),
          lead: toggle.holder.hasAttribute("data-drop-indicator-lead"),
        }).toStrictEqual({ left: "0px", lead: false });

        document.dispatchEvent(createMouseEvent("mouseup"));
      });

      it("lands a block dropped below a collapsed toggle after its hidden children", () => {
        const moved = createBlockStub({ id: "moved", name: "toggle", contentIds: ["m1"] });
        const m1 = createBlockStub({ id: "m1", parentId: "moved" });
        const collapsed = createBlockStub({ id: "collapsed", name: "toggle", contentIds: ["c1"] });
        const c1 = createBlockStub({ id: "c1", parentId: "collapsed" });
        const z = createBlockStub({ id: "z" });

        markToggle(moved, true);
        markToggle(collapsed, false);

        const { dragManager, modules, wrapper } = setup([moved, m1, collapsed, c1, z]);

        performDragDrop(dragManager, wrapper, moved, collapsed, "bottom");

        expect(order(modules)).toEqual(["collapsed", "c1", "moved", "m1", "z"]);
        expect(moved.holder.classList.contains("hidden")).toBe(false);
      });

      it("lands a block dropped below a column layout after the layout's last descendant", () => {
        const top = createBlockStub({ id: "top" });
        const list = createBlockStub({ id: "cl", name: "column_list", contentIds: ["col1", "col2"] });
        const col1 = createBlockStub({ id: "col1", name: "column", parentId: "cl", contentIds: ["a1"] });
        const a1 = createBlockStub({ id: "a1", parentId: "col1" });
        const col2 = createBlockStub({ id: "col2", name: "column", parentId: "cl", contentIds: ["b1"] });
        const b1 = createBlockStub({ id: "b1", parentId: "col2" });

        const { dragManager, modules, wrapper } = setup([top, list, col1, a1, col2, b1]);

        performDragDrop(dragManager, wrapper, top, list, "bottom");

        expect(order(modules)).toEqual(["cl", "col1", "a1", "col2", "b1", "top"]);
      });

      it("still enters an open toggle as its first child when the block comes from outside", () => {
        const outer = createBlockStub({ id: "outer", name: "toggle", contentIds: ["x"] });
        const x = createBlockStub({ id: "x", parentId: "outer" });
        const paragraph = createBlockStub({ id: "para" });

        markToggle(outer, true);

        const { dragManager, modules, wrapper } = setup([outer, x, paragraph]);

        performDragDrop(dragManager, wrapper, paragraph, outer, "bottom");

        expect(order(modules)).toEqual(["outer", "para", "x"]);
        expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(
          expect.objectContaining({ id: "para" }),
          "outer",
        );
      });
    });

    /*
     * Notion r10c: in the gutter beside a short callout, the line under the
     * block after it. The drop must land where that line is drawn.
     */
    describe("a drop in the gutter's zone under the block after a short callout", () => {
      const rect = (el: HTMLElement, x: number, y: number, w: number, h: number): void => {
        vi.mocked(el.getBoundingClientRect).mockReturnValue(new DOMRect(x, y, w, h));
      };

      const dropBesideCallout = (withKid: boolean): { order: string[]; parents: Array<[string, string | null]> } => {
        const above = createBlockStub({ id: "above" });
        const callout = createBlockStub({ id: "co", name: "callout", contentIds: ["co-t", "c1", "c2"] });
        const kids = ["co-t", "c1", "c2"].map((id) => createBlockStub({ id, parentId: "co" }));
        const next = createBlockStub({ id: "next", name: withKid ? "list" : "paragraph", contentIds: withKid ? ["next-kid"] : [] });
        const nextKid = createBlockStub({ id: "next-kid", name: "list", parentId: "next" });
        const spacer = createBlockStub({ id: "spacer" });
        const source = createBlockStub({ id: "src" });
        const all = [above, callout, ...kids, next, ...(withKid ? [nextKid] : []), spacer, source];
        const blockManagerMock = createBlockManagerMock(all);
        const { dragManager, modules, wrapper } = createDragManager({ BlockManager: blockManagerMock });
        const calloutContent = callout.holder.querySelector("[data-blok-element-content]") as HTMLElement;

        // A 162px callout at 260 (block box 240..960), children 285..939, 40px rows.
        rect(above.holder, 240, 220, 720, 40);
        rect(callout.holder, 240, 260, 720, 162);
        rect(calloutContent, 246, 260, 708, 162);
        kids.forEach((kid, i) => {
          rect(kid.holder, 285, 281 + i * 40, 654, 40);
          rect(kid.holder.querySelector("[data-blok-element-content]") as HTMLElement, 285, 281 + i * 40, 654, 40);
          calloutContent.appendChild(kid.holder);
        });
        rect(next.holder, 240, 422, 720, 40);
        rect(nextKid.holder, 270, 462, 690, 40);
        rect(spacer.holder, 240, withKid ? 502 : 462, 720, 40);
        rect(source.holder, 240, withKid ? 542 : 502, 720, 40);
        document.body.appendChild(wrapper);
        [above, callout, next, ...(withKid ? [nextKid] : []), spacer, source].forEach((block) => wrapper.appendChild(block.holder));

        const handle = document.createElement("div");

        dragManager.setupDragHandle(handle, source);
        handle.dispatchEvent(createMouseEvent("mousedown", { clientX: 230, clientY: 520 }));
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 230, clientY: 510 }));
        vi.mocked(document.elementFromPoint).mockReturnValue(callout.holder);
        // x 225 (15px out of the box), y = top + 110: r10c's zone under "Below" for a 40px next block.
        document.dispatchEvent(createMouseEvent("mousemove", { clientX: 225, clientY: 370 }));
        document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));

        const parents = vi.mocked(modules.BlockManager.setBlockParent).mock.calls.map(([block, parent]) => [block.id, parent ?? null] as [string, string | null]);

        return { order: blockManagerMock.blocks.map((block) => block.id), parents };
      };

      it("a plain 40px next block: the source lands right after it, at the root", () => {
        const { order, parents } = dropBesideCallout(false);

        expect(order).toEqual(["above", "co", "co-t", "c1", "c2", "next", "src", "spacer"]);
        expect(parents.filter(([id]) => id === "src").every(([, parent]) => parent === null)).toBe(true);
      });

      it("a next block with a child is taller than 40px: no zone, the source lands above the callout", () => {
        const { order, parents } = dropBesideCallout(true);

        expect(order).toEqual(["above", "src", "co", "co-t", "c1", "c2", "next", "next-kid", "spacer"]);
        expect(parents.filter(([id]) => id === "src").every(([, parent]) => parent === null)).toBe(true);
      });
    });
  });

  describe("Duplicate parent-child relationship updates", () => {
    /**
     * Creates a block stub with a `save()` method for duplication tests.
     */
    const createDuplicableBlock = (
      options: Parameters<typeof createBlockStub>[0] & {
        saveData?: Record<string, unknown>;
      } = {},
    ): Block => {
      const block = createBlockStub(options);
      const saveData = options.saveData ?? { text: "duplicated content" };

      (block as unknown as { save: () => Promise<{ data: Record<string, unknown>; tunes: Record<string, unknown> }> }).save =
        vi.fn().mockResolvedValue({ data: saveData, tunes: {} });

      return block;
    };

    /**
     * Creates a BlockManager mock that supports both move and insert (for duplication).
     * `insert` returns a new block stub so that handleDuplicate gets valid duplicated blocks.
     */
    const createDuplicateBlockManagerMock = (
      allBlocks: Block[],
    ): BlokModules["BlockManager"] => {
      const blocks = [...allBlocks];
      let insertCounter = 0;

      return {
        blocks,
        getBlockIndex: vi.fn((block: Block) => blocks.indexOf(block)),
        getBlockByIndex: vi.fn((index: number) => blocks[index]),
        getBlockById: vi.fn((id: string) =>
          blocks.find((b) => b.id === id),
        ),
        move: vi.fn((toIndex: number, fromIndex: number) => {
          const [block] = blocks.splice(fromIndex, 1);

          blocks.splice(toIndex, 0, block);
        }),
        insert: vi.fn((config: { tool: string; data: Record<string, unknown> } & ({ index: number } | { placement: TreePlacement })) => {
          insertCounter++;
          const newBlock = createBlockStub({
            id: `duplicated-${insertCounter}`,
            name: config.tool,
            parentId: "placement" in config ? config.placement.parentId : null,
          });
          const index = "placement" in config
            ? flatIndexForPlacement({ blocks, getById: (id: string) => blocks.find((b) => b.id === id) }, config.placement)
            : config.index;

          blocks.splice(index, 0, newBlock);

          return newBlock;
        }),
        setBlockParent: vi.fn(),
        setBlockIndent: vi.fn(),
      } as unknown as BlokModules["BlockManager"];
    };

    /**
     * Helper to perform a full Alt+drag duplicate operation.
     * Sets up the drag from sourceBlock, positions cursor over targetBlock,
     * and releases the mouse with Alt key held to trigger handleDuplicate.
     */
    const performAltDragDuplicate = async (
      dragManager: DragManager,
      wrapper: HTMLDivElement,
      sourceBlock: Block,
      targetBlock: Block,
      edge: "top" | "bottom" | "below",
    ): Promise<void> => {
      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, sourceBlock);

      // Start drag from source
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      // Position cursor over target block
      vi.mocked(document.elementFromPoint).mockReturnValue(
        targetBlock.holder,
      );

      // Within 7px of an edge: the line wins over a closed toggle's onto zone.
      // "below" is past the target's whole box.
      const targetY = { top: 105, bottom: 146, below: 160 }[edge];

      (targetBlock.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 100,
        bottom: 150,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: targetY }),
      );

      // Drop with Alt key held → triggers handleDuplicate
      document.dispatchEvent(createMouseEvent("mouseup", { altKey: true }));

      // handleDuplicate is async, flush microtasks
      await vi.runAllTimersAsync();
    };

    it("should set parent to toggle id when alt+drag duplicating to bottom of a toggle block", async () => {
      const toggleBlock = createDuplicableBlock({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
      });

      // Add toggle-open attribute so resolveParentForDrop detects it as a toggle
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const paragraphBlock = createDuplicableBlock({
        id: "paragraph-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [paragraphBlock, toggleBlock];
      const blockManagerMock = createDuplicateBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      await performAltDragDuplicate(
        dragManager,
        wrapper,
        paragraphBlock,
        toggleBlock,
        "bottom",
      );

      // The copy is inserted straight under the toggle, as its first child.
      expect(modules.BlockManager.insert).toHaveBeenCalledWith(
        expect.objectContaining({ placement: { parentId: "toggle-1", afterId: null } }),
      );
      expect(modules.BlockManager.blocks.map((block) => [block.id, block.parentId])).toEqual([
        ["paragraph-1", null],
        ["toggle-1", null],
        ["duplicated-1", "toggle-1"],
      ]);
    });

    it("should set parent to target's parent when alt+drag duplicating to bottom of a child block", async () => {
      const toggleBlock = createDuplicableBlock({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
        contentIds: ["child-1"],
      });

      // Add toggle-open attribute
      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const childBlock = createDuplicableBlock({
        id: "child-1",
        name: "paragraph",
        parentId: "toggle-1",
      });
      const looseBlock = createDuplicableBlock({
        id: "loose-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [looseBlock, toggleBlock, childBlock];
      const blockManagerMock = createDuplicateBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      await performAltDragDuplicate(
        dragManager,
        wrapper,
        looseBlock,
        childBlock,
        "bottom",
      );

      // The copy is inserted under the toggle (the child's parent), after the child.
      expect(modules.BlockManager.insert).toHaveBeenCalledWith(
        expect.objectContaining({ placement: { parentId: "toggle-1", afterId: "child-1" } }),
      );
    });

    it("should not call setBlockParent when alt+drag duplicating to root level", async () => {
      const rootParagraph = createDuplicableBlock({
        id: "root-paragraph",
        name: "paragraph",
        parentId: null,
      });
      const anotherBlock = createDuplicableBlock({
        id: "another-1",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [rootParagraph, anotherBlock];
      const blockManagerMock = createDuplicateBlockManagerMock(allBlocks);

      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      await performAltDragDuplicate(
        dragManager,
        wrapper,
        rootParagraph,
        anotherBlock,
        "bottom",
      );

      // setBlockParent should NOT be called since both blocks are at root level
      // and the duplicated block also goes to root level (parentId already null)
      expect(modules.BlockManager.setBlockParent).not.toHaveBeenCalled();
    });

    it("keeps a duplicated toggle's child inside the duplicated toggle", async () => {
      const toggle = createDuplicableBlock({ id: "t", name: "toggle", contentIds: ["tc"] });
      const child = createDuplicableBlock({ id: "tc", parentId: "t" });
      const below = createDuplicableBlock({ id: "b" });
      const allBlocks = [toggle, child, below];
      const blockManagerMock = createDuplicateBlockManagerMock(allBlocks);

      vi.mocked(blockManagerMock.setBlockParent).mockImplementation((block: Block, parentId: string | null) => {
        Object.assign(block, { parentId });
      });

      const { dragManager, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
      });

      document.body.appendChild(wrapper);
      wrapper.appendChild(toggle.holder);
      toggle.holder.appendChild(child.holder);
      wrapper.appendChild(below.holder);

      await performAltDragDuplicate(dragManager, wrapper, toggle, below, "bottom");

      const copies = blockManagerMock.blocks.filter(block => block.id.startsWith("duplicated-"));

      expect(copies.map(block => [block.id, block.parentId])).toStrictEqual([
        ["duplicated-1", null],
        ["duplicated-2", "duplicated-1"],
      ]);
    });

    it("inserts an escaping duplicate after the toggle's last descendant", async () => {
      const a = createDuplicableBlock({ id: "a" });
      const outer = createDuplicableBlock({ id: "outer", name: "toggle", contentIds: ["inner", "x"] });
      const inner = createDuplicableBlock({ id: "inner", parentId: "outer" });
      const x = createDuplicableBlock({ id: "x", parentId: "outer" });
      const b = createDuplicableBlock({ id: "b" });
      const marker = document.createElement("div");

      marker.setAttribute("data-blok-toggle-open", "true");
      outer.holder.querySelector("[data-blok-element-content]")!.appendChild(marker);

      // The toggle shows its children inside its holder, as the real tool does.
      const children = document.createElement("div");

      children.append(inner.holder, x.holder);
      outer.holder.querySelector("[data-blok-element-content]")!.appendChild(children);

      const allBlocks = [a, outer, inner, x, b];
      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: createDuplicateBlockManagerMock(allBlocks),
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => {
        if (block.holder.parentElement === null) {
          wrapper.appendChild(block.holder);
        }
      });

      await performAltDragDuplicate(dragManager, wrapper, inner, outer, "below");

      expect(modules.BlockManager.blocks.map((block) => block.id)).toEqual(
        ["a", "outer", "inner", "x", "duplicated-1", "b"],
      );
    });
  });

  /**
   * History integration — the bug:
   *
   * A drag-reparent currently produces TWO independent undo entries on two
   * separate stacks:
   *   1) `BlockManager.move` → `YjsManager.moveBlockTo` → `UndoHistory.recordMove`
   *      → custom `moveUndoStack` entry
   *   2) `BlockManager.setBlockParent` → `YjsManager.transact('local')`
   *      → `Y.UndoManager` entry (captures `parentId` + parent `contentIds`)
   *
   * `UndoHistory.undo()` pops `moveUndoStack` FIRST and returns. It never
   * touches the Yjs UndoManager entry. So the first Cmd+Z restores the
   * block's flat-array position but leaves `parentId` pointing at the new
   * parent — an invariant-broken intermediate state. A second Cmd+Z finally
   * pops the parentId change. Net: a single user drag requires two undos.
   *
   * The fix (and the assertion this test locks in): wrap the entire drop
   * operation — the `move` AND every subsequent `setBlockParent` — in a
   * single `YjsManager.transactMoves` group, so the two writes land in the
   * same undo entry.
   */
  describe("handleDrop history integration", () => {
    const performDragDrop = (
      dragManager: DragManager,
      sourceBlock: Block,
      targetBlock: Block,
      edge: "top" | "bottom",
    ): void => {
      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, sourceBlock);

      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      vi.mocked(document.elementFromPoint).mockReturnValue(targetBlock.holder);

      // Within 7px of an edge: the line wins over a closed toggle's onto zone.
      const targetY = edge === "top" ? 105 : 146;

      (targetBlock.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 100,
        bottom: 150,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: targetY }),
      );

      document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));
    };

    it("wraps a drag-reparent (root → container) in a single transactMoves group so one Cmd+Z reverses it", () => {
      // Source paragraph at root level.
      const paragraph = createBlockStub({
        id: "paragraph-1",
        name: "paragraph",
        parentId: null,
      });

      // Target toggle that will receive the reparent.
      const toggleBlock = createBlockStub({
        id: "toggle-1",
        name: "toggle",
        parentId: null,
      });

      const toggleWrapper = document.createElement("div");

      toggleWrapper.setAttribute("data-blok-toggle-open", "true");
      toggleBlock.holder
        .querySelector("[data-blok-element-content]")!
        .appendChild(toggleWrapper);

      const allBlocks = [paragraph, toggleBlock];
      const blocks = [...allBlocks];

      // Track the order of BlockManager calls WRT the transactMoves window so we
      // can assert that move AND setBlockParent both happened INSIDE it.
      const callLog: string[] = [];

      const blockManagerMock = {
        blocks,
        getBlockIndex: vi.fn((b: Block) => blocks.indexOf(b)),
        getBlockByIndex: vi.fn((i: number) => blocks[i]),
        getBlockById: vi.fn((id: string) => blocks.find((b) => b.id === id)),
        move: vi.fn((toIndex: number, fromIndex: number) => {
          callLog.push("move");
          const [block] = blocks.splice(fromIndex, 1);

          blocks.splice(toIndex, 0, block);
        }),
        insert: vi.fn(),
        setBlockParent: vi.fn(() => {
          callLog.push("setBlockParent");
        }),
        setBlockIndent: vi.fn(),
      } as unknown as BlokModules["BlockManager"];

      let insideTransactMoves = false;
      const transactMovesCalls: string[][] = [];

      const yjsManagerMock = {
        transact: vi.fn((callback: () => void) => callback()),
        transactMoves: vi.fn((callback: () => void) => {
          insideTransactMoves = true;
          const before = callLog.length;

          callback();
          transactMovesCalls.push(callLog.slice(before));
          insideTransactMoves = false;
        }),
      };

      const { dragManager, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
        YjsManager: yjsManagerMock as unknown as BlokModules["YjsManager"],
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      performDragDrop(dragManager, paragraph, toggleBlock, "bottom");

      // 1. transactMoves must be called exactly once for the full drop.
      expect(yjsManagerMock.transactMoves).toHaveBeenCalledTimes(1);

      // 2. Both the array move AND the reparent must have happened INSIDE the
      //    single transactMoves group. If either leaks out, we get two
      //    separate undo stack entries → the two-Cmd-Z bug.
      expect(transactMovesCalls).toHaveLength(1);
      expect(transactMovesCalls[0]).toContain("move");
      expect(transactMovesCalls[0]).toContain("setBlockParent");

      // Sanity: the outer flag should have been reset.
      expect(insideTransactMoves).toBe(false);
    });

    it("wraps a root → root reorder (no parent change) in transactMoves", () => {
      // Even a plain root reorder emits a setBlockParent(null) write alongside
      // the array move. That write lands on Y.UndoManager as a separate stack
      // item, so without grouping one drag still needs two undos.
      const paragraphA = createBlockStub({
        id: "p-a",
        name: "paragraph",
        parentId: null,
      });
      const paragraphB = createBlockStub({
        id: "p-b",
        name: "paragraph",
        parentId: null,
      });
      const paragraphC = createBlockStub({
        id: "p-c",
        name: "paragraph",
        parentId: null,
      });

      const allBlocks = [paragraphA, paragraphB, paragraphC];
      const blocks = [...allBlocks];

      const blockManagerMock = {
        blocks,
        getBlockIndex: vi.fn((b: Block) => blocks.indexOf(b)),
        getBlockByIndex: vi.fn((i: number) => blocks[i]),
        getBlockById: vi.fn((id: string) => blocks.find((b) => b.id === id)),
        move: vi.fn((toIndex: number, fromIndex: number) => {
          const [block] = blocks.splice(fromIndex, 1);

          blocks.splice(toIndex, 0, block);
        }),
        insert: vi.fn(),
        setBlockParent: vi.fn(),
        setBlockIndent: vi.fn(),
      } as unknown as BlokModules["BlockManager"];

      const yjsManagerMock = {
        transact: vi.fn((callback: () => void) => callback()),
        transactMoves: vi.fn((callback: () => void) => callback()),
      };

      const { dragManager, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
        YjsManager: yjsManagerMock as unknown as BlokModules["YjsManager"],
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      // Drag paragraphB below paragraphC.
      performDragDrop(dragManager, paragraphB, paragraphC, "bottom");

      // Observable behavior: the flat-array order must land as [A, C, B].
      expect(blocks.map((b) => b.id)).toEqual(["p-a", "p-c", "p-b"]);

      // And the entire operation must have been wrapped in a single
      // transactMoves group — otherwise undo would split across stacks.
      expect(yjsManagerMock.transactMoves).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * History integration — the alt-drag bug:
   *
   * An alt-drag duplicate currently fragments into N separate Yjs UndoManager
   * entries: one per `BlockManager.insert` inside `DragOperations.duplicateBlocks`,
   * plus one per follow-up `setBlockParent` in `handleDuplicate`. Undoing the
   * operation requires N+M Cmd+Z presses instead of one.
   *
   * The fix (and the assertion this test locks in): wrap the entire duplicate
   * body — inserts + reparents — in a single `BlockManager.transactForTool`
   * group, so every write collapses into one undo stack item.
   *
   * `transactForTool` is the correct primitive here (not `transactMoves`):
   * duplicate is pure creation, not a move, so the move-specific machinery
   * inside `transactMoves` would be the wrong tool. `transactForTool` simply
   * brackets the group with `stopCapturing` boundaries and suppresses
   * per-insert `stopCapturing` calls — exactly what creation bursts need.
   */
  describe("handleDuplicate history integration", () => {
    /**
     * Creates a block stub with a `save()` method for duplication tests.
     */
    const createDuplicableBlock = (
      options: Parameters<typeof createBlockStub>[0] & {
        saveData?: Record<string, unknown>;
      } = {},
    ): Block => {
      const block = createBlockStub(options);
      const saveData = options.saveData ?? { text: "duplicated content" };

      (block as unknown as { save: () => Promise<{ data: Record<string, unknown>; tunes: Record<string, unknown> }> }).save =
        vi.fn().mockResolvedValue({ data: saveData, tunes: {} });

      return block;
    };

    it("wraps an alt-drag duplicate (2 blocks → root) in a single undo group so one Cmd+Z reverses it", async () => {
      // Two source paragraphs at root and a target paragraph to drop past.
      const paragraphA = createDuplicableBlock({
        id: "p-a",
        name: "paragraph",
        parentId: null,
      });
      const paragraphB = createDuplicableBlock({
        id: "p-b",
        name: "paragraph",
        parentId: null,
      });
      const paragraphC = createDuplicableBlock({
        id: "p-c",
        name: "paragraph",
        parentId: null,
      });

      // Pre-select A and B so the drag carries both as the source set.
      paragraphA.selected = true;
      paragraphB.selected = true;

      const allBlocks = [paragraphA, paragraphB, paragraphC];
      const blocks = [...allBlocks];

      // Track order of BlockManager writes WRT the transactForTool window so
      // we can assert every insert AND every setBlockParent happened INSIDE it.
      const callLog: string[] = [];
      let insertCounter = 0;

      const blockManagerMock = {
        blocks,
        getBlockIndex: vi.fn((b: Block) => blocks.indexOf(b)),
        getBlockByIndex: vi.fn((i: number) => blocks[i]),
        getBlockById: vi.fn((id: string) => blocks.find((b) => b.id === id)),
        move: vi.fn(),
        insert: vi.fn((config: { tool: string; data: Record<string, unknown>; index: number }) => {
          callLog.push("insert");
          insertCounter++;
          const newBlock = createBlockStub({
            id: `duplicated-${insertCounter}`,
            name: config.tool,
            parentId: null,
          });

          blocks.splice(config.index, 0, newBlock);

          return newBlock;
        }),
        setBlockParent: vi.fn(() => {
          callLog.push("setBlockParent");
        }),
        setBlockIndent: vi.fn(),
        transactForTool: vi.fn(),
      } as unknown as BlokModules["BlockManager"] & {
        transactForTool: Mock;
      };

      // transactForTool should run the fn synchronously and record the call
      // window so we can diff which writes landed inside vs outside.
      const transactForToolCalls: string[][] = [];

      (blockManagerMock.transactForTool as Mock).mockImplementation(
        (fn: () => void) => {
          const before = callLog.length;

          fn();
          transactForToolCalls.push(callLog.slice(before));
        },
      );

      // BlockSelection mock needs selectedBlocks populated so the drag carries
      // both source blocks through the state machine.
      const blockSelectionMock = {
        selectedBlocks: [paragraphA, paragraphB],
        clearSelection: vi.fn(),
        selectBlock: vi.fn(),
        ...selectMany,
      };

      const { dragManager, wrapper } = createDragManager({
        BlockManager: blockManagerMock,
        BlockSelection:
          blockSelectionMock as unknown as BlokModules["BlockSelection"],
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      // Drive an alt-drag from paragraphA onto paragraphC (bottom edge).
      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, paragraphA);
      dragHandle.dispatchEvent(
        createMouseEvent("mousedown", { clientX: 100, clientY: 100 }),
      );
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 110, clientY: 100 }),
      );

      vi.mocked(document.elementFromPoint).mockReturnValue(
        paragraphC.holder,
      );
      (paragraphC.holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 100,
        bottom: 150,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.dispatchEvent(
        createMouseEvent("mousemove", { clientX: 50, clientY: 140 }),
      );

      // Drop with alt key held → handleDuplicate.
      document.dispatchEvent(createMouseEvent("mouseup", { altKey: true }));

      // handleDuplicate is async; flush microtasks.
      await vi.runAllTimersAsync();

      // 1. transactForTool must be called exactly once for the whole alt-drag.
      expect(blockManagerMock.transactForTool).toHaveBeenCalledTimes(1);

      // 2. The inserts MUST have happened inside that single group.
      expect(transactForToolCalls).toHaveLength(1);
      const insideCount = transactForToolCalls[0].filter((c) => c === "insert").length;

      expect(insideCount).toBeGreaterThanOrEqual(1);

      // 3. Nothing writing to BlockManager should leak outside the group.
      const outsideWrites = callLog.filter(
        (_, idx) => idx < (callLog.length - transactForToolCalls[0].length),
      );

      expect(outsideWrites).toEqual([]);
    });
  });

  describe("column side-drop reparents only top-level dragged blocks", () => {
    /**
     * Regression: side-dropping a container (callout) beside a block must wrap
     * BOTH into columns while the callout carries its subtree along. The drag
     * system includes the container's descendants in sourceBlocks so they move
     * together — but handleColumnDrop must NOT reparent a descendant directly
     * into the new column (that strands the child under the column instead of
     * the callout). Only the top-level dragged block goes into the column; its
     * children ride along by tracking their unchanged parent.
     */
    it("does not reparent a dragged callout's child into the new column (child rides along)", () => {
      const para = createBlockStub({ id: "p1", name: "paragraph", parentId: null });
      const callout = createBlockStub({
        id: "callout1",
        name: "callout",
        parentId: null,
        contentIds: ["callout1-child"],
      });
      const child = createBlockStub({
        id: "callout1-child",
        name: "paragraph",
        parentId: "callout1",
      });

      const allBlocks = [para, callout, child];

      const setBlockParent = vi.fn();
      const insert = vi.fn((type: string) => ({
        id: `${type}-new-${insert.mock.calls.length}`,
        holder: document.createElement("div"),
      }));
      const getById = vi.fn((id: string) => {
        const b = allBlocks.find((blk) => blk.id === id);

        return b ? { id: b.id, parentId: b.parentId } : null;
      });
      const getBlockIndex = vi.fn((id: string) => {
        const idx = allBlocks.findIndex((blk) => blk.id === id);

        return idx === -1 ? undefined : idx;
      });

      const apiBlocks = {
        insertAt: insert,
        setBlockParent,
        getById,
        getBlockIndex,
        getChildren: vi.fn(() => []),
        transact: vi.fn((fn: () => void) => fn()),
      };

      const { dragManager } = createDragManager({
        API: { methods: { blocks: apiBlocks } } as unknown as BlokModules["API"],
      });

      // The drag system supplies sourceBlocks = [callout, child] (descendant
      // included). Invoke the private side-drop handler directly.
      (
        dragManager as unknown as {
          handleColumnDrop: (
            sourceBlock: Block,
            sourceBlocks: Block[],
            targetBlock: Block,
            edge: "left" | "right",
            targetParentId: string | null,
          ) => void;
        }
      ).handleColumnDrop(callout, [callout, child], para, "right", null);

      // The callout (top-level) is reparented into one of the two new columns.
      const calloutReparent = setBlockParent.mock.calls.find((c) => c[0] === "callout1");

      expect(calloutReparent).toBeDefined();

      // The child is NEVER reparented — it stays under the callout, riding along.
      const childReparent = setBlockParent.mock.calls.find((c) => c[0] === "callout1-child");

      expect(childReparent).toBeUndefined();
    });

    it("does not reparent a DOM-contained child whose legacy parentId is null", () => {
      const para = createBlockStub({ id: "p1", name: "paragraph", parentId: null });
      const callout = createBlockStub({
        id: "callout1",
        name: "callout",
        parentId: null,
      });
      const child = createBlockStub({
        id: "callout1-child",
        name: "paragraph",
        parentId: null,
      });

      callout.holder.appendChild(child.holder);

      const allBlocks = [para, callout, child];
      const setBlockParent = vi.fn();
      const insert = vi.fn((type: string) => ({
        id: `${type}-new-${insert.mock.calls.length}`,
        holder: document.createElement("div"),
      }));
      const apiBlocks = {
        insertAt: insert,
        setBlockParent,
        getById: vi.fn((id: string) => {
          const block = allBlocks.find(candidate => candidate.id === id);

          return block ? { id: block.id, parentId: block.parentId } : null;
        }),
        getBlockIndex: vi.fn((id: string) => {
          const index = allBlocks.findIndex(block => block.id === id);

          return index === -1 ? undefined : index;
        }),
        getChildren: vi.fn(() => []),
        transact: vi.fn((fn: () => void) => fn()),
      };
      const { dragManager } = createDragManager({
        API: { methods: { blocks: apiBlocks } } as unknown as BlokModules["API"],
      });

      (
        dragManager as unknown as {
          handleColumnDrop: (
            sourceBlock: Block,
            sourceBlocks: Block[],
            targetBlock: Block,
            edge: "left" | "right",
            targetParentId: string | null,
          ) => void;
        }
      ).handleColumnDrop(callout, [callout, child], para, "right", null);

      expect(
        setBlockParent.mock.calls.find(call => call[0] === "callout1")
      ).toBeDefined();
      expect(
        setBlockParent.mock.calls.find(call => call[0] === "callout1-child")
      ).toBeUndefined();
    });

    it("does not reparent a dragged grandchild through an unselected logical parent", () => {
      const para = createBlockStub({ id: "p1", name: "paragraph", parentId: null });
      const ancestor = createBlockStub({
        id: "ancestor",
        name: "callout",
        parentId: null,
        contentIds: ["middle"],
      });
      const middle = createBlockStub({
        id: "middle",
        name: "callout",
        parentId: "ancestor",
        contentIds: ["grandchild"],
      });
      const grandchild = createBlockStub({
        id: "grandchild",
        name: "paragraph",
        parentId: "middle",
      });
      const allBlocks = [para, ancestor, middle, grandchild];
      const setBlockParent = vi.fn();
      const insert = vi.fn((type: string) => ({
        id: `${type}-new-${insert.mock.calls.length}`,
        holder: document.createElement("div"),
      }));
      const apiBlocks = {
        insertAt: insert,
        setBlockParent,
        getById: vi.fn((id: string) => {
          const block = allBlocks.find(candidate => candidate.id === id);

          return block ? { id: block.id, parentId: block.parentId } : null;
        }),
        getBlockIndex: vi.fn((id: string) => {
          const index = allBlocks.findIndex(block => block.id === id);

          return index === -1 ? undefined : index;
        }),
        getChildren: vi.fn(() => []),
        transact: vi.fn((fn: () => void) => fn()),
      };
      const blockManager = {
        blocks: allBlocks,
        getBlockIndex: vi.fn((block: Block) => allBlocks.indexOf(block)),
        getBlockByIndex: vi.fn((index: number) => allBlocks[index]),
        getBlockById: vi.fn((id: string) =>
          allBlocks.find(block => block.id === id)
        ),
        move: vi.fn(),
        insert: vi.fn(),
        setBlockParent: vi.fn(),
        setBlockIndent: vi.fn(),
      };
      const { dragManager } = createDragManager({
        API: { methods: { blocks: apiBlocks } } as unknown as BlokModules["API"],
        BlockManager: blockManager as unknown as BlokModules["BlockManager"],
      });

      (
        dragManager as unknown as {
          handleColumnDrop: (
            sourceBlock: Block,
            sourceBlocks: Block[],
            targetBlock: Block,
            edge: "left" | "right",
            targetParentId: string | null,
          ) => void;
        }
      ).handleColumnDrop(
        ancestor,
        [ancestor, grandchild],
        para,
        "right",
        null,
      );

      expect(
        setBlockParent.mock.calls.find(call => call[0] === "ancestor")
      ).toBeDefined();
      expect(
        setBlockParent.mock.calls.find(call => call[0] === "grandchild")
      ).toBeUndefined();
    });
  });

  describe("column side-drop ghost", () => {
    beforeEach(() => {
      // The file-level beforeEach restores spies but never clears module-mock call history.
      vi.mocked(finishColumnDropAnimations).mockClear();
    });

    type ColumnDropInvoker = {
      preview: {
        createSingle: (content: HTMLElement, stretched: boolean) => HTMLElement;
      };
      handleColumnDrop: (
        sourceBlock: Block,
        sourceBlocks: Block[],
        targetBlock: Block,
        edge: "left" | "right",
        targetParentId: string | null,
      ) => void;
      startActualDrag: (blockCount: number) => void;
    };

    const setupColumnDrop = (): {
      dragManager: ColumnDropInvoker;
      para: Block;
      src: Block;
      previewElement: HTMLElement;
    } => {
      const para = createBlockStub({ id: "p1", parentId: null });
      const src = createBlockStub({ id: "s1", parentId: null });
      const allBlocks = [para, src];

      const insert = vi.fn((type: string) => ({
        id: `${type}-new-${insert.mock.calls.length}`,
        holder: document.createElement("div"),
      }));
      const apiBlocks = {
        insertAt: insert,
        setBlockParent: vi.fn(),
        setBlockIndent: vi.fn(),
        getById: vi.fn((id: string) => {
          const b = allBlocks.find((blk) => blk.id === id);

          return b ? { id: b.id, parentId: b.parentId } : null;
        }),
        getBlockIndex: vi.fn((id: string) => {
          const idx = allBlocks.findIndex((blk) => blk.id === id);

          return idx === -1 ? undefined : idx;
        }),
        getChildren: vi.fn(() => []),
        transact: vi.fn((fn: () => void) => fn()),
      };

      const blockManager = {
        blocks: allBlocks,
        getBlockIndex: vi.fn((block: Block) => allBlocks.indexOf(block)),
        getBlockByIndex: vi.fn((index: number) => allBlocks[index]),
        getBlockById: vi.fn((id: string) => allBlocks.find((b) => b.id === id)),
        move: vi.fn(),
        insert: vi.fn(),
        setBlockParent: vi.fn(),
        setBlockIndent: vi.fn(),
      };

      const { dragManager } = createDragManager({
        API: { methods: { blocks: apiBlocks } } as unknown as BlokModules["API"],
        BlockManager: blockManager as unknown as BlokModules["BlockManager"],
      });

      const invoker = dragManager as unknown as ColumnDropInvoker;
      const previewElement = invoker.preview.createSingle(
        document.createElement("div"),
        false,
      );

      document.body.appendChild(previewElement);

      return { dragManager: invoker, para, src, previewElement };
    };

    it("removes the ghost the moment the drop lands, as Notion does", () => {
      const { dragManager, para, src, previewElement } = setupColumnDrop();

      dragManager.handleColumnDrop(src, [src], para, "right", null);
      (dragManager as unknown as { cleanup: () => void }).cleanup();

      expect(previewElement.isConnected).toBe(false);
    });

    it("flushes in-flight drop animations on destroy so no ghost outlives the editor", () => {
      const { dragManager } = setupColumnDrop();

      (dragManager as unknown as { destroy: () => void }).destroy();

      expect(finishColumnDropAnimations).toHaveBeenCalled();
    });

    it("flushes in-flight drop animations when a new drag actually starts", () => {
      const { dragManager } = setupColumnDrop();

      // The state machine rejects starting from idle (no mousedown tracking
      // here); the flush MUST run before that transition, so it has already
      // happened by the time the throw surfaces.
      expect(() => dragManager.startActualDrag(1)).toThrow();

      expect(finishColumnDropAnimations).toHaveBeenCalled();
    });
  });

  describe("column side-drop needs a sideways move", () => {
    const rect = (left: number, top: number, width: number, height: number): DOMRect => ({
      top,
      bottom: top + height,
      left,
      right: left + width,
      width,
      height,
      x: left,
      y: top,
      toJSON: () => ({}),
    });

    /**
     * Drags `source` from (startX, 20) to (endX, target's vertical middle).
     * The target's content box starts at x=40, so x=20 is the drag-handle
     * gutter, inside the left side zone.
     */
    const dragTo = (startX: number, endX: number): { target: Block; modules: BlokModules } => {
      const source = createBlockStub({ id: "source" });
      const target = createBlockStub({ id: "target" });
      const allBlocks = [source, target];
      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: {
          blocks: allBlocks,
          getBlockIndex: vi.fn((block: Block) => allBlocks.indexOf(block)),
          getBlockByIndex: vi.fn((index: number) => allBlocks[index]),
          getBlockById: vi.fn((id: string) => allBlocks.find((b) => b.id === id)),
          move: vi.fn(),
          insert: vi.fn(),
          setBlockParent: vi.fn(),
          setBlockIndent: vi.fn(),
        } as unknown as BlokModules["BlockManager"],
      });

      document.body.appendChild(wrapper);
      allBlocks.forEach((block) => wrapper.appendChild(block.holder));

      (target.holder.getBoundingClientRect as Mock).mockReturnValue(rect(0, 100, 600, 50));
      (target.holder.querySelector("[data-blok-element-content]")!.getBoundingClientRect as Mock)
        .mockReturnValue(rect(40, 100, 400, 50));

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, source);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: startX, clientY: 20 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: startX, clientY: 40 }));

      vi.mocked(document.elementFromPoint).mockReturnValue(target.holder);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: endX, clientY: 140 }));

      return { target, modules };
    };

    it("a straight vertical drag from the handle reorders instead of making a column", () => {
      const { target } = dragTo(20, 20);

      expect(target.holder.getAttribute("data-drop-indicator")).not.toBe("left");
      expect(target.holder.getAttribute("data-drop-indicator")).toBe("bottom");
    });

    it("a small sideways wobble still reorders", () => {
      const { target } = dragTo(20, 28);

      expect(target.holder.getAttribute("data-drop-indicator")).toBe("bottom");
    });

    it("a deliberate sideways move into the side zone still makes a column", () => {
      // More than 30px left of the block box (content box 40 minus 6).
      const { target } = dragTo(20, 0);

      expect(target.holder.getAttribute("data-drop-indicator")).toBe("left");
    });
  });

  describe("drag surface (a page block's title)", () => {
    it("starts a block drag from the surface and swallows the click after the drop", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const surface = document.createElement("a");

      surface.setAttribute("data-blok-drag-surface", "");
      blocks[0].holder.appendChild(surface);
      dragManager.setupDragHandle(surface, blocks[0]);

      const down = createMouseEvent("mousedown", { clientX: 100, clientY: 100 });

      surface.dispatchEvent(down);
      // No text selection starts on the link while it is pressed.
      expect(down.defaultPrevented).toBe(true);

      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 100, clientY: 110 }));
      expect(dragManager.isDragging).toBe(true);
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 100, clientY: 110 }));

      const click = new MouseEvent("click", { bubbles: true, cancelable: true });

      surface.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(true);
    });

    // The dialog a denied page opens gives the focus back to the text the caret was in.
    it("keeps the caret in the text on a press on a title link", () => {
      const { dragManager, blocks, wrapper } = createDragManager();
      const editable = document.createElement("div");
      const surface = document.createElement("a");

      document.body.append(wrapper, editable);
      blocks.forEach((block) => wrapper.appendChild(block.holder));
      surface.setAttribute("data-blok-drag-surface", "");
      surface.href = "#";
      blocks[0].holder.appendChild(surface);
      dragManager.setupDragHandle(surface, blocks[0]);
      editable.tabIndex = 0;
      editable.focus();

      surface.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 100, clientY: 100 }));

      expect(editable).toHaveFocus();
    });

    it("leaves a plain click on the surface alone", () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const surface = document.createElement("a");

      surface.setAttribute("data-blok-drag-surface", "");
      blocks[0].holder.appendChild(surface);
      dragManager.setupDragHandle(surface, blocks[0]);

      surface.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 100, clientY: 100 }));

      const click = new MouseEvent("click", { bubbles: true, cancelable: true });

      surface.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(false);
    });
  });

  describe("named drop-into zone (a closed tab's pill)", () => {
    type Fixture = {
      blocks: Block[];
      paragraph: Block;
      tabs: Block;
      closedTab: Block;
      pill: HTMLElement;
    };

    // Flat order: paragraph, tabs, tab-1, tab-2, c1, c2, g (c2's child), after.
    const createFixture = (): Fixture => {
      const paragraph = createBlockStub({ id: "paragraph-1" });
      const tabs = createBlockStub({ id: "tabs", name: "tabs", contentIds: ["tab-1", "tab-2"] });
      const openTab = createBlockStub({ id: "tab-1", name: "tab", parentId: "tabs" });
      const closedTab = createBlockStub({ id: "tab-2", name: "tab", parentId: "tabs", contentIds: ["c1", "c2"] });
      const c1 = createBlockStub({ id: "c1", parentId: "tab-2" });
      const c2 = createBlockStub({ id: "c2", name: "toggle", parentId: "tab-2", contentIds: ["g"] });
      const g = createBlockStub({ id: "g", parentId: "c2" });
      const after = createBlockStub({ id: "after" });
      const pill = document.createElement("button");

      pill.setAttribute("role", "tab");
      pill.setAttribute("data-blok-drop-into", "tab-2");
      tabs.holder.querySelector("[data-blok-element-content]")!.appendChild(pill);
      closedTab.holder.classList.add("hidden");
      (paragraph as unknown as { save: () => Promise<unknown> }).save = vi
        .fn()
        .mockResolvedValue({ data: { text: "copy" }, tunes: {} });

      return {
        blocks: [paragraph, tabs, openTab, closedTab, c1, c2, g, after],
        paragraph,
        tabs,
        closedTab,
        pill,
      };
    };

    const createManager = (all: Block[]): BlokModules["BlockManager"] => {
      const blocks = [...all];
      let inserted = 0;

      return {
        blocks,
        getBlockIndex: vi.fn((block: Block) => blocks.indexOf(block)),
        getBlockByIndex: vi.fn((index: number) => blocks[index]),
        getBlockById: vi.fn((id: string) => blocks.find((b) => b.id === id)),
        move: vi.fn((toIndex: number, fromIndex: number) => {
          const [block] = blocks.splice(fromIndex, 1);

          blocks.splice(toIndex, 0, block);
        }),
        insert: vi.fn((config: { tool: string } & ({ index: number } | { placement: TreePlacement })) => {
          inserted++;
          const copy = createBlockStub({
            id: `copy-${inserted}`,
            name: config.tool,
            parentId: "placement" in config ? config.placement.parentId : null,
          });
          const index = "placement" in config
            ? flatIndexForPlacement({ blocks, getById: (id: string) => blocks.find((b) => b.id === id) }, config.placement)
            : config.index;

          blocks.splice(index, 0, copy);

          return copy;
        }),
        setBlockParent: vi.fn(),
        setBlockIndent: vi.fn(),
      } as unknown as BlokModules["BlockManager"];
    };

    const hoverPill = (dragManager: DragManager, source: Block, pill: HTMLElement): void => {
      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, source);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 100 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(pill);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 20 }));
    };

    const setUp = (): Fixture & { dragManager: DragManager; modules: BlokModules; wrapper: HTMLDivElement } => {
      const fixture = createFixture();
      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: createManager(fixture.blocks),
      });

      document.body.appendChild(wrapper);
      fixture.blocks.forEach((block) => wrapper.appendChild(block.holder));

      return { ...fixture, dragManager, modules, wrapper };
    };

    it("moves the dropped block to the end of the named tab's children", () => {
      const { dragManager, modules, paragraph, pill } = setUp();

      hoverPill(dragManager, paragraph, pill);
      document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));

      expect(modules.BlockManager.blocks.map((b) => b.id)).toStrictEqual(
        ["tabs", "tab-1", "tab-2", "c1", "c2", "g", "paragraph-1", "after"],
      );
      expect(modules.BlockManager.setBlockParent).toHaveBeenCalledWith(paragraph, "tab-2");
    });

    it("duplicates to the end of the named tab's children on an Alt drop", async () => {
      const { dragManager, modules, paragraph, pill } = setUp();

      hoverPill(dragManager, paragraph, pill);
      document.dispatchEvent(createMouseEvent("mouseup", { altKey: true }));
      await vi.runAllTimersAsync();

      const ids = modules.BlockManager.blocks.map((b) => b.id);

      expect(ids.indexOf("copy-1")).toBe(ids.indexOf("g") + 1);
      expect(modules.BlockManager.blocks.find((b) => b.id === "copy-1")?.parentId).toBe("tab-2");
    });

    it("marks the pill while it is the drop target and clears it on drop", () => {
      const { dragManager, paragraph, pill, closedTab } = setUp();

      hoverPill(dragManager, paragraph, pill);

      expect(pill).toHaveAttribute(DATA_ATTR.dropIntoActive);
      expect(closedTab.holder).not.toHaveAttribute("data-drop-indicator");

      document.dispatchEvent(createMouseEvent("mouseup", { altKey: false }));

      expect(pill).not.toHaveAttribute(DATA_ATTR.dropIntoActive);
    });

    it("clears the pill mark when the pointer moves off it", () => {
      const { dragManager, paragraph, pill, blocks } = setUp();
      const after = blocks[blocks.length - 1];

      hoverPill(dragManager, paragraph, pill);
      vi.mocked(document.elementFromPoint).mockReturnValue(after.holder);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 40 }));

      expect(pill).not.toHaveAttribute(DATA_ATTR.dropIntoActive);
    });
  });

  describe("a drop that moves nothing", () => {
    it("leaves the dragged block selected", () => {
      const { dragManager, blocks, modules, wrapper } = createDragManager();
      const source = blocks[1];

      document.body.appendChild(wrapper);
      blocks.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, source);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(null);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 100 }));
      expect(dragManager.isDragging).toBe(true);

      document.dispatchEvent(createMouseEvent("mouseup"));

      expect(modules.BlockSelection.selectBlock).toHaveBeenCalledWith(source);
    });

    it("leaves a dragged parent selected with its children, which its plate covers (USER)", () => {
      const parent = createBlockStub({ id: "parent", name: "toggle", contentIds: ["kid"] });
      const kid = createBlockStub({ id: "kid", parentId: "parent" });
      const tail = createBlockStub({ id: "tail" });
      const all = [parent, kid, tail];
      const { dragManager, modules, wrapper } = createDragManager({
        BlockManager: {
          blocks: all,
          getBlockIndex: vi.fn((block: Block) => all.indexOf(block)),
          getBlockByIndex: vi.fn((index: number) => all[index]),
          getBlockById: vi.fn((id: string) => all.find((b) => b.id === id)),
          move: vi.fn(),
          insert: vi.fn(),
          setBlockParent: vi.fn(),
          setBlockIndent: vi.fn(),
          transactForTool: vi.fn((callback: () => void) => callback()),
        } as unknown as BlokModules["BlockManager"],
      });

      document.body.appendChild(wrapper);
      all.forEach((block) => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement("div");

      dragManager.setupDragHandle(dragHandle, parent);
      dragHandle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(null);
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 100 }));
      document.dispatchEvent(createMouseEvent("mouseup"));

      expect(modules.BlockSelection.selectBlock).toHaveBeenCalledWith(parent);
      expect(modules.BlockSelection.selectBlock).toHaveBeenCalledWith(kid);
    });
  });

  // Notion U117: the dragged block stays block-selected after a column drop, and undo selects it again.
  describe("column side-drop leaves the dragged blocks selected", () => {
    it("marks the dragged blocks before the writes and selects them after the drop", () => {
      const order: string[] = [];
      const apiBlocks = {
        insertAt: vi.fn((type: string) => {
          order.push(`insert:${type}`);

          return { id: `${type}-new`, holder: document.createElement("div") };
        }),
        setBlockParent: vi.fn(() => order.push("parent")),
        getById: vi.fn((id: string) => ({ id, parentId: null })),
        getBlockIndex: vi.fn(() => 0),
        getChildren: vi.fn(() => []),
        transact: vi.fn((fn: () => void) => fn()),
      };
      const markBlocksBefore = vi.fn((ids: readonly string[]) => order.push(`mark:${ids.join(",")}`));
      const { dragManager, modules, blocks } = createDragManager({
        API: { methods: { blocks: apiBlocks } } as unknown as BlokModules["API"],
        YjsManager: {
          transact: vi.fn((callback: () => void) => callback()),
          transactMoves: vi.fn((callback: () => void) => callback()),
          markBlocksBefore,
        } as unknown as BlokModules["YjsManager"],
      });
      const [target, source] = blocks;

      (dragManager as unknown as {
        handleColumnDrop: (sourceBlock: Block, sourceBlocks: Block[], targetBlock: Block, edge: "left" | "right", targetParentId: string | null) => void;
      }).handleColumnDrop(source, [source], target, "right", null);

      expect(order[0]).toBe(`mark:${source.id}`);
      expect(modules.BlockSelection.selectBlock).toHaveBeenCalledWith(source);
      expect(modules.BlockSelection.selectBlock).not.toHaveBeenCalledWith(target);
    });

    it("lets the dropped selection go once focus lands anywhere", () => {
      const apiBlocks = {
        insertAt: vi.fn((type: string) => ({ id: `${type}-new`, holder: document.createElement("div") })),
        setBlockParent: vi.fn(),
        getById: vi.fn((id: string) => ({ id, parentId: null })),
        getBlockIndex: vi.fn(() => 0),
        getChildren: vi.fn(() => []),
        transact: vi.fn((fn: () => void) => fn()),
      };
      const clearSelection = vi.fn();
      const { dragManager, blocks } = createDragManager({
        API: { methods: { blocks: apiBlocks } } as unknown as BlokModules["API"],
        BlockSelection: {
          selectedBlocks: [],
          clearSelection,
          selectBlock: vi.fn((block: Block) => Object.assign(block, { selected: true })),
          ...selectMany,
        } as unknown as BlokModules["BlockSelection"],
      });
      const [target, source] = blocks;
      const field = document.createElement("input");

      document.body.appendChild(field);
      (dragManager as unknown as {
        handleColumnDrop: (sourceBlock: Block, sourceBlocks: Block[], targetBlock: Block, edge: "left" | "right", targetParentId: string | null) => void;
      }).handleColumnDrop(source, [source], target, "right", null);
      clearSelection.mockClear();

      field.focus();

      // A full clear also drops the Cmd+A escalation selectBlock primed.
      expect(clearSelection).toHaveBeenCalledTimes(1);
      field.remove();
    });

    it("stops watching focus once the controller is destroyed", () => {
      const apiBlocks = {
        insertAt: vi.fn((type: string) => ({ id: `${type}-new`, holder: document.createElement("div") })),
        setBlockParent: vi.fn(),
        getById: vi.fn((id: string) => ({ id, parentId: null })),
        getBlockIndex: vi.fn(() => 0),
        getChildren: vi.fn(() => []),
        transact: vi.fn((fn: () => void) => fn()),
      };
      const clearSelection = vi.fn();
      const { dragManager, blocks } = createDragManager({
        API: { methods: { blocks: apiBlocks } } as unknown as BlokModules["API"],
        BlockSelection: {
          selectedBlocks: [],
          clearSelection,
          selectBlock: vi.fn((block: Block) => Object.assign(block, { selected: true })),
          ...selectMany,
        } as unknown as BlokModules["BlockSelection"],
      });
      const [target, source] = blocks;
      const field = document.createElement("input");

      document.body.appendChild(field);
      (dragManager as unknown as {
        handleColumnDrop: (sourceBlock: Block, sourceBlocks: Block[], targetBlock: Block, edge: "left" | "right", targetParentId: string | null) => void;
      }).handleColumnDrop(source, [source], target, "right", null);
      dragManager.destroy();
      clearSelection.mockClear();

      field.focus();

      expect(clearSelection).not.toHaveBeenCalled();
      field.remove();
    });
  });

  // USER 2026-12-21: a block dropped on a crumb moves into that page, as Notion (r9-notion item 8).
  describe("drop on a breadcrumb crumb", () => {
    const crumbSetup = (
      settings: Record<string, unknown>,
      saved: Array<Record<string, unknown>> = [{ id: "block-1", type: "paragraph", data: { text: "Alpha" } }],
      target: "crumb" | "page" | "page-link" = "crumb",
      toolElement?: HTMLElement,
    ) => {
      const token = { kind: "edit" };
      const removed: { any: boolean } = { any: false };
      const removeBlock = vi.fn((_block: Block, _addLastBlock?: boolean) => {
        removed.any = true;

        return Promise.resolve();
      });
      const savePart = vi.fn(() => Promise.resolve(saved));
      const setup = createDragManager();
      const crumbBlock = setup.blocks[3];
      const stubRoot = crumbBlock.holder.querySelector("[data-blok-element-content] > div") as HTMLElement;
      // A real tool's root, rendered by the test, stands in for the stub.
      const toolRoot = toolElement ?? stubRoot;

      if (toolElement !== undefined) {
        stubRoot.replaceWith(toolElement);
      }
      const crumb = document.createElement("a");

      if (target === "crumb") {
        crumb.setAttribute("data-blok-crumb", "");
        crumb.setAttribute(DATA_ATTR.dropPage, "top");
        toolRoot.appendChild(crumb);
        (crumbBlock as unknown as { name: string }).name = "breadcrumb";
      } else {
        if (toolElement === undefined) {
          toolRoot.setAttribute(DATA_ATTR.tool, target);
          toolRoot.setAttribute(DATA_ATTR.dropPage, "top");
        }
        (crumbBlock as unknown as { name: string }).name = target;
      }
      (crumbBlock as unknown as { tool: unknown }).tool = { isLayout: false, settings };
      const bindOutsideStep = vi.fn();

      const removeTogether = vi.fn((blocks: readonly Block[], { addLastBlock }: { addLastBlock: boolean }) =>
        Promise.all(blocks.map(block => removeBlock(block, addLastBlock))).then(() => undefined));

      Object.assign(setup.modules.BlockManager, { removeBlock, removeTogether });
      // The removal makes the step: before it the top is an older one.
      Object.assign(setup.modules.YjsManager, { topUndoToken: vi.fn(() => (removed.any ? token : undefined)), bindOutsideStep });
      Object.assign(setup.modules, {
        Saver: { savePart },
        ReadOnly: { isEnabled: false },
      });
      document.body.appendChild(setup.wrapper);
      setup.blocks.forEach((block) => setup.wrapper.appendChild(block.holder));

      const handle = document.createElement("div");

      setup.dragManager.setupDragHandle(handle, setup.blocks[0]);
      handle.dispatchEvent(createMouseEvent("mousedown", { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 110, clientY: 100 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(target === "crumb" ? crumb : toolRoot);
      (crumbBlock.holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 200, 100, 44));
      ((crumbBlock.holder.querySelector("[data-blok-element-content]") as HTMLElement).getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 200, 100, 44));
      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 222 }));

      return { ...setup, crumb, crumbBlock, removeBlock, removeTogether, savePart, token, bindOutsideStep };
    };

    // gate r10: a dragged block's nested child went to the page and stayed here too.
    it.each(["crumb", "page", "page-link"] as const)("removes every block it saved into the page, children first, when dropped on a %s", async (target) => {
      const saveDocument = vi.fn(() => Promise.resolve());
      const saved = [
        { id: "block-1", type: "paragraph", data: { text: "P" }, content: ["child"] },
        { id: "child", type: "paragraph", data: { text: "C" }, parent: "block-1" },
      ];
      const { blocks, modules, removeBlock, removeTogether, crumbBlock } = crumbSetup({ loadDocument: vi.fn(() => ({ blocks: [] })), saveDocument }, saved, target);
      const child = createBlockStub({ id: "child", parentId: "block-1" });

      blocks.splice(1, 0, child);
      expect(crumbBlock.holder.getAttribute("data-drop-indicator") === "into" || document.querySelector(`[${DATA_ATTR.dropIntoActive}]`) !== null).toBe(true);

      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(saveDocument).toHaveBeenCalledWith("top", { blocks: [saved[0], saved[1]] });
      expect(removeBlock.mock.calls.map(([block]) => block.id)).toEqual(["child", "block-1"]);
      // One removal for all of them: a table that loses its lines one by one saves every cell each time.
      expect(removeTogether).toHaveBeenCalledTimes(1);
      expect(modules.BlockManager.move).not.toHaveBeenCalled();
    });

    // A Link to page may point at the page this editor shows; moving there would hold the block twice.
    const renderLink = async (config: Record<string, unknown>): Promise<HTMLElement> => {
      const link = new PageLink({
        api: { i18n: { t: (key: string) => key } } as unknown as API,
        block: { dispatchChange: vi.fn() } as never,
        data: { pageId: "top" },
        config: { resolve: () => ({ title: "Top" }), ...config },
        origin: "load",
        readOnly: false,
      });
      const root = link.render();

      link.rendered();
      await vi.runAllTimersAsync();

      return root;
    };

    // Notion r14: a drop on a link to the shown page moves the block to this page's end, selected.
    // The page's stored document is never written: this editor holds it.
    it("moves the block to the end of this page, selected, on a link to the page this editor shows", async () => {
      const saveDocument = vi.fn(() => Promise.resolve());
      const loadDocument = vi.fn(() => ({ blocks: [] }));
      const trail = vi.fn(() => [{ pageId: "root", title: "Root" }, { pageId: "top", title: "Here" }]);
      const settings = { loadDocument, saveDocument, trail };
      const { removeBlock, crumbBlock, modules, blocks } = crumbSetup(settings, undefined, "page-link", await renderLink(settings));
      const moveAllTo = vi.fn();

      Object.assign(modules.BlockManager, { moveAllTo });
      expect(crumbBlock.holder.getAttribute("data-drop-indicator")).toBe("into");
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(moveAllTo).toHaveBeenCalledWith([blocks[0]], { parentId: null, afterId: blocks[blocks.length - 1].id });
      expect(modules.BlockSelection.selectBlock).toHaveBeenCalledWith(blocks[0]);
      expect(loadDocument).not.toHaveBeenCalled();
      expect(saveDocument).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();
    });

    // gate r11: with no trail a link to the page shown here would write that page's own stored document.
    it("gives a Link to page a plain drop when the host has no trail", async () => {
      const saveDocument = vi.fn(() => Promise.resolve());
      const settings = { loadDocument: vi.fn(() => ({ blocks: [] })), saveDocument };
      const { crumbBlock, modules, removeBlock } = crumbSetup(settings, undefined, "page-link", await renderLink(settings));

      expect(crumbBlock.holder.getAttribute("data-drop-indicator")).not.toBe("into");
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(saveDocument).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();
      expect(modules.BlockManager.move).toHaveBeenCalled();
    });

    it("moves nothing when the editor turns read-only during the drag", async () => {
      const saveDocument = vi.fn(() => Promise.resolve());
      const settings = { loadDocument: vi.fn(() => ({ blocks: [] })), saveDocument };
      const { modules, removeBlock } = crumbSetup(settings, undefined, "page-link", await renderLink(settings));

      Object.assign(modules.ReadOnly, { isEnabled: true });
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(modules.BlockManager.move).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();
    });

    // gate r10: read-only that turns on during the page save must not leave the block in both pages.
    it("puts the page back when the editor turns read-only while the page saves", async () => {
      const doc = { blocks: [{ id: "old", type: "paragraph", data: { text: "Old" } }] };
      const setup: { modules?: BlokModules } = {};
      const saveDocument = vi.fn(() => {
        Object.assign(setup.modules?.ReadOnly ?? {}, { isEnabled: true });

        return Promise.resolve();
      });
      const result = crumbSetup({ loadDocument: vi.fn(() => JSON.parse(JSON.stringify(doc)) as typeof doc), saveDocument });

      setup.modules = result.modules;
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(saveDocument).toHaveBeenLastCalledWith("top", doc);
      expect(result.removeBlock).not.toHaveBeenCalled();
    });

    // gate r10: text typed while the host loads the page must reach the page.
    it("saves the dragged blocks as they are after the page loads, not as they were at the drop", async () => {
      const saveDocument = vi.fn(() => Promise.resolve());
      const typed = [{ id: "block-1", type: "paragraph", data: { text: "Alpha typed" } }];
      const edits: { save?: Mock } = {};
      const loadDocument = vi.fn(() => {
        // The user types while the host loads the page.
        edits.save?.mockImplementation(() => Promise.resolve(typed));

        return { blocks: [] };
      });
      const { savePart } = crumbSetup({ loadDocument, saveDocument });

      edits.save = savePart;
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(saveDocument).toHaveBeenLastCalledWith("top", { blocks: [{ id: "block-1", type: "paragraph", data: { text: "Alpha typed" } }] });
    });

    it("binds no page effect when the removal made no new undo step", async () => {
      const { modules, bindOutsideStep, token } = crumbSetup({ loadDocument: vi.fn(() => ({ blocks: [] })), saveDocument: vi.fn(() => Promise.resolve()) });

      vi.mocked(modules.YjsManager.topUndoToken).mockReturnValue(token as never);
      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(bindOutsideStep).not.toHaveBeenCalled();
    });

    it("plates the crumb and moves the block into its page, then out of this one", async () => {
      const doc = { blocks: [{ id: "old", type: "paragraph", data: { text: "Old" } }] };
      const loadDocument = vi.fn(() => Promise.resolve(doc));
      const saveDocument = vi.fn(() => Promise.resolve());
      const { crumb, crumbBlock, blocks, modules, removeBlock } = crumbSetup({ loadDocument, saveDocument });

      expect(crumb).toHaveAttribute(DATA_ATTR.dropIntoActive);
      expect(crumbBlock.holder).not.toHaveAttribute("data-drop-indicator");

      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      expect(crumb).not.toHaveAttribute(DATA_ATTR.dropIntoActive);
      await vi.runAllTimersAsync();

      expect(loadDocument).toHaveBeenCalledWith("top");
      expect(saveDocument).toHaveBeenCalledWith("top", {
        blocks: [doc.blocks[0], { id: "block-1", type: "paragraph", data: { text: "Alpha" } }],
      });
      expect(removeBlock).toHaveBeenCalledWith(blocks[0], true);
      expect(saveDocument.mock.invocationCallOrder[0]).toBeLessThan(removeBlock.mock.invocationCallOrder[0]);
      expect(modules.BlockManager.move).not.toHaveBeenCalled();
    });

    it("keeps the line, and the block on this page, when the host cannot write a page", async () => {
      const { crumb, crumbBlock, modules, removeBlock } = crumbSetup({ loadDocument: vi.fn() });

      expect(crumb).not.toHaveAttribute(DATA_ATTR.dropIntoActive);
      expect(crumbBlock.holder.getAttribute("data-drop-indicator")).not.toBe("into");

      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(removeBlock).not.toHaveBeenCalled();
      expect(modules.BlockManager.move).toHaveBeenCalled();
    });

    it("moves nothing when canMoveInto refuses the page", async () => {
      const saveDocument = vi.fn();
      const { removeBlock } = crumbSetup({ loadDocument: vi.fn(() => ({ blocks: [] })), saveDocument, canMoveInto: () => false });

      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(saveDocument).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();
    });

    // Notion's undo restores both pages: the drop's step takes the block back out of the page.
    it("ties the drop's undo step to the page: undo takes the block out of it, redo puts it back", async () => {
      const store: { blocks: Array<{ id: string; type: string; data: Record<string, unknown> }> } = { blocks: [{ id: "old", type: "paragraph", data: { text: "Old" } }] };
      const loadDocument = vi.fn(() => Promise.resolve(JSON.parse(JSON.stringify(store)) as typeof store));
      const saveDocument = vi.fn((_id: string, data: typeof store) => {
        store.blocks = data.blocks;

        return Promise.resolve();
      });
      const { bindOutsideStep, token } = crumbSetup({ loadDocument, saveDocument });

      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(store.blocks.map((block) => block.id)).toEqual(["old", "block-1"]);
      expect(bindOutsideStep).toHaveBeenCalledWith(token, expect.any(Object));
      const effects = bindOutsideStep.mock.calls[0][1] as { undo: () => Promise<string>; redo: () => Promise<string> };

      await expect(effects.undo()).resolves.toBe("applied");
      expect(saveDocument).toHaveBeenLastCalledWith("top", { blocks: [{ id: "old", type: "paragraph", data: { text: "Old" } }] });

      await expect(effects.redo()).resolves.toBe("applied");
      expect(store.blocks.map((block) => block.id)).toEqual(["old", "block-1"]);
    });

    it("reports a failed undo when the page cannot be saved", async () => {
      const saveDocument = vi.fn<() => Promise<void>>(() => Promise.resolve());
      const { bindOutsideStep } = crumbSetup({ loadDocument: vi.fn(() => ({ blocks: [] })), saveDocument });

      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();
      const effects = bindOutsideStep.mock.calls[0][1] as { undo: () => Promise<string> };

      saveDocument.mockImplementation(() => Promise.reject(new Error("offline")));
      await expect(effects.undo()).resolves.toBe("failed");
    });

    it("moves nothing when the page already holds a dragged block", async () => {
      const saveDocument = vi.fn();
      const loadDocument = vi.fn(() => ({ blocks: [{ id: "block-1", type: "paragraph", data: { text: "Alpha" } }] }));
      const { removeBlock } = crumbSetup({ loadDocument, saveDocument });

      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(loadDocument).toHaveBeenCalledWith("top");
      expect(saveDocument).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();
    });

    it("offers no page with Alt held: a copy into another page is not Notion-measured", async () => {
      const saveDocument = vi.fn();
      const { crumb, removeBlock } = crumbSetup({ loadDocument: vi.fn(() => ({ blocks: [] })), saveDocument });

      document.dispatchEvent(createMouseEvent("mousemove", { clientX: 50, clientY: 223, altKey: true }));
      expect(crumb).not.toHaveAttribute(DATA_ATTR.dropIntoActive);

      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 223, altKey: true }));
      await vi.runAllTimersAsync();

      expect(saveDocument).not.toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();
    });

    it("keeps the block here when the host fails to save the page", async () => {
      const saveDocument = vi.fn(() => Promise.reject(new Error("offline")));
      const { removeBlock } = crumbSetup({ loadDocument: vi.fn(() => ({ blocks: [] })), saveDocument });

      document.dispatchEvent(createMouseEvent("mouseup", { clientX: 50, clientY: 222 }));
      await vi.runAllTimersAsync();

      expect(saveDocument).toHaveBeenCalled();
      expect(removeBlock).not.toHaveBeenCalled();
    });
  });
});
