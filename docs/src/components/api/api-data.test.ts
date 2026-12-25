import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import ts from "typescript";
import { API_SECTIONS } from "./api-data";

/** Repo root — docs/src/components/api → up four levels. */
const BLOK_ROOT = resolve(__dirname, "..", "..", "..", "..");
const readSource = (rel: string): string =>
  readFileSync(join(BLOK_ROOT, rel), "utf8");

/**
 * The published surface a consumer can actually reach, resolved by the
 * compiler: every property of a `Blok` instance (so members inherited through
 * the `interface Blok extends Omit<API, 'i18n'>` merge count too), plus the
 * named exports of the package root — some documented members (`DATA_ATTR`,
 * `version`) are root exports rather than instance properties.
 */
let publicSurfaceCache: { instanceMembers: Set<string>; rootExports: Set<string> } | null = null;

const publicSurface = (): { instanceMembers: Set<string>; rootExports: Set<string> } => {
  if (publicSurfaceCache !== null) {
    return publicSurfaceCache;
  }

  const entry = join(BLOK_ROOT, "types", "index.d.ts");
  const program = ts.createProgram([entry], {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  if (source === undefined) {
    throw new Error(`Could not load ${entry}`);
  }

  const moduleSymbol = checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) {
    throw new Error(`${entry} is not a module`);
  }

  const rootExportSymbols = checker.getExportsOfModule(moduleSymbol);
  const blok = rootExportSymbols.find((symbol) => symbol.getName() === "Blok");
  if (blok === undefined) {
    throw new Error("types/index.d.ts does not export Blok");
  }

  publicSurfaceCache = {
    instanceMembers: new Set(
      checker
        .getPropertiesOfType(checker.getDeclaredTypeOfSymbol(blok))
        .map((symbol) => symbol.getName())
    ),
    rootExports: new Set(rootExportSymbols.map((symbol) => symbol.getName())),
  };

  return publicSurfaceCache;
};

const blokInstanceMembers = (): Set<string> => publicSurface().instanceMembers;

/**
 * Building a program over the whole `types/` graph costs a few seconds — more
 * than the suite's 5s default, which made this guard time out at random.
 */
const TYPE_RESOLUTION_TIMEOUT_MS = 30_000;

describe("API_SECTIONS", () => {
  it("should have all defined sections", () => {
    const expectedSectionIds = [
      "quick-start",
      "tutorial",
      "concepts",
      "custom-block-tool",
      "tab-sync",
      "core",
      "config",
      "blocks-api",
      "block-api",
      "caret-api",
      "events-api",
      "history-api",
      "saver-api",
      "selection-api",
      "marks-api",
      "styles-api",
      "toolbar-api",
      "inline-toolbar-api",
      "notifier-api",
      "sanitizer-api",
      "tooltip-api",
      "theme-api",
      "contrast-api",
      "width-api",
      "placeholder-api",
      "title-api",
      "readonly-api",
      "i18n-api",
      "ui-api",
      "listeners-api",
      "view-state-api",
      "agent-api",
      "tools-api",
      "uploader-api",
      "output-data",
      "block-data",
      "blok-editor",
      "use-blocks",
      "use-blok-ready",
      "view-api",
      "embed-safety",
      "dev-override-seam",
      "accessibility",
    ];

    const actualIds = API_SECTIONS.map((s) => s.id);
    expect(actualIds).toEqual(expectedSectionIds);
  });

  it("should have all methods with examples", () => {
    API_SECTIONS.forEach((section) => {
      // Skip quick-start and config sections as they have custom rendering
      if (section.id === "quick-start" || section.id === "config") {
        return;
      }

      section.methods?.forEach((method) => {
        expect(method.example).toBeDefined();
        expect(method.example?.trim().length).toBeGreaterThan(0);
      });
    });
  });

  it("should have meaningful examples for methods", () => {
    const meaningfulExamples = {
      "save()": "await",
      "render(data)": "await",
      "focus(atEnd?)": "editor.focus",
      "clear()": "editor.clear",
      "destroy()": "editor.destroy",
      "blocks.delete(blockId)": "await editor.blocks.delete",
      "blocks.insert(type, data?)": "await editor.blocks.insert",
      "blocks.move(blockId, toIndex)": "await editor.blocks.move",
      "blocks.update(blockId, data)": "await editor.blocks.update",
      "caret.setToBlock(blockIndex, position?)":
        "await editor.caret.setToBlock",
      "caret.setToNextBlock()": "await editor.caret.setToNextBlock",
      "caret.setToPreviousBlock()": "await editor.caret.setToPreviousBlock",
      "on(event, callback)": "editor.on",
      "off(event, callback)": "editor.off",
      "emit(event, data)": "editor.emit",
      "saver.save()": "await editor.saver.save",
      "selection.findParentTag(tagName, class?)":
        "editor.selection.findParentTag",
      "selection.expandToTag(element)": "editor.selection.expandToTag",
      "styles.toggle(style)": "await editor.styles.toggle",
      "toolbar.close()": "editor.toolbar.close",
      "toolbar.open()": "editor.toolbar.open",
      "tools.available": "editor.tools.available",
    };

    API_SECTIONS.forEach((section) => {
      // The adapter surface reuses core method names (clear(), render(data))
      // but runs on the hook's api handle, not the editor instance — its
      // examples are asserted separately in the useBlocks describe below.
      if (section.id === "use-blocks") {
        return;
      }
      section.methods?.forEach((method) => {
        if (
          Object.prototype.hasOwnProperty.call(meaningfulExamples, method.name)
        ) {
          const expectedContent =
            meaningfulExamples[method.name as keyof typeof meaningfulExamples];
          expect(method.example).toContain(expectedContent);
        }
      });
    });
  });

  it("should have proper data structure for all sections", () => {
    API_SECTIONS.forEach((section) => {
      // Required fields
      expect(section.id).toBeDefined();
      expect(section.title).toBeDefined();

      // At least one of methods, properties, or table should exist
      const hasContent = Boolean(
        (section.methods && section.methods.length > 0) ||
        (section.properties && section.properties.length > 0) ||
        (section.table && section.table.length > 0) ||
        section.customType,
      );

      expect(hasContent).toBe(true);
    });
  });

  describe("Styles API", () => {
    it("documents the host customization CSS custom properties", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      // Public --blok-* hooks that let hosts customize layout and chrome
      // without targeting Blok internals via test IDs / data attributes.
      const example = stylesSection!.example ?? "";
      expect(example).toContain("--blok-content-max-width");
      expect(example).toContain("--blok-editor-gutter-start");
      expect(example).toContain("--blok-editor-gutter-end");
      expect(example).toContain("--blok-list-padding-start");
      expect(example).toContain("--blok-checklist-padding-start");
      expect(example).toContain("--blok-list-gap");
      expect(example).toContain("--blok-block-indent-step");
      expect(example).toContain("--blok-text-off-overlay");
      expect(example).toContain("--blok-heading-1-font-size");
      expect(example).toContain("--blok-heading-font-weight");
      expect(example).toContain("--blok-heading-margin-top");
      expect(example).toContain("--blok-heading-margin-bottom");
      expect(example).toContain("--blok-embed-margin-top");
    });

    it("documents the media surface tokens a host can set today", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      // Hosts must set the token that paints the part, not a broad one.
      // The old surface names are gone, so naming them would do nothing.
      const example = stylesSection!.example ?? "";
      expect(example).toContain("--blok-embed-placeholder-fill");

      const description = stylesSection!.description ?? "";
      expect(description).toContain("--blok-embed-placeholder-fill");
      expect(description).toContain("--blok-fill-strong");

      for (const removed of ["--blok-bg-light", "--blok-bg-secondary", "--blok-bg-tertiary", "--blok-border-secondary"]) {
        expect(example).not.toContain(removed);
        expect(description).not.toContain(removed);
      }
    });

    it("documents that palette-backed color tokens are shadowed when set on an ancestor container (runtime-verified against the built bundle)", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const description = stylesSection!.description ?? "";
      expect(description).toContain("ancestor container is shadowed");
    });

    it("documents that injected token stylesheets apply to every Blok instance on the page (runtime-verified against the built bundle)", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const description = stylesSection!.description ?? "";
      expect(description).toContain("all Blok UI on the page");
    });

    it("documents the block wrapper padding tokens for compact read-only rendering", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const example = stylesSection!.example ?? "";
      expect(example).toContain("--blok-block-padding-top");
      expect(example).toContain("--blok-block-padding-bottom");
      expect(example).toContain("--blok-block-padding-inline");

      const description = stylesSection!.description ?? "";
      expect(description).toContain("--blok-block-padding-top");
      // Non-default padding shifts derived geometry (toggle-heading arrow).
      expect(description).toContain("toggle-heading arrow");
    });

    it("documents the column layout hooks (attributes and both tokens)", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      // The columns row, the read-only static-gutter marker and the resizer
      // existed only as internal constants; a host styling a published document
      // had to read Blok's source. --blok-column-min-width is honored by the
      // resizer drag too, which is what makes raising it safe in edit mode.
      const description = stylesSection!.description ?? "";
      expect(description).toContain("data-blok-columns-static-gutter");
      expect(description).toContain("--blok-column-gutter");
      expect(description).toContain("--blok-column-min-width");
    });

    it("documents BLOK_FONT_SIZE_TOKENS as a named root export", () => {
      const core = API_SECTIONS.find((s) => s.id === "core");
      expect(core).toBeDefined();

      // Without the exported map a host scoping typography by CSS hand-copies
      // nine-plus custom property strings, with no compile error on a rename.
      const entry = core!.properties?.find((p) => p.name === "BLOK_FONT_SIZE_TOKENS");
      expect(entry).toBeDefined();
      expect(entry!.description).toContain("style.fontSize");
    });

    it("documents the callout panel inset as its own token, outside block rhythm", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const description = stylesSection!.description ?? "";
      expect(description).toContain("--blok-callout-padding-block");
      // Callouts no longer ride the rhythm tokens, so they must not be listed
      // among the blocks a rhythm override retunes.
      expect(description).not.toContain("5px vertical for callouts");

      const example = stylesSection!.example ?? "";
      expect(example).toContain("--blok-callout-padding-block");
    });

    it("documents the zero-specificity theming, content-max-width authority, and readonly gutter facts", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const description = stylesSection!.description ?? "";
      expect(description).toContain(":where()");
      expect(description).toContain("data-blok-readonly");
      expect(description.toLowerCase()).toContain("width='full'".toLowerCase());
      expect(description).toContain("style.contentAlign");
    });

    it("documents style.tokens as the primary theming method reaching body-mounted popovers", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const description = stylesSection!.description ?? "";
      expect(description).toContain("style.tokens");

      const example = stylesSection!.example ?? "";
      expect(example).toContain("style: {");
      expect(example).toContain("tokens: {");
    });

    it("documents the gutter as an automatic default with an overridable token", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const description = stylesSection!.description ?? "";
      expect(description).toContain("56px");
    });

    it("documents the style.nativeSelection opt-out for Blok's ::selection repaint", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const description = stylesSection!.description ?? "";
      expect(description).toContain("style.nativeSelection");
      expect(description).toContain("data-blok-native-selection");
      expect(description).toContain("--blok-blue-fill-text-selection-overlay");

      const example = stylesSection!.example ?? "";
      expect(example).toContain("nativeSelection: true");
    });

    it("documents high contrast and the hover helpers in the styles guide", () => {
      const description = API_SECTIONS.find((s) => s.id === "styles-api")?.description ?? "";

      expect(description).toContain("data-blok-contrast");
      expect(description).toContain("--blok-hover-dir");
      expect(description).toContain("--blok-hover-mult");
    });

    it("says tabSync settings cover the contrast mode", () => {
      const config = API_SECTIONS.find((s) => s.id === "config");
      const row = config?.table?.find((r) => r.option === "tabSync");

      expect(row?.description).toContain("contrast mode");
    });

    it("documents that style.tokens values are fixed across theme/read-only state and that gutter keys are ignored", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const description = stylesSection!.description ?? "";
      expect(description).toContain("light and dark themes");
      expect(description).toContain("read-only state");
      expect(description).toContain("--blok-editor-gutter-*");
    });

    it("documents the zero-specificity gutter override contract as guaranteed", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      const description = stylesSection!.description ?? "";
      expect(description).toContain("guaranteed, not incidental");
      expect(description).toContain("zero specificity");
      expect(description).toContain("any positive specificity always wins");
    });

    it("documents style.fontSize as the supported way to size text per block and scenario", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      // Before this config existed, font size was reachable only by accident,
      // so hosts targeted Blok's internal class names. The docs must name the
      // config, the token each key writes, and the "omitted keys keep the
      // built-in size" guarantee.
      const description = stylesSection!.description ?? "";
      expect(description).toContain("style.fontSize");
      expect(description).toContain("--blok-paragraph-font-size");
      expect(description).toContain("--blok-heading-1-font-size");

      const example = stylesSection!.example ?? "";
      expect(example).toContain("fontSize: {");
      expect(example).toContain("checklist:");
      expect(example).toContain("comfortable:");
    });

    it("documents that per-tool size settings outrank style.fontSize", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      // A block carrying its own size (paragraph styles.size, list itemSize)
      // renders it as an inline style, so style.fontSize cannot reach it —
      // otherwise hosts read a config-wide size as broken.
      const description = stylesSection!.description ?? "";
      expect(description).toContain("itemSize");
    });

    it("documents that editor.tokens.set() overrides a size declared by style.fontSize, and names the exported token map", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      // The theme-token sheet is now injected directly AFTER the fontSize sheet
      // at equal specificity, so tokens.set() wins — that is the runtime channel
      // for a density/zoom/accessibility toggle. And the token NAMES ship as
      // BLOK_FONT_SIZE_TOKENS, so hosts stop hand-copying the strings.
      const description = stylesSection!.description ?? "";
      expect(description).toContain("editor.tokens.set()");
      expect(description).toContain("BLOK_FONT_SIZE_TOKENS");
    });

    it("documents that the style.fontSize sheet is scoped to its own editor, and that callout text falls back to the paragraph size", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      // The sheet is keyed to the wrapper's data-blok-instance, so a second,
      // unconfigured editor on the same page keeps Blok's built-in sizes. A
      // callout whose own size is unset still follows fontSize.paragraph
      // (callout renders its text as a child block).
      const description = stylesSection!.description ?? "";
      expect(description).toContain("data-blok-instance");
      expect(description).toContain("`fontSize.callout`");
    });

    it("documents which fontSize scenarios the view renderer honors", () => {
      const stylesSection = API_SECTIONS.find((s) => s.id === "styles-api");
      expect(stylesSection).toBeDefined();

      // view.css declares the paragraph/heading/list/checklist/quote/callout/
      // code/toggle tokens only — captions, table cells and bookmark parts are
      // editor-only scenarios.
      const description = stylesSection!.description ?? "";
      expect(description).toContain("view renderer");
    });
  });

  describe("Blocks API", () => {
    it("should have all Blocks API methods documented", () => {
      const blocksSection = API_SECTIONS.find((s) => s.id === "blocks-api");
      expect(blocksSection).toBeDefined();

      const methodNames = blocksSection!.methods!.map((m) => m.name);

      // All methods from Blocks interface should be documented
      const expectedMethods = [
        "blocks.clear()",
        "blocks.render(data)",
        "blocks.renderFromHTML(data)",
        "blocks.delete(index?, setCaret?)",
        "blocks.move(toIndex, fromIndex?)",
        "blocks.getBlockByIndex(index)",
        "blocks.getById(id)",
        "blocks.getCurrentBlockIndex()",
        "blocks.getBlockIndex(blockId)",
        "blocks.getBlockByElement(element)",
        "blocks.getChildren(parentId)",
        "blocks.getBlocksCount()",
        "blocks.insert(type?, data?, config?, index?, needToFocus?, replace?, id?, tunes?, origin?, parentId?)",
        "blocks.insertMany(blocks, index?)",
        "blocks.composeBlockData(toolName)",
        "blocks.update(id, data?, tunes?)",
        "blocks.convert(id, newType, dataOverrides?)",
        "blocks.splitBlock(currentBlockId, currentBlockData, newBlockType, newBlockData, insertIndex)",
      ];

      expectedMethods.forEach((method) => {
        expect(methodNames).toContain(method);
      });
    });

    it("should have examples for all Blocks API methods", () => {
      const blocksSection = API_SECTIONS.find((s) => s.id === "blocks-api");
      expect(blocksSection).toBeDefined();

      blocksSection!.methods!.forEach((method) => {
        expect(method.example).toBeDefined();
        expect(method.example!.trim().length).toBeGreaterThan(0);
        // Should demonstrate actual usage
        expect(method.example).toMatch(/editor\.blocks\./);
      });
    });
  });

  describe("Caret API", () => {
    it("should have all Caret API methods documented", () => {
      const caretSection = API_SECTIONS.find((s) => s.id === "caret-api");
      expect(caretSection).toBeDefined();

      const methodNames = caretSection!.methods!.map((m) => m.name);

      const expectedMethods = [
        "caret.setToFirstBlock(position?, offset?)",
        "caret.setToLastBlock(position?, offset?)",
        "caret.setToPreviousBlock(position?, offset?)",
        "caret.setToNextBlock(position?, offset?)",
        "caret.setToBlock(blockOrIdOrIndex, position?, offset?)",
        "caret.focus(atEnd?)",
        "caret.updateLastCaretAfterPosition()",
      ];

      expectedMethods.forEach((method) => {
        expect(methodNames).toContain(method);
      });
    });

    it("should have examples for all Caret API methods", () => {
      const caretSection = API_SECTIONS.find((s) => s.id === "caret-api");
      expect(caretSection).toBeDefined();

      caretSection!.methods!.forEach((method) => {
        expect(method.example).toBeDefined();
        expect(method.example!.trim().length).toBeGreaterThan(0);
        expect(method.example).toMatch(/editor\.caret\./);
      });
    });
  });

  describe("Selection API", () => {
    it("should have all Selection API methods documented", () => {
      const selectionSection = API_SECTIONS.find(
        (s) => s.id === "selection-api",
      );
      expect(selectionSection).toBeDefined();

      const methodNames = selectionSection!.methods!.map((m) => m.name);

      const expectedMethods = [
        "selection.findParentTag(tagName, className?)",
        "selection.expandToTag(node)",
        "selection.setFakeBackground()",
        "selection.removeFakeBackground()",
        "selection.clearFakeBackground()",
        "selection.save()",
        "selection.restore()",
      ];

      expectedMethods.forEach((method) => {
        expect(methodNames).toContain(method);
      });
    });

    it("should have examples for all Selection API methods", () => {
      const selectionSection = API_SECTIONS.find(
        (s) => s.id === "selection-api",
      );
      expect(selectionSection).toBeDefined();

      selectionSection!.methods!.forEach((method) => {
        expect(method.example).toBeDefined();
        expect(method.example!.trim().length).toBeGreaterThan(0);
        expect(method.example).toMatch(/editor\.selection\./);
      });
    });
  });

  describe("Events API", () => {
    it("documents block:childrenMounted as the container settle signal", () => {
      const eventsSection = API_SECTIONS.find((s) => s.id === "events-api");
      expect(eventsSection).toBeDefined();

      const on = eventsSection!.methods!.find((m) => m.name.startsWith("on("));
      expect(on).toBeDefined();
      // A framework block's portal commits AFTER block:rendered, so hosts need
      // a documented signal for "the child holders are in the slot".
      expect(on!.example).toContain("block:childrenMounted");
      expect(on!.example).toContain("childIds");
    });
  });

  describe("Toolbar API", () => {
    it("should have all Toolbar API methods documented", () => {
      const toolbarSection = API_SECTIONS.find((s) => s.id === "toolbar-api");
      expect(toolbarSection).toBeDefined();

      const methodNames = toolbarSection!.methods!.map((m) => m.name);

      const expectedMethods = [
        "toolbar.close(options?)",
        "toolbar.open()",
        "toolbar.toggleBlockSettings(openingState?, trigger?, options?)",
        "toolbar.toggleToolbox(openingState?)",
      ];

      expectedMethods.forEach((method) => {
        expect(methodNames).toContain(method);
      });
    });
  });

  describe("InlineToolbar API", () => {
    it("should have InlineToolbar API section", () => {
      const section = API_SECTIONS.find((s) => s.id === "inline-toolbar-api");
      expect(section).toBeDefined();
      expect(section!.methods).toBeDefined();
      expect(section!.methods!.length).toBeGreaterThan(0);
    });
  });

  describe("Notifier API", () => {
    it("should have Notifier API section", () => {
      const section = API_SECTIONS.find((s) => s.id === "notifier-api");
      expect(section).toBeDefined();
      expect(section!.methods).toBeDefined();
    });

    it("options.time is scoped to alert notifications, not 'all notification types'", () => {
      // src/components/utils/notifier/index.ts only auto-dismisses 'alert';
      // confirm/prompt ignore `time` and stay until resolved.
      const section = API_SECTIONS.find((s) => s.id === "notifier-api");
      const show = section?.methods?.find((m) => m.name === "notifier.show(options)");
      const timeParam = show?.params?.find((p) => p.name === "options.time");
      expect(timeParam).toBeDefined();
      expect(timeParam!.description).not.toContain("all notification types");
      expect(timeParam!.description.toLowerCase()).toContain("alert");
    });
  });

  describe("Sanitizer API", () => {
    it("should have Sanitizer API section", () => {
      const section = API_SECTIONS.find((s) => s.id === "sanitizer-api");
      expect(section).toBeDefined();
      expect(section!.methods).toBeDefined();
    });
  });

  describe("Tooltip API", () => {
    it("should have Tooltip API section", () => {
      const section = API_SECTIONS.find((s) => s.id === "tooltip-api");
      expect(section).toBeDefined();
      expect(section!.methods).toBeDefined();
    });
  });

  describe("ReadOnly API", () => {
    it("should have ReadOnly API section", () => {
      const section = API_SECTIONS.find((s) => s.id === "readonly-api");
      expect(section).toBeDefined();
      expect(section!.methods).toBeDefined();
    });

    it("readOnly.toggle carries no fabricated deprecation version", () => {
      // The @deprecated tag on readOnly.toggle (types/api/readonly.d.ts) has no
      // version, and 0.6.0 was never released — so no version may be claimed.
      const section = API_SECTIONS.find((s) => s.id === "readonly-api");
      const toggle = section?.methods?.find((m) => m.name === "readOnly.toggle(state?)");
      expect(toggle).toBeDefined();
      expect(toggle!.replacedBy).toBe("readOnly.set");
      expect(toggle!.deprecatedSince).toBeUndefined();
    });
  });

  describe("I18n API", () => {
    it("should have I18n API section", () => {
      const section = API_SECTIONS.find((s) => s.id === "i18n-api");
      expect(section).toBeDefined();
      expect(section!.methods).toBeDefined();
    });

    it("documents interpolation variables for i18n.t", () => {
      const section = API_SECTIONS.find((s) => s.id === "i18n-api");
      const method = section?.methods?.find(
        (candidate) => candidate.name === "i18n.t(dictKey, vars?)",
      );

      expect(method).toBeDefined();
      expect(method?.description).toContain("interpolat");
      expect(method?.example).toContain("tools.image.emptyMaxSize");
      expect(method?.example).toContain("{ size: '10 MB' }");
    });
  });

  describe("UI API", () => {
    it("should have UI API section", () => {
      const section = API_SECTIONS.find((s) => s.id === "ui-api");
      expect(section).toBeDefined();
      expect(section!.properties).toBeDefined();
    });
  });

  describe("Listeners API", () => {
    it("should have Listeners API section", () => {
      const section = API_SECTIONS.find((s) => s.id === "listeners-api");
      expect(section).toBeDefined();
      expect(section!.methods).toBeDefined();
    });
  });

  describe("History API", () => {
    it("should have all History API methods documented", () => {
      const historySection = API_SECTIONS.find((s) => s.id === "history-api");
      expect(historySection).toBeDefined();

      const methodNames = historySection!.methods!.map((m) => m.name);

      const expectedMethods = [
        "history.undo()",
        "history.redo()",
        "history.canUndo()",
        "history.canRedo()",
        "history.clear()",
      ];

      expectedMethods.forEach((method) => {
        expect(methodNames).toContain(method);
      });
    });

    it("should have examples for all History API methods", () => {
      const historySection = API_SECTIONS.find((s) => s.id === "history-api");
      expect(historySection).toBeDefined();

      historySection!.methods!.forEach((method) => {
        expect(method.example).toBeDefined();
        expect(method.example!.trim().length).toBeGreaterThan(0);
        expect(method.example).toMatch(/editor\.history\./);
      });
    });
  });

  describe("BlockAPI", () => {
    it("should have BlockAPI section", () => {
      const section = API_SECTIONS.find((s) => s.id === "block-api");
      expect(section).toBeDefined();
      expect(section!.methods || section!.properties).toBeDefined();
    });
  });

  describe("BlokEditor component (framework adapters)", () => {
    it("documents the key props as a table", () => {
      const section = API_SECTIONS.find((s) => s.id === "blok-editor");
      expect(section).toBeDefined();

      const options = section!.table!.map((row) => row.option);
      const expectedProps = [
        "tools",
        "data",
        "onSave",
        "onChange",
        "onReady",
        "deps / recreateKey",
        "readOnly",
        "theme",
        "contrast",
        "onContrastChange",
        "width",
        "autofocus",
        "placeholder",
        "onBlocksRendered",
        "onBlockRendered",
      ];
      expectedProps.forEach((prop) => {
        expect(options).toContain(prop);
      });
    });

    it("deps row warns that tool-config functions do not belong in deps", () => {
      const section = API_SECTIONS.find((s) => s.id === "blok-editor");
      const depsRow = section!.table!.find((row) => row.option === "deps / recreateKey");
      expect(depsRow!.description).toMatch(/function/i);
      // `deps` is React-only; Vue/Angular spell the same knob `recreateKey`, so
      // the row must name both rather than reading as a cross-adapter prop.
      expect(depsRow!.description).toContain("recreateKey");
    });

    it("names the keyed save callback of each adapter", () => {
      const section = API_SECTIONS.find((s) => s.id === "blok-editor");
      const row = section!.table!.find((entry) => entry.option === "onSaveWithKey");

      expect(row?.type).toBe("(saved: SavedWithKey) => void");
      expect(row?.description).toContain("`@save-with-key`");
      expect(row?.description).toContain("`(saveWithKey)`");
      expect(row?.description).toContain("`{ data, recreateKey }`");
    });

    it("has a usage example showing the controlled data + onSave pair", () => {
      const section = API_SECTIONS.find((s) => s.id === "blok-editor");
      expect(section!.example).toContain("<BlokEditor");
      expect(section!.example).toContain("onSave");
    });
  });

  describe("useBlocks (framework adapters)", () => {
    it("documents the block-tree API methods", () => {
      const section = API_SECTIONS.find((s) => s.id === "use-blocks");
      expect(section).toBeDefined();

      const methodNames = section!.methods!.map((m) => m.name);
      const expectedMethods = [
        "getById(id)",
        "getChildren(parentId)",
        "insert(spec?)",
        "insertMany(specs)",
        "insertTree(spec)",
        "insertMarkdown(markdown, options?)",
        "exportMarkdown()",
        "move(id, target)",
        "nest(id, parentId)",
        "unnest(id)",
        "remove(id)",
        "update(id, data?, tunes?)",
        "convert(id, newType, dataOverrides?, options?)",
        "transact(fn)",
        "transactWithoutCapture(fn, options?)",
        "splitBlock(currentBlockId, currentBlockData, newBlockType, newBlockData, insertIndex)",
        "insertInsideParent(parentId, insertIndex, childData?)",
        "insertOutputData(blocks, options?)",
        "render(data)",
        "renderFromHTML(html)",
        "clear()",
        "getBlocksCount()",
        "getCurrentBlockIndex()",
        "getBlockByIndex(index)",
        "getBlockIndex(id)",
        "getBlockData(id)",
        "getBlockByElement(element)",
        "composeBlockData(toolName)",
        "isSyncingFromYjs()",
      ];
      expectedMethods.forEach((method) => {
        expect(methodNames).toContain(method);
      });
    });

    /**
     * The hook subscribes to the editor's document-wide 'block changed', so
     * without the `within` scope a container block that renders only its own
     * children still re-renders on every keystroke anywhere in the document.
     * The escape hatch is worthless if nobody knows it exists.
     */
    it("documents the within scope for subtree-only reactivity", () => {
      const section = API_SECTIONS.find((s) => s.id === "use-blocks");
      const description = section!.description ?? "";

      expect(description).toContain("within");
      expect(description).toContain("subtree");
      // Scoping bounds re-renders, NOT what the api can read — a reader who
      // assumes otherwise will scope it and then wonder why getById still works.
      expect(description.toLowerCase()).toContain("not reads");
      expect(section!.example).toContain("within");
    });

    it("every useBlocks method example calls the hook's api handle", () => {
      const section = API_SECTIONS.find((s) => s.id === "use-blocks");
      section!.methods!.forEach((method) => {
        expect(method.example).toBeDefined();
        expect(method.example).toMatch(/blocks\./);
      });
    });
  });

  describe("high-traffic examples document expected output and failure handling", () => {
    // These 5 methods carry structured `errors` (so the failure modes are
    // covered there); the example itself should still show what success
    // looks like, and — where a call can fail in normal usage — show the
    // reader how to guard for it, not just the happy path.
    const findMethod = (sectionId: string, name: string) => {
      const section = API_SECTIONS.find((s) => s.id === sectionId);
      return section?.methods?.find((m) => m.name === name);
    };

    it("blocks.insert example shows the inserted block's id as output", () => {
      const method = findMethod(
        "blocks-api",
        "blocks.insert(type?, data?, config?, index?, needToFocus?, replace?, id?, tunes?, origin?, parentId?)",
      );
      expect(method?.example).toMatch(/\/\/\s*→/);
    });

    it("blocks.update example shows a try/catch around the unknown-id failure mode", () => {
      const method = findMethod("blocks-api", "blocks.update(id, data?, tunes?)");
      expect(method?.example).toMatch(/try\s*{[\s\S]*catch/);
    });

    it("blocks.convert example shows a try/catch around the unsupported-conversion failure mode", () => {
      const method = findMethod("blocks-api", "blocks.convert(id, newType, dataOverrides?)");
      expect(method?.example).toMatch(/try\s*{[\s\S]*catch/);
    });

    it("notifier.show example shows expected output for the simple notification", () => {
      const method = findMethod("notifier-api", "notifier.show(options)");
      expect(method?.example).toMatch(/\/\/\s*→/);
    });

    it("caret.setToBlock example shows the boolean return value as output", () => {
      const method = findMethod(
        "caret-api",
        "caret.setToBlock(blockOrIdOrIndex, position?, offset?)",
      );
      expect(method?.example).toMatch(/\/\/\s*→/);
    });
  });

  describe("insertMany default index matches source", () => {
    // Root cause: docs described the pre-fix implementation. Source now defaults
    // the index to `blocks.length` (a true append past the flat tail), and
    // validateIndex throws only on `index < 0` — so the empty-editor default (0)
    // never errors. See src/components/modules/api/blocks.ts.
    const findInsertMany = () =>
      API_SECTIONS.find((s) => s.id === "blocks-api")?.methods?.find(
        (m) => m.name === "blocks.insertMany(blocks, index?)",
      );

    it("source still appends (default = blocks.length, throws only when < 0)", () => {
      const src = readSource("src/components/modules/api/blocks.ts");
      expect(src).toMatch(/index:\s*number\s*=\s*this\.Blok\.BlockManager\.blocks\.length/);
      expect(src).not.toMatch(/blocks\.length\s*-\s*1/);
      // validateIndex throws only for negatives — the append default (0 on an
      // empty editor) is always valid.
      expect(src).toMatch(/if\s*\(\s*index < 0\s*\)/);
    });

    it("docs describe an append, not 'before the last block', and claim no negative-default error", () => {
      const method = findInsertMany();
      expect(method).toBeDefined();
      const indexParam = method?.params?.find((p) => p.name === "index");
      expect(indexParam?.default).not.toBe("blocks.length - 1");
      expect(indexParam?.description).not.toMatch(/not an append/i);
      expect(method?.description).not.toMatch(/-1 \(an error\)/);
      expect(method?.description?.toLowerCase()).toMatch(/append|end of the document/);
      // The fabricated "the default index errors on an empty editor" claim must
      // be gone. Documenting a genuinely-passed negative index is still fine.
      const badError = method?.errors?.some((e) =>
        /empty editor|default/i.test(`${e.condition} ${e.message}`),
      );
      expect(badError ?? false).toBe(false);
    });
  });

  describe("notifier cancelHandler fires for prompt too", () => {
    // Root cause: docs claimed prompt() "never invokes" cancelHandler. Source
    // wires makeCancelHandler(cancelHandler, …) in BOTH confirm and prompt draw
    // paths. See src/components/utils/notifier/draw.ts.
    it("source wires cancelHandler in both confirm and prompt", () => {
      const src = readSource("src/components/utils/notifier/draw.ts");
      const wired = src.match(/makeCancelHandler\(\s*cancelHandler/g) ?? [];
      expect(wired.length).toBeGreaterThanOrEqual(2);
    });

    it("docs no longer claim prompt never invokes it", () => {
      const section = API_SECTIONS.find((s) => s.id === "notifier-api");
      const show = section?.methods?.find((m) => m.name === "notifier.show(options)");
      const cancelHandler = show?.params?.find((p) => p.name === "options.cancelHandler");
      expect(cancelHandler).toBeDefined();
      expect(cancelHandler!.description).not.toMatch(/never invokes/i);
      expect(cancelHandler!.description).not.toMatch(/confirm type only/i);
      expect(cancelHandler!.description.toLowerCase()).toContain("prompt");
    });
  });

  describe("block-data table covers every OutputBlockData field", () => {
    // Root cause: block-data was hand-authored and drifted from the real type.
    // Guard the WHOLE shape so future field additions can't silently go
    // undocumented. See types/data-formats/output-data.d.ts.
    it("every OutputBlockData field appears as a documented option", () => {
      const dts = readSource("types/data-formats/output-data.d.ts");
      // Skip the generic clause (<Type …, Data …>) up to the body's opening brace.
      const body = dts.match(/export interface OutputBlockData[\s\S]*?\{([\s\S]*?)\n\}/)?.[1] ?? "";
      const sourceFields = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
      expect(sourceFields).toContain("lastEditedAt");
      expect(sourceFields).toContain("lastEditedBy");

      const table = API_SECTIONS.find((s) => s.id === "block-data")?.table ?? [];
      const documented = table.map((row) => row.option);
      for (const field of sourceFields) {
        expect(documented, `OutputBlockData.${field} is not documented in block-data table`).toContain(field);
      }
    });

    it("every OutputData field appears in the output-data table", () => {
      const dts = readSource("types/data-formats/output-data.d.ts");
      const body = dts.match(/export interface OutputData\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
      const sourceFields = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
      expect(sourceFields).toContain("title");
      expect(sourceFields).toContain("icon");

      const table = API_SECTIONS.find((s) => s.id === "output-data")?.table ?? [];
      const documented = table.map((row) => row.option);
      for (const field of sourceFields) {
        expect(documented, `OutputData.${field} is not documented in output-data table`).toContain(field);
      }
    });

    it("listItem example omits depth when it is 0 (source never serializes depth: 0)", () => {
      const listSave = readSource("src/tools/list/block-operations.ts");
      // depth is only written when effectiveDepth > 0, so a top-level item has no depth key.
      expect(listSave).toMatch(/effectiveDepth\s*>\s*0/);
      const example = API_SECTIONS.find((s) => s.id === "block-data")?.example ?? "";
      expect(example).not.toMatch(/"depth":\s*0/);
    });
  });
});

describe("docs accuracy against public type surface (root-cause guards)", () => {
  it("Blok Class properties table lists only real public members of the Blok class", () => {
    // Root cause: the properties table is hand-authored; every listed member must exist
    // on the public Blok class in types/index.d.ts, or a TS consumer copying `editor.<prop>`
    // gets "Property '<prop>' does not exist on type 'Blok'".
    //
    // Resolve the member set through the compiler, not a regex over the class body: most
    // namespaces (`blocks`, `caret`, `tools`, `uploader`, …) reach the instance through
    // `export interface Blok extends Omit<API, 'i18n'>` declaration merging, which is what
    // keeps the class in sync with the API surface. A class-body-only scan reports every
    // one of those as undocumented-but-real and the guard fails on correct docs.
    // A handful of documented members (DATA_ATTR, version) are not on the class
    // at all — they are named exports of the package root — so accept either.
    const { instanceMembers, rootExports } = publicSurface();
    expect(instanceMembers.size).toBeGreaterThan(0);
    expect(rootExports.size).toBeGreaterThan(0);
    // The guard is only meaningful if a name that is NOT on the type is rejected.
    expect(instanceMembers.has("notAMemberOfBlok")).toBe(false);
    expect(rootExports.has("notAMemberOfBlok")).toBe(false);

    const core = API_SECTIONS.find((s) => s.id === "core");
    for (const prop of core?.properties ?? []) {
      expect(
        instanceMembers.has(prop.name) || rootExports.has(prop.name),
        `Blok Class property "${prop.name}" is documented but is neither a public member of the Blok class nor a named export of the package root in types/index.d.ts`
      ).toBe(true);
    }
  }, TYPE_RESOLUTION_TIMEOUT_MS);

  it("block.save() example only shows fields present on the public SavedData type", () => {
    // Root cause: block.save() is publicly typed Promise<void|SavedData>; the illustrated
    // object must not include fields absent from SavedData (types/data-formats/block-data.d.ts).
    // `tunes` exists at runtime but is not part of the public SavedData return type.
    const savedDataBody =
      readSource("types/data-formats/block-data.d.ts").match(
        /interface SavedData \{([\s\S]*?)\}/
      )?.[1] ?? "";
    const savedDataFields = new Set(
      [...savedDataBody.matchAll(/(\w+)\s*:/g)].map((m) => m[1])
    );
    expect(savedDataFields.has("id")).toBe(true);
    const saveMethod = API_SECTIONS.find((s) => s.id === "block-api")?.methods?.find(
      (m) => m.name === "block.save()"
    );
    const example = saveMethod?.example ?? "";
    if (!savedDataFields.has("tunes")) {
      expect(
        example,
        "block.save() example illustrates a `tunes` field, but the public SavedData return type has no tunes property"
      ).not.toContain("tunes");
    }
  });

  it("OutputData / OutputBlockData example ids match the real serialized block-id format", () => {
    // Root cause: these examples show what save() actually emits — 10-char nanoids per
    // BLOCK_ID_PATTERN, never a hand-written "block-" prefix.
    const patternSrc = readSource("src/components/utils/id-generator.ts").match(
      /BLOCK_ID_PATTERN\s*=\s*(\/[^;]+\/)/
    )?.[1];
    expect(patternSrc, "could not read BLOCK_ID_PATTERN from source").toBeTruthy();
    const blockIdPattern = new RegExp(patternSrc!.slice(1, -1));
    const sections = API_SECTIONS.filter(
      (s) => s.id === "output-data" || s.id === "block-data"
    );
    for (const s of sections) {
      const ids = [...(s.example ?? "").matchAll(/\bid"?\s*:\s*"([^"]+)"/g)].map(
        (m) => m[1]
      );
      expect(ids.length, `no example ids found in section "${s.id}"`).toBeGreaterThan(0);
      for (const id of ids) {
        expect(
          blockIdPattern.test(id),
          `Example block id "${id}" in section "${s.id}" does not match the real block-id format ${patternSrc}`
        ).toBe(true);
      }
    }
  });
});

describe("loose wire-shape input and OutputData utilities", () => {
  // Source of truth: types/data-formats/output-data.d.ts (LooseOutputData /
  // LooseOutputBlockData), src/shared/output-data.ts (equalsOutputData,
  // isEmptyOutputData, normalizeOutputBlocks), and the echo-safe
  // blocks.render() in src/components/modules/api/blocks.ts.
  const findSection = (id: string) => API_SECTIONS.find((s) => s.id === id);

  it("source still accepts the loose wire shape and normalizes it", () => {
    const dts = readSource("types/data-formats/output-data.d.ts");
    expect(dts).toContain("LooseOutputData");
    expect(dts).toContain("LooseOutputBlockData");
    const shared = readSource("src/shared/output-data.ts");
    expect(shared).toContain("export function equalsOutputData");
    expect(shared).toContain("export function isEmptyOutputData");
    expect(shared).toContain("export function normalizeOutputBlocks");
  });

  it("config `data` option documents the loose wire shape", () => {
    const row = findSection("config")?.table?.find((r) => r.option === "data");
    expect(row).toBeDefined();
    expect(row!.type).toContain("LooseOutputData");
    expect(row!.description).toMatch(/null/i);
  });

  it("blocks.render documents echo-safety and the loose input shape", () => {
    const method = findSection("blocks-api")?.methods?.find(
      (m) => m.name === "blocks.render(data)",
    );
    expect(method).toBeDefined();
    expect(method!.description).toMatch(/no-op/i);
    expect(method!.description).toMatch(/caret/i);
    expect(method!.description).toContain("LooseOutputData");
  });

  it("blocks.insertMany documents the loose block shape", () => {
    const method = findSection("blocks-api")?.methods?.find(
      (m) => m.name === "blocks.insertMany(blocks, index?)",
    );
    const blocksParam = method?.params?.find((p) => p.name === "blocks");
    expect(blocksParam).toBeDefined();
    expect(blocksParam!.type).toContain("LooseOutputBlockData");
  });

  it("core render(data) documents the loose input shape", () => {
    const method = findSection("core")?.methods?.find(
      (m) => m.name === "render(data)",
    );
    expect(method).toBeDefined();
    expect(method!.description).toContain("LooseOutputData");
  });

  it("core section documents the synchronous isRendered property", () => {
    const prop = findSection("core")?.properties?.find(
      (p) => p.name === "isRendered",
    );
    expect(prop).toBeDefined();
    expect(prop!.type).toBe("boolean");
    expect(prop!.description).toContain("data-blok-rendered");
  });

  it("output-data section documents the predicates and normalizers with examples", () => {
    const methods = findSection("output-data")?.methods ?? [];
    const names = methods.map((m) => m.name);
    expect(names).toContain("equalsOutputData(a, b, options?)");
    expect(names).toContain("isEmptyOutputData(data)");
    // The loose-wire normalizers must be documented on the stable main entry
    // (not only the no-semver ./adapters entry) so consumers stop blind-casting
    // backend DTOs as OutputData.
    expect(names).toContain("normalizeOutputData(data)");
    expect(names).toContain("normalizeOutputBlocks(blocks)");
    for (const method of methods) {
      expect(method.example).toBeDefined();
      expect(method.example!).toContain("@bloklabs/core");
      expect(method.returnType).toBeDefined();
    }
    // The predicates answer yes/no questions.
    const predicates = ["equalsOutputData(a, b, options?)", "isEmptyOutputData(data)"];
    for (const name of predicates) {
      expect(methods.find((m) => m.name === name)!.returnType).toBe("boolean");
    }
    // The normalizers hand back the strict saved shapes.
    expect(methods.find((m) => m.name === "normalizeOutputData(data)")!.returnType).toBe("OutputData");
    expect(methods.find((m) => m.name === "normalizeOutputBlocks(blocks)")!.returnType).toBe("OutputBlockData[]");
    const equals = methods.find((m) => m.name === "equalsOutputData(a, b, options?)");
    // Equality ignores the volatile envelope fields — the load-bearing fact.
    expect(equals!.description).toMatch(/time/);
    expect(equals!.description).toMatch(/version/);
    // Normalization preserves hierarchy/tunes a hand-written mapper would drop.
    const normalize = methods.find((m) => m.name === "normalizeOutputData(data)");
    expect(normalize!.description).toMatch(/tunes/);
    expect(normalize!.description).toMatch(/parent/);
  });

  it("output-data section description mentions the loose input variant", () => {
    const section = findSection("output-data");
    expect(section?.description).toContain("LooseOutputData");
  });
});

describe("rich text segments are the only saved shape", () => {
  const allMethods = API_SECTIONS.flatMap((section) => section.methods ?? []);

  it("documents no richText config option", () => {
    const options = API_SECTIONS.flatMap((section) => section.table ?? []).map((row) => row.option);

    expect(options).not.toContain("richText");
  });

  it("never tells the reader to set the old richText flag", () => {
    const files = [
      "docs/src/components/api/api-data.ts",
      "docs/src/i18n/en.json",
      "MIGRATION.md",
      "README.md",
      "packages/server/README.md",
      ...readdirSync(join(BLOK_ROOT, "types"), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".d.ts"))
        .map((file) => join("types", file)),
    ];

    for (const file of files) {
      expect(readSource(file), file).not.toMatch(/richText: ['"]segments['"]/);
    }
  });

  it.each(["output-data", "block-data"])("shows rich text as segments in the %s example", (id) => {
    const example = API_SECTIONS.find((section) => section.id === id)?.example ?? "";

    expect(example).toContain('"text": [');
    expect(example).not.toMatch(/data"?:\s*\{\s*"text":\s*"/);
  });

  it("migrates a stored document before blocksOfType reads it", () => {
    const example = allMethods.find((method) => method.name === "blocksOfType(data, type)")?.example ?? "";
    const migrateAt = example.indexOf("migrateToRichText(");
    const readAt = example.indexOf("blocksOfType(");

    expect(migrateAt).toBeGreaterThan(-1);
    expect(migrateAt).toBeLessThan(readAt);
  });
});
