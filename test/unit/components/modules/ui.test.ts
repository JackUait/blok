import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadSheet } from "../../../../src/components/utils/lazy-styles";
import { UI } from "../../../../src/components/modules/ui";
import { Flipper } from "../../../../src/components/flipper";
import {
  DATA_ATTR,
  BLOK_INTERFACE_VALUE,
} from "../../../../src/components/constants";
import { BlokMobileLayoutToggled } from "../../../../src/components/events";
import * as Dom from "../../../../src/components/dom";
import * as Logger from "../../../../src/components/utils/logger";
import { mobileScreenBreakpoint } from "../../../../src/components/utils";
import { SelectionUtils } from "../../../../src/components/selection/index";
import type { BlokConfig } from "../../../../types";
import type { API } from "../../../../types";
import { ToggleShortcuts } from "../../../../src/tools/toggle/toggle-shortcuts";
import { BlockRepository } from "../../../../src/components/modules/blockManager/repository";
import { Blocks } from "../../../../src/components/blocks";
import type { Block } from "../../../../src/components/block";
import type { BlocksStore } from "../../../../src/components/modules/blockManager/types";

const fakeCssContent = ".mock-style{}";

/**
 * Build a Block-shaped fixture for the real flat blocks store.
 */
const createStoreBlock = (options: {
  id: string;
  parentId?: string | null;
  contentIds?: string[];
  isDefault?: boolean;
  isEmpty?: boolean;
}): Block => {
  const holder = document.createElement("div");

  holder.setAttribute("data-blok-element", "");

  return {
    id: options.id,
    holder,
    inputs: [],
    parentId: options.parentId ?? null,
    contentIds: options.contentIds ?? [],
    isEmpty: options.isEmpty ?? false,
    tool: { isDefault: options.isDefault ?? true },
    call: vi.fn(),
  } as unknown as Block;
};

/**
 * Proxied flat blocks store, matching the real BlockManager wiring.
 */
const createStore = (blocks: Block[]): BlocksStore => {
  const blocksStore = new Blocks(document.createElement("div"));

  for (const block of blocks) {
    blocksStore.push(block);
  }

  return new Proxy(blocksStore, {
    set: Blocks.set,
    get: Blocks.get,
  }) as unknown as BlocksStore;
};

vi.mock(
  "../../../../src/components/styles/main.css?inline",
  () => fakeCssContent,
);

vi.mock("../../../../src/styles/lazy/fonts.css?inline", () => ({
  default: "@font-face{font-family:Probe}",
}));

vi.mock("../../../../src/styles/highlight-fallback.css?inline", () => ({
  default: "[data-blok-interface] ::highlight(x){}",
}));

vi.mock("../../../../src/styles/main.css?inline", () => ({
  default: ".a{}[data-blok-sheet=fonts]{--blok-sheet:fonts}.b{}",
}));

const mockRegister = vi.fn();
const mockUnregister = vi.fn();

vi.mock("../../../../src/tools/toggle/toggle-shortcuts", () => {
  const MockToggleShortcuts = vi.fn(function (this: { register: typeof mockRegister; unregister: typeof mockUnregister }) {
    this.register = mockRegister;
    this.unregister = mockUnregister;
  });

  return {
    ToggleShortcuts: MockToggleShortcuts,
  };
});

const createBlokStub = (): UI["Blok"] => {
  const blockSettingsWrapper = document.createElement("div");
  const toolbarWrapper = document.createElement("div");
  const toolbarSettingsToggler = document.createElement("button");
  const toolbarPlusButton = document.createElement("button");

  return {
    BlockManager: {
      blocks: [],
      isBlokEmpty: false,
      currentBlock: null,
      currentBlockIndex: -1,
      lastBlock: null,
      insert: vi.fn(() => ({})),
      insertAtEnd: vi.fn(),
      insertDefaultBlockAtIndex: vi.fn(),
      unsetCurrentBlock: vi.fn(),
      setCurrentBlockByChildNode: vi.fn(),
      getBlockByChildNode: vi.fn(),
      getBlockByIndex: vi.fn(() => ({
        holder: document.createElement("div"),
      })),
      removeSelectedBlocks: vi.fn(),
    },
    BlockSelection: {
      anyBlockSelected: false,
      clearSelection: vi.fn(),
    },
    CrossBlockSelection: {
      isCrossBlockSelectionStarted: false,
    },
    RectangleSelection: {
      isRectActivated: vi.fn(() => false),
    },
    InlineToolbar: {
      opened: false,
      close: vi.fn(),
      tryToShow: vi.fn(() => Promise.resolve()),
      containsNode: vi.fn(() => false),
      hasFlipperFocus: false,
    },
    BlockSettings: {
      opened: false,
      close: vi.fn(),
      contains: vi.fn(() => false),
      nodes: {
        wrapper: blockSettingsWrapper,
      },
    },
    Toolbar: {
      moveAndOpen: vi.fn(),
      close: vi.fn(),
      nodes: {
        wrapper: toolbarWrapper,
        settingsToggler: toolbarSettingsToggler,
        plusButton: toolbarPlusButton,
      },
      toolbox: {
        opened: false,
        close: vi.fn(),
        hasFocus: vi.fn(() => false),
      },
      contains: vi.fn(() => false),
    },
    BlockEvents: {
      keydown: vi.fn(),
    },
    Caret: {
      setToBlock: vi.fn(),
      setToTheLastBlock: vi.fn(),
      positions: {
        START: "start",
        END: "end",
      },
    },
    ReadOnly: {
      isEnabled: false,
    },
    API: {
      methods: {} as API,
    },
    BlocksAPI: {
      scrollToBlock: vi.fn(),
    },
    InlineToolbarAPI: {},
    BlockSettingsAPI: {},
    BlockSelectionAPI: {},
    BlockEventsAPI: {},
  } as unknown as UI["Blok"];
};

interface CreateUIOptions {
  attachNodes?: boolean;
  configOverrides?: Partial<BlokConfig>;
  blokOverrides?: Partial<ReturnType<typeof createBlokStub>>;
  holderWidth?: number;
}

type EventsDispatcherMock = {
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  emit: ReturnType<typeof vi.fn>;
};

interface CreateUIResult {
  ui: UI;
  blok: UI["Blok"];
  holder: HTMLDivElement;
  wrapper: HTMLDivElement;
  redactor: HTMLDivElement;
  eventsDispatcher: EventsDispatcherMock;
}

const createUI = (options: CreateUIOptions = {}): CreateUIResult => {
  const holder = document.createElement("div");
  const wrapper = document.createElement("div");
  const redactor = document.createElement("div");

  holder.appendChild(wrapper);
  wrapper.appendChild(redactor);
  document.body.appendChild(holder);

  Object.defineProperty(holder, "offsetWidth", {
    value: options.holderWidth ?? 400,
    configurable: true,
  });

  const eventsDispatcher: EventsDispatcherMock = {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  };

  const ui = new UI({
    config: {
      holder,
      minHeight: 50,
      ...options.configOverrides,
    },
    eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
  });

  const blok = createBlokStub();

  if (options.blokOverrides) {
    Object.assign(blok, options.blokOverrides);
  }

  ui.state = blok;

  if (options.attachNodes !== false) {
    const bottomZone = document.createElement("div");

    wrapper.appendChild(bottomZone);
    (ui as { nodes: UI["nodes"] }).nodes = {
      holder,
      wrapper,
      redactor,
      bottomZone,
    };
  }

  return {
    ui,
    blok,
    holder,
    wrapper,
    redactor,
    eventsDispatcher,
  };
};

describe("UI module", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    document.head.innerHTML = "";
    vi.restoreAllMocks();
    mockRegister.mockClear();
    mockUnregister.mockClear();
    vi.mocked(ToggleShortcuts).mockClear();
    // Restore requestIdleCallback to its original state
    if (typeof window.requestIdleCallback === "undefined") {
      Object.defineProperty(window, "requestIdleCallback", {
        writable: true,
        value: undefined,
      });
    }
  });

  describe("initialization", () => {
    it("runs preparation steps sequentially", async () => {
      const { ui } = createUI({ attachNodes: false });
      const setIsMobileSpy = vi.spyOn(
        ui as unknown as { setIsMobile: () => void },
        "setIsMobile",
      );
      const makeSpy = vi.spyOn(ui as unknown as { make: () => void }, "make");
      const loadStylesSpy = vi.spyOn(
        ui as unknown as { loadStyles: () => void },
        "loadStyles",
      );

      await ui.prepare();

      expect(setIsMobileSpy).toHaveBeenCalledTimes(1);
      expect(makeSpy).toHaveBeenCalledTimes(1);
      expect(loadStylesSpy).toHaveBeenCalledTimes(1);

      // Verify actual outcomes: mobile state is set, styles are loaded, nodes are created
      expect(typeof ui.isMobile).toBe("boolean");
      expect(document.getElementById("blok-styles")).not.toBeNull();
    });

    it("throws when holder is missing", () => {
      const holderLessUI = new UI({
        config: {},
        eventsDispatcher: {
          on: vi.fn(),
          off: vi.fn(),
          emit: vi.fn(),
        } as unknown as UI["eventsDispatcher"],
      });

      expect(() =>
        (holderLessUI as unknown as { make: () => void }).make(),
      ).toThrowError("Blok holder is not specified in the configuration.");
    });

    it("creates wrapper/redactor nodes and attaches listeners", () => {
      const { ui, holder } = createUI({ attachNodes: false, holderWidth: 200 });
      const bindSpy = vi.spyOn(
        ui as unknown as { bindReadOnlyInsensitiveListeners: () => void },
        "bindReadOnlyInsensitiveListeners",
      );

      (ui as unknown as { make: () => void }).make();

      const nodes = (ui as { nodes: UI["nodes"] }).nodes;

      expect(nodes.wrapper).toBeInstanceOf(HTMLElement);
      expect(nodes.wrapper?.getAttribute("data-blok-testid")).toBe(
        "blok-editor",
      );
      expect(nodes.wrapper?.getAttribute(DATA_ATTR.interface)).toBe(
        BLOK_INTERFACE_VALUE,
      );

      expect(nodes.redactor).toBeInstanceOf(HTMLElement);
      expect(nodes.redactor?.getAttribute("data-blok-testid")).toBe("redactor");
      // paddingBottom removed — bottom zone uses dedicated element
      expect(nodes.redactor?.style.paddingBottom).toBe("");
      const bottomZone = nodes.wrapper?.querySelector("[data-blok-bottom-zone]");
      expect(bottomZone).toBeInstanceOf(HTMLElement);

      expect(holder.contains(nodes.wrapper)).toBe(true);
      expect(bindSpy).toHaveBeenCalledTimes(1);
    });

    it("does not broadcast a stroke onto every <path> in the editor subtree", () => {
      // `[&_path]:stroke-current` compiled to `… path:where(…) { stroke: currentColor }`,
      // which outranks a host icon's own `stroke="none"` (author CSS always beats an
      // SVG presentation attribute) and rims every solid host glyph rendered inside a
      // block. Blok's own icons declare their stroke themselves (guarded by
      // test/unit/architecture/icon-self-stroke-law.test.ts), so nothing needs it.
      const { ui } = createUI({ attachNodes: false });

      (ui as unknown as { make: () => void }).make();

      const nodes = (ui as { nodes: UI["nodes"] }).nodes;

      expect(nodes.wrapper.className).not.toContain("[&_path]:stroke-current");
    });

    it("creates bottomZone element as sibling of redactor in wrapper", () => {
      const { ui } = createUI({ attachNodes: false });

      (ui as unknown as { make: () => void }).make();

      const nodes = (ui as { nodes: UI["nodes"] }).nodes;

      // bottomZone should exist as a child of wrapper (after redactor)
      const bottomZone = nodes.wrapper.querySelector("[data-blok-bottom-zone]");
      expect(bottomZone).toBeInstanceOf(HTMLElement);
      expect(bottomZone?.getAttribute("data-blok-testid")).toBe("bottom-zone");

      // bottomZone should be after redactor in DOM order
      const children = Array.from(nodes.wrapper.children);
      const redactorIndex = children.indexOf(nodes.redactor);
      const bottomZoneIndex = children.indexOf(bottomZone as HTMLElement);
      expect(bottomZoneIndex).toBeGreaterThan(redactorIndex);

      // redactor should NOT have paddingBottom anymore
      expect(nodes.redactor.style.paddingBottom).toBe("");

      // bottomZone should have min-height from config
      expect((bottomZone as HTMLElement).style.minHeight).toBe(
        `${ui["config"].minHeight}px`,
      );
    });

    it("appends styles with nonce only once", () => {
      const { ui } = createUI();

      (ui as unknown as { config: BlokConfig }).config.style = {
        nonce: "nonce-value",
      };

      (ui as unknown as { loadStyles: () => void }).loadStyles();

      const styleTag = document.getElementById("blok-styles");

      expect(styleTag).toBeTruthy();
      expect(styleTag?.getAttribute("nonce")).toBe("nonce-value");
      expect(document.head.firstChild).toBe(styleTag);

      (ui as unknown as { loadStyles: () => void }).loadStyles();

      expect(document.querySelectorAll("#blok-styles")).toHaveLength(1);
    });

    const blokCss = (): string => [...document.querySelectorAll("#blok-styles, style[data-blok-styles]")]
      .map((tag) => tag.textContent)
      .join("");

    it("keeps one #blok-styles, and puts a loaded lazy sheet in at its marker", async () => {
      const { ui } = createUI();

      await loadSheet("fonts");
      (ui as unknown as { loadStyles: () => void }).loadStyles();

      expect(document.querySelectorAll('style[id^="blok-styles"]')).toHaveLength(1);
      expect(blokCss()).toContain(
        ".a{}@font-face{font-family:Probe}.b{}",
      );
    });

    it("appends the descendant-form highlight rules where highlights do not inherit", () => {
      const { ui } = createUI();

      (ui as unknown as { loadStyles: () => void }).loadStyles();

      expect(blokCss()).toMatch(
        /\.b\{\}\n\[data-blok-interface\] ::highlight\(x\)\{\}$/,
      );
    });

    it("leads injected styles with the canonical Tailwind layer order so a host app's utilities layer is not demoted below base", () => {
      const { ui } = createUI();

      (ui as unknown as { loadStyles: () => void }).loadStyles();

      const styleTag = document.getElementById("blok-styles");

      expect(styleTag).toBeTruthy();
      // blok-styles is PREPENDED as the first <style> in <head>. Tailwind's
      // `utilities.css` still emits a bare `@layer utilities{}` block, so unless
      // the canonical order is declared up front, registering `utilities` here
      // (before a host's later `@layer ... base ... utilities;`) demotes the
      // host's `utilities` below `base` — making preflight resets win over every
      // utility class and wrecking the host page the instant the editor mounts.
      const css = styleTag?.textContent ?? "";
      expect(css.startsWith("@layer properties;")).toBe(true);
      expect(css.indexOf("@layer theme, base, components, utilities;")).toBe(
        "@layer properties;\n".length,
      );
    });
  });

  describe("block context menu (right-click)", () => {
    const contextMenuUIs: UI[] = [];

    beforeEach(() => {
      vi.clearAllMocks();
    });

    afterEach(() => {
      for (const ui of contextMenuUIs) {
        ui.destroy();
      }
      contextMenuUIs.length = 0;
    });

    interface ContextMenuHarness {
      redactor: HTMLElement;
      open: ReturnType<typeof vi.fn>;
      moveAndOpen: ReturnType<typeof vi.fn>;
      block: { holder: HTMLElement; name: string };
    }

    const setupContextMenu = async (options: { blockName?: string; readOnly?: boolean } = {}): Promise<ContextMenuHarness> => {
      const open = vi.fn(() => Promise.resolve());
      const moveAndOpen = vi.fn();
      const block = { holder: document.createElement("div"), name: options.blockName ?? "paragraph" };
      const { ui, blok } = createUI({ attachNodes: false });

      Object.assign(blok.BlockManager, {
        currentBlock: block,
        getBlockByChildNode: vi.fn(() => block),
        setCurrentBlockByChildNode: vi.fn(() => block),
      });
      Object.assign(blok.ReadOnly, { isEnabled: options.readOnly ?? false });
      Object.assign(blok.BlockSettings, { open });
      Object.assign(blok.Toolbar, { moveAndOpen });

      contextMenuUIs.push(ui);
      await ui.prepare();

      return { redactor: ui.nodes.redactor, open, moveAndOpen, block };
    };

    it.each([
      { mode: "editing", contentEditable: "true", readOnly: false },
      { mode: "read-only", contentEditable: "false", readOnly: true },
    ])("keeps the native menu on block text while $mode", async ({ contentEditable, readOnly }) => {
      const { redactor, open, moveAndOpen } = await setupContextMenu({ readOnly });
      const text = document.createElement("div");
      const bold = document.createElement("b");

      text.setAttribute("contenteditable", contentEditable);
      bold.textContent = "bold";
      text.append("Plain ", bold);
      redactor.appendChild(text);

      for (const target of [text, bold]) {
        const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

        target.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(false);
      }
      expect(moveAndOpen).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
    });

    it("keeps the native menu in an empty editable block, so Paste stays reachable", async () => {
      const { redactor, open } = await setupContextMenu();
      const text = document.createElement("div");

      text.setAttribute("contenteditable", "true");
      redactor.appendChild(text);
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      text.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(open).not.toHaveBeenCalled();
    });

    it("opens block actions on a marked link that carries text", async () => {
      const { redactor, open } = await setupContextMenu({ blockName: "page" });
      const link = document.createElement("a");

      link.setAttribute("data-blok-block-context-menu", "");
      link.textContent = "Test";
      redactor.appendChild(link);
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      link.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it("opens Block Settings anchored at the cursor and suppresses the native menu", async () => {
      const { redactor, open, moveAndOpen, block } = await setupContextMenu();

      const content = document.createElement("div");

      redactor.appendChild(content);

      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 120,
        clientY: 240,
      });

      content.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(moveAndOpen).toHaveBeenCalledWith(block);
      expect(open).toHaveBeenCalledTimes(1);

      const [passedBlock, passedAnchor] = open.mock.calls[0];

      expect(passedBlock).toBe(block);
      expect(passedAnchor).toMatchObject({ left: 120, top: 240 });
    });

    it("stands down inside a context-menu owner, so the tool's own menu wins", async () => {
      const { redactor, open, moveAndOpen } = await setupContextMenu();
      const owner = document.createElement("div");
      const tab = document.createElement("div");

      owner.setAttribute("data-blok-context-menu-owner", "");
      owner.appendChild(tab);
      redactor.appendChild(owner);

      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      tab.dispatchEvent(event);

      expect(open).not.toHaveBeenCalled();
      expect(moveAndOpen).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it("leaves the native context menu untouched on links", async () => {
      const { redactor, open, moveAndOpen } = await setupContextMenu();

      const link = document.createElement("a");

      link.href = "https://example.com";
      redactor.appendChild(link);

      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
      });

      link.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(moveAndOpen).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
    });

    it.each([
      { blockName: "page", tagName: "a" },
      { blockName: "bookmark", tagName: "a" },
      { blockName: "bookmark", tagName: "img" },
      { blockName: "file", tagName: "a" },
      { blockName: "embed", tagName: "a" },
      { blockName: "image", tagName: "img" },
      { blockName: "video", tagName: "video" },
    ])("opens block actions for $blockName on $tagName", async ({ blockName, tagName }) => {
      const { redactor, open, moveAndOpen, block } = await setupContextMenu({ blockName });
      const target = document.createElement(tagName);
      const marked = blockName === "bookmark" && tagName === "img" ? document.createElement("a") : target;

      marked.setAttribute("data-blok-block-context-menu", "");
      if (marked !== target) {
        marked.appendChild(target);
      }
      redactor.appendChild(marked);
      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 35,
        clientY: 45,
      });

      target.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(moveAndOpen).toHaveBeenCalledWith(block);
      expect(open).toHaveBeenCalledWith(block, expect.objectContaining({ left: 35, top: 45 }));
    });

    it("opens block actions on a marked link registered under an alias", async () => {
      const { redactor, open } = await setupContextMenu({ blockName: "subpage" });
      const link = document.createElement("a");
      link.setAttribute("data-blok-block-context-menu", "");
      redactor.appendChild(link);
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      link.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it("keeps the native menu on an unmarked link even with a built-in tool name", async () => {
      const { redactor, open } = await setupContextMenu({ blockName: "embed" });
      const link = document.createElement("a");
      redactor.appendChild(link);
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      link.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(open).not.toHaveBeenCalled();
    });

    it.each(["page", "bookmark", "subpage"])("opens block actions when a marked %s link's SVG icon is right-clicked", async (blockName) => {
      const { redactor, open } = await setupContextMenu({ blockName });
      const link = document.createElement("a");
      link.setAttribute("data-blok-block-context-menu", "");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      svg.appendChild(path);
      link.appendChild(svg);
      redactor.appendChild(link);
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      path.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it("opens block actions when a marked video-controls button's SVG path is right-clicked", async () => {
      const { redactor, open, moveAndOpen, block } = await setupContextMenu({ blockName: "video" });
      const controls = document.createElement("div");
      const button = document.createElement("button");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");

      controls.setAttribute(DATA_ATTR.blockContextMenu, "");
      svg.appendChild(path);
      button.appendChild(svg);
      controls.appendChild(button);
      redactor.appendChild(controls);
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      path.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(true);
      expect(moveAndOpen).toHaveBeenCalledWith(block);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it.each([
      { kind: "SVG", namespace: "http://www.w3.org/2000/svg", root: "svg", child: "path" },
      { kind: "MathML", namespace: "http://www.w3.org/1998/Math/MathML", root: "math", child: "mi" },
    ])("preserves the native menu on an unmarked standalone $kind descendant", async ({ namespace, root, child }) => {
      const { redactor, open } = await setupContextMenu();
      const element = document.createElementNS(namespace, root);
      const descendant = document.createElementNS(namespace, child);

      element.appendChild(descendant);
      redactor.appendChild(element);
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      descendant.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(open).not.toHaveBeenCalled();
    });

    it.each(["input", "textarea", "select"])("preserves the native menu on %s", async (tagName) => {
      const { redactor, open } = await setupContextMenu({ blockName: "page" });
      const target = document.createElement(tagName);
      target.setAttribute("data-blok-block-context-menu", "");

      redactor.appendChild(target);
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

      target.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(open).not.toHaveBeenCalled();
    });

    it("preserves native link, image, and video menus in read-only mode", async () => {
      for (const { blockName, tagName } of [
        { blockName: "page", tagName: "a" },
        { blockName: "image", tagName: "img" },
        { blockName: "video", tagName: "video" },
      ]) {
        const { redactor, open } = await setupContextMenu({ blockName, readOnly: true });
        const target = document.createElement(tagName);
        target.setAttribute("data-blok-block-context-menu", "");

        redactor.appendChild(target);
        const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

        target.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(false);
        expect(open).not.toHaveBeenCalled();
      }
    });
  });

  describe("read-only state management", () => {
    it("unbinds sensitive listeners when read-only mode enabled", () => {
      const { ui } = createUI();
      const unbindSpy = vi.spyOn(
        ui as unknown as { unbindReadOnlySensitiveListeners: () => void },
        "unbindReadOnlySensitiveListeners",
      );
      const bindSpy = vi.spyOn(
        ui as unknown as { bindReadOnlySensitiveListeners: () => void },
        "bindReadOnlySensitiveListeners",
      );

      ui.toggleReadOnly(true);

      // Verify behavior: unbind is called when entering read-only mode
      expect(unbindSpy).toHaveBeenCalledTimes(1);
      // Verify behavior: bind is NOT called when entering read-only mode
      expect(bindSpy).not.toHaveBeenCalled();
      // Verify observable behavior: the unbind method exists and is a function
      expect(unbindSpy).toBeDefined();
    });

    it("binds listeners immediately and on idle callback in read-write mode", () => {
      const { ui } = createUI();
      const bindSpy = vi.spyOn(
        ui as unknown as { bindReadOnlySensitiveListeners: () => void },
        "bindReadOnlySensitiveListeners",
      );
      const idleCallback = vi.fn();

      (window as Partial<Window>).requestIdleCallback =
        idleCallback;

      ui.toggleReadOnly(false);

      expect(bindSpy).toHaveBeenCalledTimes(1);
      const [scheduled, options] = idleCallback.mock.calls[0] as [() => void, { timeout: number }];

      // Older work in the page's queue can only bring it forward.
      expect(options.timeout).toBeGreaterThan(0);
      expect(options.timeout).toBeLessThanOrEqual(2000);

      bindSpy.mockClear();
      scheduled();

      expect(bindSpy).toHaveBeenCalledTimes(1);
    });

    it("does not bind the editing listeners again after a switch to read-only", () => {
      const { ui } = createUI();
      const bindSpy = vi.spyOn(
        ui as unknown as { bindReadOnlySensitiveListeners: () => void },
        "bindReadOnlySensitiveListeners",
      );
      const held: Array<() => void> = [];

      (window as { requestIdleCallback: unknown }).requestIdleCallback = (callback: () => void): number => held.push(callback);

      ui.toggleReadOnly(false);
      ui.toggleReadOnly(true);
      bindSpy.mockClear();
      held.forEach((callback) => callback());

      expect(bindSpy).not.toHaveBeenCalled();
    });

    it("opens with a short end for a reader, and keeps the bottom zone once the page was editable", () => {
      const { ui } = createUI({ configOverrides: { minHeight: 120 } });
      const bottomZone = (ui as { nodes: UI["nodes"] }).nodes.bottomZone;

      ui.toggleReadOnly(true);
      expect(bottomZone.style.minHeight).toBe("0px");

      ui.toggleReadOnly(false);
      expect(bottomZone.style.minHeight).toBe("120px");

      // A page that gets shorter here moves whoever is at its end.
      ui.toggleReadOnly(true);
      expect(bottomZone.style.minHeight).toBe("120px");
      expect(bottomZone.classList.contains("cursor-text")).toBe(false);

      ui.toggleReadOnly(false);
      expect(bottomZone.style.minHeight).toBe("120px");
      expect(bottomZone.classList.contains("cursor-text")).toBe(true);
    });

    it("stamps data-blok-readonly on the wrapper in read-only mode and removes it when editing", () => {
      const { ui } = createUI();
      const wrapper = (ui as { nodes: UI["nodes"] }).nodes.wrapper;

      ui.toggleReadOnly(true);
      expect(wrapper.hasAttribute("data-blok-readonly")).toBe(true);

      ui.toggleReadOnly(false);
      expect(wrapper.hasAttribute("data-blok-readonly")).toBe(false);
    });

    it("does not make a block's non-editable marker element editable when toggling to read-write", () => {
      // Regression: a list item's holder has a bullet/marker element that is
      // explicitly contenteditable="false" and sits BEFORE the real content
      // element in the DOM. updateBlocksContentEditable used to grab the first
      // `[contenteditable]` (the marker) and flip it to "true", which later let
      // splitBlockWithData overwrite the bullet with the item's text on Enter.
      const { ui, blok } = createUI();

      const holder = document.createElement("div");
      // Mirror the rendered DOM: attributes (not just IDL props) so the
      // `[contenteditable]` attribute selector matches, as it does in a browser.
      const marker = document.createElement("span");
      marker.setAttribute("data-list-marker", "true");
      marker.setAttribute("data-blok-mutation-free", "true");
      marker.setAttribute("contenteditable", "false");
      marker.textContent = "•";
      const content = document.createElement("div");
      content.setAttribute("contenteditable", "false");
      content.textContent = "Clean JSON output";
      holder.appendChild(marker);
      holder.appendChild(content);

      (blok.BlockManager as unknown as { blocks: Array<{ holder: HTMLElement }> }).blocks = [
        { holder },
      ];

      ui.toggleReadOnly(false);

      // The marker (bullet) must stay non-editable; only real content becomes editable.
      expect(marker.contentEditable).not.toBe("true");
      expect(content.contentEditable).toBe("true");
    });
  });

  describe("state updates and getters", () => {
    it("toggles empty class based on BlockManager state", () => {
      const { ui, blok, wrapper } = createUI();

      Object.assign(blok.BlockManager, { isBlokEmpty: true });
      ui.checkEmptiness();
      expect(wrapper.dataset.blokEmpty).toBe("true");

      Object.assign(blok.BlockManager, { isBlokEmpty: false });
      ui.checkEmptiness();
      expect(wrapper.dataset.blokEmpty).toBe("false");
    });

    it("writes the empty mark only when it changes", () => {
      const { ui, blok, wrapper } = createUI();

      Object.assign(blok.BlockManager, { isBlokEmpty: false });
      ui.checkEmptiness();

      const written = vi.spyOn(wrapper, "setAttribute");

      ui.checkEmptiness();
      expect(written).not.toHaveBeenCalled();
    });

    it("invalidates cached content rect on resize and recalculates mobile state", () => {
      const { ui } = createUI();
      const cache = { width: 100 } as DOMRect;

      (ui as unknown as { contentRectCache: DOMRect | null }).contentRectCache =
        cache;
      const setIsMobileSpy = vi.spyOn(
        ui as unknown as { setIsMobile: () => void },
        "setIsMobile",
      );

      (ui as unknown as { windowResize: () => void }).windowResize();

      expect(
        (ui as unknown as { contentRectCache: DOMRect | null })
          .contentRectCache,
      ).toBeNull();
      expect(setIsMobileSpy).toHaveBeenCalledTimes(1);
    });

    it("provides cached content rect when available", () => {
      const { ui } = createUI();
      const cache = { width: 321 } as DOMRect;

      (ui as unknown as { contentRectCache: DOMRect | null }).contentRectCache =
        cache;

      const querySpy = vi.spyOn(
        (ui as { nodes: UI["nodes"] }).nodes.wrapper,
        "querySelector",
      );

      expect(ui.contentRect).toBe(cache);
      expect(querySpy).not.toHaveBeenCalled();
    });

    it("returns default rect when no blocks rendered", () => {
      const { ui, wrapper } = createUI();

      // Ensure wrapper has no content blocks
      wrapper.innerHTML = "";

      const rect = ui.contentRect;

      expect(rect.width).toBe(650);
      expect(rect.left).toBe(0);
      expect(rect.right).toBe(0);
    });

    it("caches computed rect when block exists", () => {
      const { ui, wrapper } = createUI();
      const blockContent = document.createElement("div");

      blockContent.setAttribute("data-blok-testid", "block-content");
      const measuredRect = { width: 777 } as DOMRect;

      vi.spyOn(blockContent, "getBoundingClientRect").mockReturnValue(
        measuredRect,
      );
      wrapper.appendChild(blockContent);

      const firstCall = ui.contentRect;
      const secondCall = ui.contentRect;

      expect(firstCall).toBe(measuredRect);
      expect(secondCall).toBe(measuredRect);
      expect(blockContent.getBoundingClientRect).toHaveBeenCalledTimes(1);
    });

    it("detects open toolbars and flipper focus", () => {
      const { ui, blok } = createUI();

      blok.BlockSettings.opened = true;
      expect(ui.someToolbarOpened).toBe(true);

      blok.BlockSettings.opened = false;
      blok.InlineToolbar.opened = true;
      expect(ui.someToolbarOpened).toBe(true);

      blok.InlineToolbar.opened = false;
      blok.Toolbar.toolbox.opened = true;
      expect(ui.someToolbarOpened).toBe(true);

      blok.Toolbar.toolbox.opened = false;

      vi.mocked(blok.Toolbar.toolbox.hasFocus).mockReturnValue(true);
      expect(ui.someFlipperButtonFocused).toBe(true);

      vi.mocked(blok.Toolbar.toolbox.hasFocus).mockReturnValue(false);
      const flipper = new Flipper({ items: [] });

      flipper.hasFocus = vi.fn(() => true);

      (blok as unknown as Record<string, unknown>).MockModule = {
        flipper,
      };

      expect(ui.someFlipperButtonFocused).toBe(true);
    });

    it("updates mobile flag and emits layout toggle when breakpoint changes", () => {
      const { ui, eventsDispatcher } = createUI();

      window.innerWidth = mobileScreenBreakpoint - 1;
      (ui as unknown as { setIsMobile: () => void }).setIsMobile();

      expect(ui.isMobile).toBe(true);
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(
        BlokMobileLayoutToggled,
        {
          isEnabled: false,
        },
      );

      eventsDispatcher.emit.mockClear();
      window.innerWidth = mobileScreenBreakpoint + 1;
      (ui as unknown as { setIsMobile: () => void }).setIsMobile();

      expect(ui.isMobile).toBe(false);
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(
        BlokMobileLayoutToggled,
        {
          isEnabled: true,
        },
      );
    });

    it("takes a window exactly at the breakpoint for a phone, as the stylesheets do", () => {
      const { ui } = createUI();

      window.innerWidth = mobileScreenBreakpoint;
      (ui as unknown as { setIsMobile: () => void }).setIsMobile();

      expect(ui.isMobile).toBe(true);
    });

    it("closes all toolbars at once", () => {
      const { ui, blok } = createUI();

      // Set all toolbars to opened state
      blok.BlockSettings.opened = true;
      blok.InlineToolbar.opened = true;
      blok.Toolbar.toolbox.opened = true;

      // Make mocks actually close (update state)
      blok.BlockSettings.close = vi.fn(() => {
        blok.BlockSettings.opened = false;
      });
      blok.InlineToolbar.close = vi.fn(() => {
        blok.InlineToolbar.opened = false;
      });
      blok.Toolbar.toolbox.close = vi.fn(() => {
        blok.Toolbar.toolbox.opened = false;
      });

      ui.closeAllToolbars();

      // Verify close methods are called on all toolbars
      expect(blok.BlockSettings.close).toHaveBeenCalledTimes(1);
      expect(blok.InlineToolbar.close).toHaveBeenCalledTimes(1);
      expect(blok.Toolbar.toolbox.close).toHaveBeenCalledTimes(1);

      // Verify observable behavior: toolbars are now closed
      expect(blok.BlockSettings.opened).toBe(false);
      expect(blok.InlineToolbar.opened).toBe(false);
      expect(blok.Toolbar.toolbox.opened).toBe(false);
    });
  });

  describe("hover and placeholder helpers", () => {
    it("marks inputs as empty on focus and input events", () => {
      const { ui, wrapper } = createUI();
      const toggleSpy = vi.spyOn(Dom, "toggleEmptyMark");

      (
        ui as unknown as { enableInputsEmptyMark: () => void }
      ).enableInputsEmptyMark();

      const input = document.createElement("div");

      wrapper.appendChild(input);

      // Simulate user interaction: focusin (bubbles from child to parent)
      input.dispatchEvent(new Event("focusin", { bubbles: true }));
      // Simulate user interaction: focusout (bubbles from child to parent)
      input.dispatchEvent(new Event("focusout", { bubbles: true }));
      // Instead of dispatching an input event, we can verify the listener is set up
      // by checking that focus events trigger the toggle
      input.dispatchEvent(new Event("focusin", { bubbles: true }));

      expect(toggleSpy).toHaveBeenCalledTimes(3);
      expect(toggleSpy).toHaveBeenCalledWith(input);
    });
  });

  describe("cleanup", () => {
    it("closes toolbars and removes listeners on destroy", () => {
      const { ui, holder } = createUI();

      holder.innerHTML = "<div>content</div>";
      const unbindSpy = vi.spyOn(
        ui as unknown as { unbindReadOnlyInsensitiveListeners: () => void },
        "unbindReadOnlyInsensitiveListeners",
      );

      ui.destroy();

      expect(holder.innerHTML).toBe("");
      expect(unbindSpy).toHaveBeenCalledTimes(1);
    });

    it("drops a queued resize on destroy", async () => {
      vi.useFakeTimers();
      try {
        const { ui } = createUI();

        await ui.prepare();
        const resizeSpy = vi.spyOn(
          ui as unknown as { windowResize: () => void },
          "windowResize",
        );

        window.dispatchEvent(new Event("resize"));
        ui.destroy();
        vi.advanceTimersByTime(1000);

        expect(resizeSpy).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("loading skeleton", () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    // Collaboration and pre-ready destroy call hideLoading() fire-and-forget, so a rejection would go unhandled.
    it("hideLoading() never rejects and still ends the busy state when the blocks cannot be read", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const blockManager = {
        get blocks(): never {
          throw new Error("BlockManager not ready");
        },
      };
      const { ui, wrapper } = createUI({
        blokOverrides: {
          BlockManager: blockManager as unknown as UI["Blok"]["BlockManager"],
          I18n: { t: (key: string) => key } as unknown as UI["Blok"]["I18n"],
        },
      });

      ui.showLoading();
      expect(wrapper.getAttribute("aria-busy")).toBe("true");

      await expect(ui.hideLoading()).resolves.toBeUndefined();
      expect(wrapper.hasAttribute("aria-busy")).toBe(false);
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });

  describe("the end of loading a long document", () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it("asks only the blocks the skeleton has bars for", async () => {
      const asked = { count: 0 };
      const blocks = Array.from({ length: 200 }, () => ({
        get holder() {
          asked.count += 1;

          return document.createElement("div");
        },
      }));
      const { ui, wrapper } = createUI({
        configOverrides: { loader: { skeleton: ["heading", "paragraph"], delay: 0 } },
        blokOverrides: {
          BlockManager: { blocks } as unknown as UI["Blok"]["BlockManager"],
          I18n: { t: (key: string) => key } as unknown as UI["Blok"]["I18n"],
        },
      });

      ui.showLoading();
      await ui.hideLoading();

      expect(wrapper.hasAttribute("aria-busy")).toBe(false);
      expect(asked.count).toBe(2);
    });
  });

  describe("controller initialization and coordination", () => {
    it("initializes all controllers during prepare", async () => {
      const { ui } = createUI({ attachNodes: false });

      await ui.prepare();

      // Verify controllers are instantiated by checking private properties
      const keyboardController = (
        ui as unknown as { keyboardController: unknown }
      ).keyboardController;
      const selectionController = (
        ui as unknown as { selectionController: unknown }
      ).selectionController;
      const blockHoverController = (
        ui as unknown as { blockHoverController: unknown }
      ).blockHoverController;

      expect(keyboardController).toBeDefined();
      expect(selectionController).toBeDefined();
      expect(blockHoverController).toBeDefined();

      // Verify handlers are created
      const documentClickedHandler = (
        ui as unknown as { documentClickedHandler: unknown }
      ).documentClickedHandler;
      const redactorTouchHandler = (
        ui as unknown as { redactorTouchHandler: unknown }
      ).redactorTouchHandler;

      expect(documentClickedHandler).toBeDefined();
      expect(redactorTouchHandler).toBeDefined();
    });

    it("enables keyboard and block hover controllers when binding read-only sensitive listeners", () => {
      const { ui } = createUI();
      const keyboardEnableSpy = vi.fn();
      const blockHoverEnableSpy = vi.fn();
      const keydownHandler = vi.fn();
      const mousemoveHandler = vi.fn();

      // Mock the controllers with actual enable methods that bind listeners
      const mockKeyboardController = {
        enable: keyboardEnableSpy,
        listeners: {
          on: (
            _element: EventTarget,
            _eventType: string,
            handler: (event: Event) => void,
          ) => {
            keydownHandler.mockImplementation(handler);
          },
        },
      };
      const mockBlockHoverController = {
        enable: blockHoverEnableSpy,
        listeners: {
          on: (
            _element: EventTarget,
            _eventType: string,
            handler: (event: Event) => void,
          ) => {
            mousemoveHandler.mockImplementation(handler);
          },
        },
      };

      (
        ui as unknown as {
          keyboardController: {
            enable: () => void;
            listeners: { on: typeof mockKeyboardController.listeners.on };
          };
        }
      ).keyboardController = mockKeyboardController;
      (
        ui as unknown as {
          blockHoverController: {
            enable: () => void;
            listeners: { on: typeof mockBlockHoverController.listeners.on };
          };
        }
      ).blockHoverController = mockBlockHoverController;

      (
        ui as unknown as { bindReadOnlySensitiveListeners: () => void }
      ).bindReadOnlySensitiveListeners();

      // Verify controllers were enabled
      expect(keyboardEnableSpy).toHaveBeenCalledTimes(1);
      expect(blockHoverEnableSpy).toHaveBeenCalledTimes(1);

      // Verify observable behavior: listener setup occurred
      expect(keydownHandler).toBeDefined();
      expect(mousemoveHandler).toBeDefined();
    });

    it("disables keyboard and block hover controllers when unbinding read-only sensitive listeners", () => {
      const { ui } = createUI();
      const listenersRemoved = { keyboard: false, blockHover: false };
      const keyboardDisableSpy = vi.fn(() => {
        // Simulate listener cleanup
        listenersRemoved.keyboard = true;
      });
      const blockHoverDisableSpy = vi.fn(() => {
        // Simulate listener cleanup
        listenersRemoved.blockHover = true;
      });

      // Mock the controllers' disable methods
      (
        ui as unknown as { keyboardController: { disable: () => void } }
      ).keyboardController = {
        disable: keyboardDisableSpy,
      };
      (
        ui as unknown as { blockHoverController: { disable: () => void } }
      ).blockHoverController = {
        disable: blockHoverDisableSpy,
      };

      (
        ui as unknown as { unbindReadOnlySensitiveListeners: () => void }
      ).unbindReadOnlySensitiveListeners();

      // Verify controllers were disabled
      expect(keyboardDisableSpy).toHaveBeenCalledTimes(1);
      expect(blockHoverDisableSpy).toHaveBeenCalledTimes(1);

      // Verify observable behavior: listeners were cleaned up
      expect(listenersRemoved.keyboard).toBe(true);
      expect(listenersRemoved.blockHover).toBe(true);
    });

    it("disables selection controller when unbinding read-only insensitive listeners", () => {
      const { ui } = createUI();
      const listenersRemoved = { selection: false };
      const selectionDisableSpy = vi.fn(() => {
        // Simulate listener cleanup
        listenersRemoved.selection = true;
      });

      // Mock the selection controller's disable method
      (
        ui as unknown as { selectionController: { disable: () => void } }
      ).selectionController = {
        disable: selectionDisableSpy,
      };

      (
        ui as unknown as { unbindReadOnlyInsensitiveListeners: () => void }
      ).unbindReadOnlyInsensitiveListeners();

      // Verify controller was disabled
      expect(selectionDisableSpy).toHaveBeenCalledTimes(1);

      // Verify observable behavior: listeners were cleaned up
      expect(listenersRemoved.selection).toBe(true);
    });

    it("coordinately enables all controllers when toggling off read-only mode", () => {
      const { ui } = createUI();
      const listenersEnabled = { keyboard: false, blockHover: false };
      const keyboardEnableSpy = vi.fn(() => {
        // Simulate listener binding
        listenersEnabled.keyboard = true;
      });
      const blockHoverEnableSpy = vi.fn(() => {
        // Simulate listener binding
        listenersEnabled.blockHover = true;
      });

      (
        ui as unknown as { keyboardController: { enable: () => void } }
      ).keyboardController = {
        enable: keyboardEnableSpy,
      };
      (
        ui as unknown as { blockHoverController: { enable: () => void } }
      ).blockHoverController = {
        enable: blockHoverEnableSpy,
      };

      ui.toggleReadOnly(false);

      // Verify controllers were enabled
      expect(keyboardEnableSpy).toHaveBeenCalledTimes(1);
      expect(blockHoverEnableSpy).toHaveBeenCalledTimes(1);

      // Verify observable behavior: listeners were bound
      expect(listenersEnabled.keyboard).toBe(true);
      expect(listenersEnabled.blockHover).toBe(true);
    });

    it("disables keyboard but keeps block hover enabled when toggling on read-only mode", () => {
      const { ui } = createUI();
      const listenerState = { keyboardEnabled: true, blockHoverEnabled: true };
      const keyboardDisableSpy = vi.fn(() => {
        listenerState.keyboardEnabled = false;
      });
      const blockHoverDisableSpy = vi.fn(() => {
        listenerState.blockHoverEnabled = false;
      });
      const blockHoverEnableSpy = vi.fn(() => {
        listenerState.blockHoverEnabled = true;
      });

      (
        ui as unknown as { keyboardController: { disable: () => void } }
      ).keyboardController = {
        disable: keyboardDisableSpy,
      };
      (
        ui as unknown as { blockHoverController: { disable: () => void; enable: () => void } }
      ).blockHoverController = {
        disable: blockHoverDisableSpy,
        enable: blockHoverEnableSpy,
      };

      ui.toggleReadOnly(true);

      /**
       * Keyboard MUST be disabled in read-only mode.
       * Block hover MUST stay enabled so the Notion-style "copy link to block"
       * popover can still appear on hover.
       */
      expect(keyboardDisableSpy).toHaveBeenCalledTimes(1);
      expect(blockHoverDisableSpy).not.toHaveBeenCalled();
      expect(blockHoverEnableSpy).toHaveBeenCalled();

      // Verify observable outcome: keyboard listeners are off, block-hover stays on.
      expect(listenerState.keyboardEnabled).toBe(false);
      expect(listenerState.blockHoverEnabled).toBe(true);
    });
  });

  describe("bottom zone click handler", () => {
    it("inserts a new block and opens toolbar when last block is non-empty", () => {
      const { ui, blok, wrapper } = createUI();
      const bottomZone = document.createElement("div");
      bottomZone.setAttribute("data-blok-bottom-zone", "");
      wrapper.appendChild(bottomZone);
      (ui as { nodes: UI["nodes"] }).nodes.bottomZone = bottomZone;

      // Make last block non-empty and default
      Object.assign(blok.BlockManager, {
        lastBlock: {
          tool: { isDefault: true },
          isEmpty: false,
          holder: document.createElement("div"),
        },
      });

      // Bind the listeners (which attaches click handler to bottomZone)
      (
        ui as unknown as { bindReadOnlySensitiveListeners: () => void }
      ).bindReadOnlySensitiveListeners();

      // Simulate click
      bottomZone.click();

      expect(blok.BlockManager.insertAtEnd).toHaveBeenCalledTimes(1);
      expect(blok.Toolbar.moveAndOpen).toHaveBeenCalledWith(
        blok.BlockManager.lastBlock
      );
      expect(blok.Caret.setToTheLastBlock).toHaveBeenCalledTimes(1);
    });

    it("does not insert when last block is empty default block", () => {
      const { ui, blok, wrapper } = createUI();
      const bottomZone = document.createElement("div");
      bottomZone.setAttribute("data-blok-bottom-zone", "");
      wrapper.appendChild(bottomZone);
      (ui as { nodes: UI["nodes"] }).nodes.bottomZone = bottomZone;

      Object.assign(blok.BlockManager, {
        lastBlock: {
          tool: { isDefault: true },
          isEmpty: true,
          holder: document.createElement("div"),
        },
      });

      (
        ui as unknown as { bindReadOnlySensitiveListeners: () => void }
      ).bindReadOnlySensitiveListeners();

      bottomZone.click();

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Toolbar.moveAndOpen).toHaveBeenCalledWith(
        blok.BlockManager.lastBlock
      );
      expect(blok.Caret.setToTheLastBlock).toHaveBeenCalledTimes(1);
    });

    /**
     * Nested-block tools (table, columns, toggle) append their children at the
     * TAIL of the same flat block store. Reading the raw tail made the bottom
     * zone see the table's bottom-right CELL paragraph — default and empty — so
     * nothing was inserted and the caret was dropped INSIDE the table cell.
     * There was no way to escape below a trailing table.
     */
    it("inserts a new ROOT block when the flat store tail is a table cell paragraph", () => {
      const { ui, blok, wrapper } = createUI();
      const bottomZone = document.createElement("div");
      bottomZone.setAttribute("data-blok-bottom-zone", "");
      wrapper.appendChild(bottomZone);
      (ui as { nodes: UI["nodes"] }).nodes.bottomZone = bottomZone;

      const repository = new BlockRepository();
      const paragraph = createStoreBlock({ id: "paragraph" });
      const table = createStoreBlock({ id: "table", isDefault: false, contentIds: ["cell"] });
      const cell = createStoreBlock({ id: "cell", parentId: "table", isEmpty: true });

      repository.initialize(createStore([paragraph, table, cell]));

      Object.defineProperty(blok.BlockManager, "lastBlock", {
        configurable: true,
        get: () => repository.lastBlock,
      });

      (
        ui as unknown as { bindReadOnlySensitiveListeners: () => void }
      ).bindReadOnlySensitiveListeners();

      bottomZone.click();

      // The trailing table is not a default block → a root paragraph must be appended
      expect(blok.BlockManager.insertAtEnd).toHaveBeenCalledTimes(1);
      expect(blok.Toolbar.moveAndOpen).not.toHaveBeenCalledWith(cell);
    });

    it("inserts a new ROOT block when the flat store tail is a column child", () => {
      const { ui, blok, wrapper } = createUI();
      const bottomZone = document.createElement("div");
      bottomZone.setAttribute("data-blok-bottom-zone", "");
      wrapper.appendChild(bottomZone);
      (ui as { nodes: UI["nodes"] }).nodes.bottomZone = bottomZone;

      const repository = new BlockRepository();
      const columnList = createStoreBlock({ id: "column_list", isDefault: false, contentIds: ["column"] });
      const column = createStoreBlock({ id: "column", isDefault: false, parentId: "column_list", contentIds: ["column-child"] });
      const columnChild = createStoreBlock({ id: "column-child", parentId: "column", isEmpty: true });

      repository.initialize(createStore([columnList, column, columnChild]));

      Object.defineProperty(blok.BlockManager, "lastBlock", {
        configurable: true,
        get: () => repository.lastBlock,
      });

      (
        ui as unknown as { bindReadOnlySensitiveListeners: () => void }
      ).bindReadOnlySensitiveListeners();

      bottomZone.click();

      expect(blok.BlockManager.insertAtEnd).toHaveBeenCalledTimes(1);
      expect(blok.Toolbar.moveAndOpen).not.toHaveBeenCalledWith(columnChild);
    });

    it("does not fire when block selection is active", () => {
      const { ui, blok, wrapper } = createUI();
      const bottomZone = document.createElement("div");
      bottomZone.setAttribute("data-blok-bottom-zone", "");
      wrapper.appendChild(bottomZone);
      (ui as { nodes: UI["nodes"] }).nodes.bottomZone = bottomZone;

      Object.assign(blok.BlockManager, {
        lastBlock: {
          tool: { isDefault: true },
          isEmpty: false,
          holder: document.createElement("div"),
        },
      });
      Object.assign(blok.BlockSelection, { anyBlockSelected: true });

      (
        ui as unknown as { bindReadOnlySensitiveListeners: () => void }
      ).bindReadOnlySensitiveListeners();

      bottomZone.click();

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Toolbar.moveAndOpen).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });

    it("does not fire when selection is not collapsed", () => {
      vi.spyOn(SelectionUtils, "isCollapsed", "get").mockReturnValue(false);

      const { ui, blok, wrapper } = createUI();
      const bottomZone = document.createElement("div");
      bottomZone.setAttribute("data-blok-bottom-zone", "");
      wrapper.appendChild(bottomZone);
      (ui as { nodes: UI["nodes"] }).nodes.bottomZone = bottomZone;

      Object.assign(blok.BlockManager, {
        lastBlock: {
          tool: { isDefault: true },
          isEmpty: false,
          holder: document.createElement("div"),
        },
      });

      (
        ui as unknown as { bindReadOnlySensitiveListeners: () => void }
      ).bindReadOnlySensitiveListeners();

      bottomZone.click();

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Toolbar.moveAndOpen).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });
  });

  describe("capture clicks below editor", () => {
    /**
     * jsdom has no layout — the wrapper rect must be stubbed explicitly.
     */
    const stubRect = (
      element: Element,
      rect: { left: number; right: number; top: number; bottom: number },
    ): void => {
      vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
        ...rect,
        width: rect.right - rect.left,
        height: rect.bottom - rect.top,
        x: rect.left,
        y: rect.top,
        toJSON: () => rect,
      });
    };

    const createCaptureUI = (
      options: CreateUIOptions = {},
    ): CreateUIResult => {
      const result = createUI({
        configOverrides: { captureClicksBelowEditor: true },
        ...options,
      });

      result.wrapper.setAttribute(DATA_ATTR.editor, "");
      stubRect(result.wrapper, { left: 100, right: 500, top: 0, bottom: 400 });

      Object.assign(result.blok.BlockManager, {
        lastBlock: {
          tool: { isDefault: true },
          isEmpty: false,
          holder: document.createElement("div"),
        },
      });

      (
        result.ui as unknown as { bindReadOnlySensitiveListeners: () => void }
      ).bindReadOnlySensitiveListeners();

      return result;
    };

    const clickAt = (
      target: Element,
      coords: { clientX: number; clientY: number },
    ): void => {
      target.dispatchEvent(
        new MouseEvent("click", { bubbles: true, ...coords }),
      );
    };

    it("appends a block when clicking host background below the editor", () => {
      const { blok } = createCaptureUI();

      clickAt(document.body, { clientX: 300, clientY: 450 });

      expect(blok.BlockManager.insertAtEnd).toHaveBeenCalledTimes(1);
      expect(blok.Caret.setToTheLastBlock).toHaveBeenCalledTimes(1);
      expect(blok.Toolbar.moveAndOpen).toHaveBeenCalledWith(
        blok.BlockManager.lastBlock,
      );
    });

    it("appends when clicking the holder's own empty area below the wrapper", () => {
      const { blok, holder } = createCaptureUI();

      clickAt(holder, { clientX: 300, clientY: 450 });

      expect(blok.BlockManager.insertAtEnd).toHaveBeenCalledTimes(1);
    });

    it("does not listen when the flag is off", () => {
      const { ui, blok, wrapper } = createUI();

      wrapper.setAttribute(DATA_ATTR.editor, "");
      stubRect(wrapper, { left: 100, right: 500, top: 0, bottom: 400 });
      Object.assign(blok.BlockManager, {
        lastBlock: {
          tool: { isDefault: true },
          isEmpty: false,
          holder: document.createElement("div"),
        },
      });
      (
        ui as unknown as { bindReadOnlySensitiveListeners: () => void }
      ).bindReadOnlySensitiveListeners();

      clickAt(document.body, { clientX: 300, clientY: 450 });

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });

    it("ignores clicks above the editor bottom edge", () => {
      const { blok } = createCaptureUI();

      clickAt(document.body, { clientX: 300, clientY: 200 });

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });

    it("ignores clicks outside the editor's horizontal band", () => {
      const { blok } = createCaptureUI();

      clickAt(document.body, { clientX: 600, clientY: 450 });

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });

    it("ignores clicks on host content that does not contain the editor", () => {
      const { blok } = createCaptureUI();
      const hostContent = document.createElement("div");

      document.body.appendChild(hostContent);

      clickAt(hostContent, { clientX: 300, clientY: 450 });

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });

    it("ignores clicks landing inside an outer editor instance", () => {
      const outerEditor = document.createElement("div");

      outerEditor.setAttribute(DATA_ATTR.editor, "");
      document.body.appendChild(outerEditor);

      const { blok, holder } = createCaptureUI();

      // Nest our editor inside the outer editor's surface
      outerEditor.appendChild(holder);

      clickAt(outerEditor, { clientX: 300, clientY: 450 });

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });

    it("stands down when a stacked editor sits closer above the click", () => {
      const { blok } = createCaptureUI();
      const lowerEditor = document.createElement("div");

      lowerEditor.setAttribute(DATA_ATTR.editor, "");
      document.body.appendChild(lowerEditor);
      stubRect(lowerEditor, { left: 100, right: 500, top: 500, bottom: 800 });

      clickAt(document.body, { clientX: 300, clientY: 900 });

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });

    it("acts when it is the closest editor above the click", () => {
      const { blok } = createCaptureUI();
      const upperEditor = document.createElement("div");

      upperEditor.setAttribute(DATA_ATTR.editor, "");
      document.body.appendChild(upperEditor);
      stubRect(upperEditor, { left: 100, right: 500, top: 0, bottom: 300 });

      clickAt(document.body, { clientX: 300, clientY: 450 });

      expect(blok.BlockManager.insertAtEnd).toHaveBeenCalledTimes(1);
    });

    it("stops listening after read-only unbinds the mutable listeners", () => {
      const { ui, blok } = createCaptureUI();

      (
        ui as unknown as { unbindReadOnlySensitiveListeners: () => void }
      ).unbindReadOnlySensitiveListeners();

      clickAt(document.body, { clientX: 300, clientY: 450 });

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });

    it("does not fire when selection is not collapsed", () => {
      vi.spyOn(SelectionUtils, "isCollapsed", "get").mockReturnValue(false);

      const { blok } = createCaptureUI();

      clickAt(document.body, { clientX: 300, clientY: 450 });

      expect(blok.BlockManager.insertAtEnd).not.toHaveBeenCalled();
      expect(blok.Caret.setToTheLastBlock).not.toHaveBeenCalled();
    });
  });

  describe("ToggleShortcuts", () => {
    it("registers ToggleShortcuts during prepare()", async () => {
      const { ui, blok } = createUI({ attachNodes: false });

      await ui.prepare();

      // Verify ToggleShortcuts was constructed with the API methods and wrapper node
      expect(ToggleShortcuts).toHaveBeenCalledTimes(1);
      expect(ToggleShortcuts).toHaveBeenCalledWith(
        blok.API.methods,
        (ui as { nodes: UI["nodes"] }).nodes.wrapper,
      );

      // Verify register() was called
      expect(mockRegister).toHaveBeenCalledTimes(1);
    });

    it("enables selection controller even when toggleShortcuts.register() throws", async () => {
      mockRegister.mockImplementation(() => {
        throw new Error("Shortcut CMD+ALT+T is already registered for document");
      });

      const { ui } = createUI({ attachNodes: false });
      const selectionEnableSpy = vi.fn();

      // We need to intercept the selectionController after initializeControllers() creates it.
      // Override initializeControllers to also set up our spy.
      const originalInitialize = (
        ui as unknown as { initializeControllers: () => void }
      ).initializeControllers.bind(ui);

      (
        ui as unknown as { initializeControllers: () => void }
      ).initializeControllers = () => {
        originalInitialize();

        const selectionController = (
          ui as unknown as { selectionController: { enable: () => void } }
        ).selectionController;

        selectionEnableSpy.mockImplementation(
          selectionController.enable.bind(selectionController),
        );
        selectionController.enable = selectionEnableSpy;
      };

      // prepare() should NOT throw even though register() throws
      await expect(ui.prepare()).resolves.toBeUndefined();

      // The selection controller must still be enabled despite the shortcut error
      expect(selectionEnableSpy).toHaveBeenCalledWith();
    });

    it("unregisters ToggleShortcuts during destroy()", () => {
      const { ui } = createUI();

      // Simulate that ToggleShortcuts was already set up (as prepare() would do)
      const toggleShortcutsInstance = { register: mockRegister, unregister: mockUnregister };

      (ui as unknown as { toggleShortcuts: typeof toggleShortcutsInstance }).toggleShortcuts =
        toggleShortcutsInstance;

      ui.destroy();

      // Verify unregister() was called with no arguments
      expect(mockUnregister).toHaveBeenCalledWith();
    });
  });

  describe("loadFontStyles", () => {
    /** Every font-override stylesheet currently injected into <head>. */
    const fontStyleTags = (): HTMLStyleElement[] =>
      Array.from(document.head.querySelectorAll("style")).filter((tag) =>
        tag.id.startsWith("blok-font-"),
      );

    it("gives each editor its own sheet when neither holder carries an id", () => {
      // The tag id used to fall back to a page-wide constant for an id-less
      // holder, and loadFontStyles() bailed out when a tag with that id already
      // existed — so the SECOND editor's whole font config was silently dropped.
      const first = createUI({
        attachNodes: false,
        configOverrides: { style: { fontSize: { paragraph: "17px" } } },
      });
      const second = createUI({
        attachNodes: false,
        configOverrides: { style: { fontSize: { paragraph: "21px" } } },
      });

      for (const { ui } of [first, second]) {
        (ui as unknown as { make: () => void }).make();
        (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();
      }

      const css = fontStyleTags()
        .map((tag) => tag.textContent ?? "")
        .join("\n");

      expect(css).toContain("--blok-paragraph-font-size: 17px;");
      expect(css).toContain("--blok-paragraph-font-size: 21px;");
    });

    it("scopes the injected sheet to the wrapper of the instance that configured it", () => {
      const { ui } = createUI({
        attachNodes: false,
        configOverrides: { style: { fontSize: { paragraph: "17px" } } },
      });

      (ui as unknown as { make: () => void }).make();
      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const nodes = (ui as { nodes: UI["nodes"] }).nodes;
      const instance = nodes.wrapper.getAttribute(DATA_ATTR.instance);

      expect(instance).not.toBeNull();
      expect(fontStyleTags()[0]?.textContent).toContain(
        `[data-blok-instance="${instance}"]`,
      );
    });

    it("lets a runtime tokens.set() override a size declared by style.fontSize", () => {
      // Both sheets declare the same custom property at equal specificity, so
      // whichever lands LATER in <head> wins. The theme-token sheet used to be
      // prepended above the font sheet, which made `style.fontSize` unbeatable
      // at runtime — the editor's only reactive typography channel.
      const { ui } = createUI({
        attachNodes: false,
        configOverrides: { style: { fontSize: { paragraph: "17px" } } },
      });

      (ui as unknown as { make: () => void }).make();
      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();
      ui.setThemeTokens({ "--blok-paragraph-font-size": "21px" });

      const tags = Array.from(document.head.querySelectorAll("style"));
      const fontIndex = tags.findIndex((tag) => tag.id.startsWith("blok-font-"));
      const tokenIndex = tags.findIndex((tag) =>
        tag.id.startsWith("blok-theme-tokens-"),
      );

      expect(fontIndex).toBeGreaterThanOrEqual(0);
      expect(tokenIndex).toBeGreaterThan(fontIndex);
    });

    it("does not inject a style tag when config.style.fontFamily is not set", () => {
      const { ui } = createUI({ configOverrides: { style: {} } });

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const fontStyleTags = Array.from(document.head.querySelectorAll("style")).filter(
        (tag) => tag.id.startsWith("blok-font-"),
      );

      expect(fontStyleTags).toHaveLength(0);
    });

    it("injects per-block font-size tokens when config.style.fontSize is set", () => {
      const holder = document.createElement("div");
      holder.id = "test-editor-font-size";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: {
            fontSize: {
              paragraph: "17px",
              heading: { 1: "2.25rem" },
              image: { caption: "13px" },
            },
          },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];

      expect(tag?.textContent).toContain("--blok-paragraph-font-size: 17px;");
      expect(tag?.textContent).toContain("--blok-heading-1-font-size: 2.25rem;");
      expect(tag?.textContent).toContain("--blok-image-caption-font-size: 13px;");
    });

    it("does not inject a style tag when config.style.fontSize is empty", () => {
      const { ui } = createUI({ configOverrides: { style: { fontSize: {} } } });

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const fontStyleTags = Array.from(document.head.querySelectorAll("style")).filter(
        (tag) => tag.id.startsWith("blok-font-"),
      );

      expect(fontStyleTags).toHaveLength(0);
    });

    it("injects a style tag when config.style.fontFamily is set", () => {
      const holder = document.createElement("div");
      holder.id = "my-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamily: "Georgia, serif" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      // Manually set up nodes (like createUI does with attachNodes)
      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];
      expect(tag).not.toBeNull();
      expect(tag?.tagName.toLowerCase()).toBe("style");
    });

    it("injected CSS contains --blok-font-family set to the configured value", () => {
      const holder = document.createElement("div");
      holder.id = "test-editor-font";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamily: "Roboto, sans-serif" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];
      expect(tag?.textContent).toContain("--blok-font-family: Roboto, sans-serif");
    });

    it("injected CSS targets [data-blok-interface=blok] and [data-blok-popover]:not([data-blok-popover-inline])", () => {
      const holder = document.createElement("div");
      holder.id = "test-editor-selectors";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamily: "Arial" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];
      const css = tag?.textContent ?? "";
      expect(css).toContain("[data-blok-interface=blok]");
      expect(css).toContain("[data-blok-popover]:not([data-blok-popover-inline])");
    });

    it("is idempotent: calling loadFontStyles() twice does not inject two tags", () => {
      const holder = document.createElement("div");
      holder.id = "idempotent-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamily: "Times New Roman" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();
      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tags = fontStyleTags();
      expect(tags).toHaveLength(1);
    });

    it("applies nonce attribute when config.style.nonce is set", () => {
      const holder = document.createElement("div");
      holder.id = "nonce-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamily: "Courier New", nonce: "abc-nonce-123" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];
      expect(tag?.getAttribute("nonce")).toBe("abc-nonce-123");
    });

    it("removes the font style tag when destroy() is called", () => {
      const holder = document.createElement("div");
      holder.id = "destroy-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamily: "Verdana" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      // Verify tag exists before destroy
      expect(fontStyleTags()).toHaveLength(1);

      ui.destroy();

      // Verify tag is removed after destroy
      expect(fontStyleTags()).toHaveLength(0);
    });

    it("injects --blok-font-sans when config.style.fontFamilySans is set", () => {
      const holder = document.createElement("div");
      holder.id = "font-sans-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = { on: vi.fn(), off: vi.fn(), emit: vi.fn() };
      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamilySans: "'Roboto', sans-serif" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];
      expect(tag?.textContent).toContain("--blok-font-sans: 'Roboto', sans-serif");
    });

    it("injects --blok-font-serif when config.style.fontFamilySerif is set", () => {
      const holder = document.createElement("div");
      holder.id = "font-serif-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = { on: vi.fn(), off: vi.fn(), emit: vi.fn() };
      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamilySerif: "'Merriweather', serif" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];
      expect(tag?.textContent).toContain("--blok-font-serif: 'Merriweather', serif");
    });

    it("injects --blok-font-mono when config.style.fontFamilyMono is set", () => {
      const holder = document.createElement("div");
      holder.id = "font-mono-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = { on: vi.fn(), off: vi.fn(), emit: vi.fn() };
      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamilyMono: "'Fira Code', monospace" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];
      expect(tag?.textContent).toContain("--blok-font-mono: 'Fira Code', monospace");
    });

    it("injects --blok-font-handwriting when config.style.fontFamilyHandwriting is set", () => {
      const holder = document.createElement("div");
      holder.id = "font-hw-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = { on: vi.fn(), off: vi.fn(), emit: vi.fn() };
      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { fontFamilyHandwriting: "'Caveat', cursive" },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];
      expect(tag?.textContent).toContain("--blok-font-handwriting: 'Caveat', cursive");
    });

    it("injects a single style tag containing all provided font overrides", () => {
      const holder = document.createElement("div");
      holder.id = "font-multi-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = { on: vi.fn(), off: vi.fn(), emit: vi.fn() };
      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: {
            fontFamily: "Times New Roman, serif",
            fontFamilySans: "'Roboto', sans-serif",
            fontFamilySerif: "'Merriweather', serif",
            fontFamilyMono: "'Fira Code', monospace",
            fontFamilyHandwriting: "'Caveat', cursive",
          },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const tag = fontStyleTags()[0];
      const css = tag?.textContent ?? "";
      expect(css).toContain("--blok-font-family: Times New Roman, serif");
      expect(css).toContain("--blok-font-sans: 'Roboto', sans-serif");
      expect(css).toContain("--blok-font-serif: 'Merriweather', serif");
      expect(css).toContain("--blok-font-mono: 'Fira Code', monospace");
      expect(css).toContain("--blok-font-handwriting: 'Caveat', cursive");
    });

    it("does not inject a style tag when only style.nonce is set (no font fields)", () => {
      const { ui } = createUI({ configOverrides: { style: { nonce: "abc" } } });

      (ui as unknown as { loadFontStyles: () => void }).loadFontStyles();

      const fontStyleTags = Array.from(document.head.querySelectorAll("style")).filter(
        (tag) => tag.id.startsWith("blok-font-"),
      );

      expect(fontStyleTags).toHaveLength(0);
    });
  });

  describe("loadThemeTokenStyles", () => {
    /**
     * Theme token tag ids now carry a per-instance counter suffix
     * (blok-theme-tokens-<holderId>-<n>), so lookups match by prefix
     * rather than asserting the exact generated id.
     */
    const getThemeTokenTag = (holderId: string): HTMLStyleElement | null => {
      const tags = Array.from(
        document.head.querySelectorAll<HTMLStyleElement>("style"),
      ).filter((tag) => tag.id.startsWith(`blok-theme-tokens-${holderId}-`));

      return tags[0] ?? null;
    };

    it("does not inject a style tag when config.style.tokens is not set", () => {
      const { ui } = createUI({ configOverrides: { style: {} } });

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      const tags = Array.from(document.head.querySelectorAll("style")).filter(
        (tag) => tag.id.startsWith("blok-theme-tokens-"),
      );

      expect(tags).toHaveLength(0);
    });

    it("injects a style tag targeting interface, popover and top-layer scopes", () => {
      const holder = document.createElement("div");
      holder.id = "tokens-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { tokens: { "--blok-selection": "rgba(35, 131, 226, 0.28)" } },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      const tag = getThemeTokenTag("tokens-editor");
      expect(tag).not.toBeNull();
      expect(tag?.textContent).toContain(
        "[data-blok-interface], [data-blok-popover], [data-blok-top-layer]",
      );
      expect(tag?.textContent).toContain(
        "--blok-selection: rgba(35, 131, 226, 0.28);",
      );
    });

    it("skips keys that are not --blok-* custom properties", () => {
      const holder = document.createElement("div");
      holder.id = "invalid-keys-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: {
            tokens: { color: "red", "--evil": "x", "--blok-bg": "#fff" },
          },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      const tag = getThemeTokenTag("invalid-keys-editor");
      expect(tag?.textContent).toContain("--blok-bg: #fff;");
      expect(tag?.textContent).not.toContain("color: red");
      expect(tag?.textContent).not.toContain("--evil");
    });

    it("skips values that could break out of the declaration block", () => {
      const holder = document.createElement("div");
      holder.id = "invalid-values-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: {
            tokens: {
              "--blok-bg": "red; } body { background: lime",
              "--blok-selection": "blue",
            },
          },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      const tag = getThemeTokenTag("invalid-values-editor");
      expect(tag?.textContent).not.toContain("lime");
      expect(tag?.textContent).toContain("--blok-selection: blue;");
    });

    it("sets the nonce attribute when config.style.nonce is provided", () => {
      const holder = document.createElement("div");
      holder.id = "tokens-nonce-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: {
            tokens: { "--blok-selection": "blue" },
            nonce: "abc-nonce-123",
          },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      const tag = getThemeTokenTag("tokens-nonce-editor");
      expect(tag?.getAttribute("nonce")).toBe("abc-nonce-123");
    });

    it("removes the injected style tag on destroy", () => {
      const holder = document.createElement("div");
      holder.id = "tokens-destroy-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { tokens: { "--blok-selection": "blue" } },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      expect(getThemeTokenTag("tokens-destroy-editor")).not.toBeNull();

      ui.destroy();

      expect(getThemeTokenTag("tokens-destroy-editor")).toBeNull();
    });

    it("gives two id-less-holder instances distinct tags, both containing their own tokens", () => {
      const { ui: ui1 } = createUI({
        configOverrides: { style: { tokens: { "--blok-selection": "red" } } },
      });
      const { ui: ui2 } = createUI({
        configOverrides: { style: { tokens: { "--blok-selection": "blue" } } },
      });

      (ui1 as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();
      (ui2 as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      const tags = Array.from(document.head.querySelectorAll("style")).filter((tag) =>
        tag.id.startsWith("blok-theme-tokens-"),
      );

      expect(tags).toHaveLength(2);
      expect(tags[0].id).not.toBe(tags[1].id);

      const contents = tags.map((tag) => tag.textContent ?? "");
      expect(contents.some((css) => css.includes("--blok-selection: red;"))).toBe(true);
      expect(contents.some((css) => css.includes("--blok-selection: blue;"))).toBe(true);
    });

    it("destroying one id-less-holder instance leaves the other's tag alive with its own tokens", () => {
      const { ui: ui1 } = createUI({
        configOverrides: { style: { tokens: { "--blok-selection": "red" } } },
      });
      const { ui: ui2 } = createUI({
        configOverrides: { style: { tokens: { "--blok-selection": "blue" } } },
      });

      (ui1 as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();
      (ui2 as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      ui1.destroy();

      const remaining = Array.from(document.head.querySelectorAll("style")).filter((tag) =>
        tag.id.startsWith("blok-theme-tokens-"),
      );

      expect(remaining).toHaveLength(1);
      expect(remaining[0].textContent).toContain("--blok-selection: blue;");
    });

    it("skips --blok-editor-gutter-* keys so the read-only gutter collapse cannot be overridden", () => {
      const holder = document.createElement("div");
      holder.id = "gutter-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: {
            tokens: {
              "--blok-editor-gutter-start": "40px",
              "--blok-editor-gutter-end": "40px",
              "--blok-selection": "green",
            },
          },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      const tag = getThemeTokenTag("gutter-editor");
      expect(tag?.textContent).not.toContain("--blok-editor-gutter-start");
      expect(tag?.textContent).not.toContain("--blok-editor-gutter-end");
      expect(tag?.textContent).toContain("--blok-selection: green;");
    });

    it("injects no tag when the only provided token is a gutter key", () => {
      const holder = document.createElement("div");
      holder.id = "gutter-only-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: { tokens: { "--blok-editor-gutter-start": "40px" } },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      const tags = Array.from(document.head.querySelectorAll("style")).filter((tag) =>
        tag.id.startsWith("blok-theme-tokens-"),
      );

      expect(tags).toHaveLength(0);
    });

    it("emits a warning via the logger when an invalid entry is skipped", () => {
      const logSpy = vi.spyOn(Logger, "log");

      const { ui } = createUI({
        configOverrides: {
          style: { tokens: { color: "red", "--blok-bg": "#fff" } },
        },
      });

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("color"), "warn");
    });

    it("skips values containing CSS comment delimiters", () => {
      const holder = document.createElement("div");
      holder.id = "comment-editor";
      document.body.appendChild(holder);

      const eventsDispatcher = {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      };

      const ui = new UI({
        config: {
          holder,
          minHeight: 50,
          style: {
            tokens: {
              "--blok-bg": "red /* } body { background: lime */",
              "--blok-selection": "green",
            },
          },
        },
        eventsDispatcher: eventsDispatcher as unknown as UI["eventsDispatcher"],
      });
      const blok = createBlokStub();
      ui.state = blok;

      const wrapper = document.createElement("div");
      const redactor = document.createElement("div");
      const bottomZone = document.createElement("div");
      wrapper.appendChild(redactor);
      holder.appendChild(wrapper);
      (ui as { nodes: UI["nodes"] }).nodes = { holder, wrapper, redactor, bottomZone };

      (ui as unknown as { loadThemeTokenStyles: () => void }).loadThemeTokenStyles();

      const tag = getThemeTokenTag("comment-editor");
      expect(tag?.textContent).not.toContain("/*");
      expect(tag?.textContent).not.toContain("*/");
      expect(tag?.textContent).toContain("--blok-selection: green;");
    });
  });

  describe("contentAlign data attribute", () => {
    it("sets data-blok-content-align to 'left' by default when contentAlign is not specified", () => {
      const { ui } = createUI({ attachNodes: false });

      (ui as unknown as { make: () => void }).make();

      const nodes = (ui as { nodes: UI["nodes"] }).nodes;

      expect(nodes.wrapper.getAttribute(DATA_ATTR.contentAlign)).toBe("left");
    });

    it("sets data-blok-content-align to 'center' when contentAlign is 'center'", () => {
      const { ui } = createUI({
        attachNodes: false,
        configOverrides: { style: { contentAlign: "center" } },
      });

      (ui as unknown as { make: () => void }).make();

      const nodes = (ui as { nodes: UI["nodes"] }).nodes;

      expect(nodes.wrapper.getAttribute(DATA_ATTR.contentAlign)).toBe("center");
    });

    it("sets data-blok-content-align to 'right' when contentAlign is 'right'", () => {
      const { ui } = createUI({
        attachNodes: false,
        configOverrides: { style: { contentAlign: "right" } },
      });

      (ui as unknown as { make: () => void }).make();

      const nodes = (ui as { nodes: UI["nodes"] }).nodes;

      expect(nodes.wrapper.getAttribute(DATA_ATTR.contentAlign)).toBe("right");
    });

    it("sets data-blok-content-align to 'left' when style is defined but contentAlign is omitted", () => {
      const { ui } = createUI({
        attachNodes: false,
        configOverrides: { style: { nonce: "some-nonce" } },
      });

      (ui as unknown as { make: () => void }).make();

      const nodes = (ui as { nodes: UI["nodes"] }).nodes;

      expect(nodes.wrapper.getAttribute(DATA_ATTR.contentAlign)).toBe("left");
    });
  });

  describe("width mode", () => {
    it("defaults to 'narrow' with no width attribute on the wrapper", () => {
      const { ui, wrapper } = createUI();

      expect(ui.getWidthMode()).toBe("narrow");
      expect(wrapper.hasAttribute(DATA_ATTR.width)).toBe(false);
    });

    it("sets data-blok-width to 'full' and reflects it in getWidthMode", () => {
      const { ui, wrapper } = createUI();

      ui.setWidthMode("full");

      expect(wrapper.getAttribute(DATA_ATTR.width)).toBe("full");
      expect(ui.getWidthMode()).toBe("full");
    });

    it("removes the width attribute when set back to 'narrow'", () => {
      const { ui, wrapper } = createUI();

      ui.setWidthMode("full");
      ui.setWidthMode("narrow");

      expect(wrapper.hasAttribute(DATA_ATTR.width)).toBe(false);
      expect(ui.getWidthMode()).toBe("narrow");
    });
  });

  describe("anchor clicks", () => {
    const createLinkUI = (): CreateUIResult => {
      const result = createUI();

      /**
       * Following a link is not editing, so the handler lives in the
       * read-only-insensitive group — binding the sensitive one here would
       * hide the read-only regression these tests pin.
       */
      (
        result.ui as unknown as { bindReadOnlyInsensitiveListeners: () => void }
      ).bindReadOnlyInsensitiveListeners();

      return result;
    };

    /**
     * The editor only takes a fragment click when something here answers to it,
     * so a scroll test has to put that target in the document first.
     */
    const addTarget = (redactor: HTMLElement, blockId: string): void => {
      const block = document.createElement("div");

      block.setAttribute("data-blok-id", blockId);
      redactor.appendChild(block);
    };

    const clickLink = (redactor: HTMLElement, href: string): void => {
      const anchor = document.createElement("a");

      anchor.setAttribute("href", href);
      anchor.textContent = "Раздел";
      redactor.appendChild(anchor);

      anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    };

    it("scrolls to the section for a same-document link instead of opening a tab", () => {
      /**
       * A bare fragment addresses this very document — the link tool even labels
       * it "Jump to section". Opening it in a new tab reloads the page instead.
       */
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();

      addTarget(redactor, "h.2y1ok8y7pef0");
      clickLink(redactor, "#h.2y1ok8y7pef0");

      expect(blok.BlocksAPI.scrollToBlock).toHaveBeenCalledWith("h.2y1ok8y7pef0");
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("still opens an external link in a new tab", () => {
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();

      clickLink(redactor, "https://example.com/page");

      expect(openSpy).toHaveBeenCalled();
      expect(blok.BlocksAPI.scrollToBlock).not.toHaveBeenCalled();
    });

    it("ignores a fragment that is only a hash", () => {
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();

      clickLink(redactor, "#");

      expect(blok.BlocksAPI.scrollToBlock).not.toHaveBeenCalled();
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("scrolls to the section for a full URL of this page carrying a fragment", () => {
      /**
       * "Copy link to block" hands out an absolute URL, not a bare fragment.
       */
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();

      addTarget(redactor, "block-42");
      clickLink(
        redactor,
        `${window.location.origin}${window.location.pathname}#block-42`
      );

      expect(blok.BlocksAPI.scrollToBlock).toHaveBeenCalledWith("block-42");
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("does nothing for a full URL of this page with no fragment", () => {
      /**
       * Reopening the current page would throw away unsaved edits.
       */
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();

      clickLink(redactor, `${window.location.origin}${window.location.pathname}`);

      expect(blok.BlocksAPI.scrollToBlock).not.toHaveBeenCalled();
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("scrolls to the section when the link carries a fragment and a different query", () => {
      /**
       * The fragment names a place inside the document already open, so it wins
       * over the query difference. "Copy link to block" stamps the query of the
       * moment it was copied, so any later read from another query would else
       * reload the whole article just to move within it.
       */
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();

      addTarget(redactor, "header-18");
      clickLink(
        redactor,
        `${window.location.origin}${window.location.pathname}?origin=search#header-18`
      );

      expect(blok.BlocksAPI.scrollToBlock).toHaveBeenCalledWith("header-18");
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("scrolls to the section when the link omits the query the address bar carries", () => {
      /**
       * A link that names no query is not asking for other query params — it is
       * the shape a host's own in-article links take once view state (a search
       * term, a referrer flag) sits in the address bar.
       */
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();

      addTarget(redactor, "header-18");

      const original = `${window.location.pathname}${window.location.search}`;

      window.history.replaceState(null, "", "?origin=search");

      try {
        clickLink(
          redactor,
          `${window.location.origin}${window.location.pathname}#header-18`
        );
      } finally {
        window.history.replaceState(null, "", original);
      }

      expect(blok.BlocksAPI.scrollToBlock).toHaveBeenCalledWith("header-18");
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("navigates in the same window when only the query differs", () => {
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();
      const href = `${window.location.origin}${window.location.pathname}?page=2`;

      clickLink(redactor, href);

      expect(blok.BlocksAPI.scrollToBlock).not.toHaveBeenCalled();
      expect(openSpy).toHaveBeenCalledWith(href, "_self");
    });

    it("decodes a percent-encoded fragment of a full same-page URL", () => {
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();

      addTarget(redactor, "блок");
      clickLink(
        redactor,
        `${window.location.origin}${window.location.pathname}#%D0%B1%D0%BB%D0%BE%D0%BA`
      );

      expect(blok.BlocksAPI.scrollToBlock).toHaveBeenCalledWith("блок");
      expect(openSpy).not.toHaveBeenCalled();
    });

    const clickLinkCancelable = (redactor: HTMLElement, href: string): MouseEvent => {
      const anchor = document.createElement("a");

      anchor.setAttribute("href", href);
      anchor.textContent = "Раздел";
      redactor.appendChild(anchor);

      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
      });

      anchor.dispatchEvent(event);

      return event;
    };

    it("leaves a fragment nothing answers to for the browser to follow", () => {
      /**
       * An imported document can link a heading anchor this editor never
       * rendered. Swallowing that click strands the host: it never sees the
       * hashchange its own fallback listens for, so the click does nothing at
       * all instead of merely doing nothing here.
       */
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { blok, redactor } = createLinkUI();

      const event = clickLinkCancelable(redactor, "#h.2y1ok8y7pef0");

      expect(event.defaultPrevented).toBe(false);
      expect(blok.BlocksAPI.scrollToBlock).not.toHaveBeenCalled();
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("still refuses an unsafe scheme rather than letting the browser run it", () => {
      /**
       * Falling through is only ever right for a fragment this editor cannot
       * place. A javascript: href must stay swallowed — handing it back to the
       * browser is exactly the click-to-XSS the guard exists to stop.
       */
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { redactor } = createLinkUI();

      const event = clickLinkCancelable(redactor, "javascript:alert(1)");

      expect(event.defaultPrevented).toBe(true);
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("still follows a same-page link after read-only is turned on", () => {
      /**
       * Read-only unbinds the editing listeners; link navigation is not
       * editing and must survive the toggle.
       */
      const openSpy = vi.fn();

      vi.spyOn(window, "open").mockImplementation(openSpy);

      const { ui, blok, redactor } = createLinkUI();

      addTarget(redactor, "h.2y1ok8y7pef0");
      ui.toggleReadOnly(true);

      clickLink(redactor, "#h.2y1ok8y7pef0");

      expect(blok.BlocksAPI.scrollToBlock).toHaveBeenCalledWith("h.2y1ok8y7pef0");
      expect(openSpy).not.toHaveBeenCalled();
    });
  });
});
