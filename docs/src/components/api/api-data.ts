import { BLOK_VERSION } from "../../utils/constants";

export interface ApiMethod {
  name: string;
  returnType: string;
  description: string;
  example?: string;
  /**
   * Short "when to use / gotcha" guidance, injected per-locale by
   * useApiTranslations from `api.<section>.methods.<methodKey>.note`. May
   * contain `inline code` spans (rendered as chips by ApiMethodCard).
   */
  note?: string;
  /**
   * Structured parameter documentation, rendered as a table by
   * ApiMethodCard. `name`/`type`/`required`/`default` are language-agnostic
   * and live here; `description` is overlaid per-locale by
   * useApiTranslations from
   * `api.<section>.methods.<methodKey>.params.<paramName>.description`.
   */
  params?: {
    name: string;
    type: string;
    required: boolean;
    default?: string;
    description: string;
  }[];
  /**
   * Structured failure-mode documentation, rendered as a list by
   * ApiMethodCard. `message` is the literal thrown error text
   * (language-agnostic) and lives here; `condition`/`resolution` prose is
   * overlaid per-locale by useApiTranslations from
   * `api.<section>.methods.<methodKey>.errors.<index>.*`.
   */
  errors?: {
    condition: string;
    /**
     * The literal thrown error text, verbatim. Optional because some failures
     * throw nothing at all — omit it rather than describing the absence here:
     * this field is never overlaid from the locale catalogue.
     */
    message?: string;
    resolution: string;
  }[];
  /**
   * Marks the method as deprecated. When true (or when deprecatedSince is set),
   * ApiMethodCard renders a visible "Deprecated" badge. Use this when the source
   * @deprecated tag carries no version.
   */
  deprecated?: boolean;
  /**
   * Editor version this method was deprecated in (e.g. "0.23.5"). Only set this
   * when a real release version is known — when present, ApiMethodCard also
   * renders a "deprecated since vX.Y.Z" line.
   */
  deprecatedSince?: string;
  /**
   * Method key (e.g. "readOnly.set") that replaces this deprecated method.
   * Rendered by ApiMethodCard as an in-page anchor link.
   */
  replacedBy?: string;
}

export interface ApiSection {
  id: string;
  badge?: string;
  title: string;
  description?: string;
  methods?: ApiMethod[];
  properties?: { name: string; type: string; description: string }[];
  table?: {
    option: string;
    type: string;
    default: string;
    description: string;
  }[];
  customType?: "quick-start" | "tutorial" | "concepts" | "how-to-custom-tool" | "tab-sync" | "embed-safety" | "dev-override-seam" | "accessibility";
  example?: string;
}

export const API_SECTIONS: ApiSection[] = [
  {
    id: "quick-start",
    badge: "Guide",
    title: "Quick Start",
    description: "Get up and running with Blok in a few steps.",
    customType: "quick-start",
  },
  {
    id: "tutorial",
    badge: "Tutorial",
    title: "Build your first editor",
    description:
      "Mount Blok, capture some content, and save it as JSON you can store and load back. The full round-trip in five steps.",
    customType: "tutorial",
  },
  {
    id: "concepts",
    badge: "Concepts",
    title: "Everything is a block",
    description:
      "Blok has one core idea. Understand it, and the rest of the API falls into place.",
    customType: "concepts",
  },
  {
    id: "custom-block-tool",
    badge: "How-to",
    title: "Create a custom block tool",
    description:
      "Build a block tool from scratch: a callout box that renders, edits, and saves like any built-in block.",
    customType: "how-to-custom-tool",
  },
  {
    id: "tab-sync",
    badge: "Guide",
    title: "Tab sync",
    description:
      "Keep one document live across the tabs of one browser, with no server.",
    customType: "tab-sync",
  },
  {
    id: "core",
    badge: "Core",
    title: "Blok Class",
    description:
      "The main editor class. It creates the Blok editor instance and manages it. Every namespace a tool reaches through `api.*` is also on the instance as `editor.*`. The properties below are that same surface, plus the `width`, `placeholder`, `tokens`, `i18n` and `title` namespaces the class declares itself.",
    methods: [
      {
        name: "save()",
        returnType: "Promise<OutputData>",
        description:
          "Extracts the current editor content as structured JSON data. This is the main method for saving editor content.\n\nRich text fields, such as `paragraph.text`, hold segments: arrays of `{ text, marks? }` runs. A document saved by an older version can hold HTML strings until it is saved again. `migrateToRichText` converts it.",
        example: `// Save editor content
const data = await editor.save();
console.log(data.blocks); // Array of block data`,
        errors: [
          {
            condition: "The editor is in read-only mode when save() is called.",
            message: "Blok's content can not be saved in read-only mode",
            resolution: "Call `readOnly.set(false)` before saving. You can also save from the last `onSave` payload, or from your own mirrored state.",
          },
        ],
      },
      {
        name: "render(data)",
        returnType: "Promise<void>",
        description:
          "Renders editor content from previously saved JSON data. It accepts the loose wire shape (`LooseOutputData`). A `null` value for a block's `data`, `id`, or `time` from a backend DTO is normalized at the boundary.",
        example: `// Load saved content
const savedData = {
  blocks: [
    { id: '1', type: 'paragraph', data: { text: 'Hello' } }
  ]
};
await editor.render(savedData);`,
      },
      {
        name: "focus(atEnd?)",
        returnType: "boolean",
        description:
          "Sets focus to the editor. It can also put the cursor at the end of the content.",
        example: `// Focus at start
editor.focus();

// Focus at end
editor.focus(true);`,
      },
      {
        name: "clear()",
        returnType: "Promise<void>",
        description:
          "Removes all content from the editor. One empty block of the default tool stays behind, so the editor is never block-less. A later save() still returns `blocks: []`. The blank default block does not validate, so it is dropped from the output.",
        example: `// Clear all content
await editor.clear();`,
      },
      {
        name: "destroy()",
        returnType: "void",
        description:
          "Destroys the editor instance and removes all DOM elements and event listeners.",
        example: `// Clean up on component unmount
editor.destroy();`,
      },
      {
        name: "handlers.set(handlers)",
        returnType: "void",
        description:
          "Installs, replaces or removes the live editor callbacks in place: `onChange`, `onSave`, `onEnter`, `onSubmit`, `onBeforeRender`, `onAfterRender`. Because the work happens in place, caret, selection, scroll and undo history all survive.\n\nOnly the keys you pass are touched. A key whose value is `undefined` unsets that handler. That matters because the presence of a callback is itself the semantics.\n\n- An `onSubmit` makes Enter serialize and submit instead of splitting the block.\n- An `onSave` arms the change-observation pipeline.\n\nUse it to make a callback reactive without recreating the editor. The React, Vue, Svelte, Solid and Angular adapters drive this setter for you when a prop, listener or `[config]` callback appears or disappears.",
        params: [
          {
            name: "handlers",
            type: "LiveHandlers",
            required: true,
            description:
              "Partial map of live callbacks. Omitted keys are left as they are. A key set to `undefined` unsets that handler.",
          },
        ],
        example: `// "Enter sends" while composing, default Enter while editing a draft
editor.handlers.set({
  onSubmit: sendsOnEnter ? (data) => send(data) : undefined,
});

// Start mirroring content into your store, later stop again
editor.handlers.set({ onSave: (data) => store.set(data) });
editor.handlers.set({ onSave: undefined });`,
      },
      {
        name: "whenAllReady(options?)",
        returnType: "Promise<void>",
        description:
          "Static method. It resolves once every Blok instance in scope has finished booting, which means each instance's `isReady` has settled. A rejection counts as settled. It is a collective readiness signal for pages that host several instances, and it replaces hand-aggregated per-instance `onReady` callbacks.\n\n- Pass `within` (an Element) to count only instances mounted inside a subtree you own.\n  - Then an unrelated editor elsewhere on the page cannot hold your gate closed.\n- Pass `settleOn: 'rendered'` to extend readiness from construction to content in the DOM, which also covers re-renders from `render(data)` after boot.\n\nAn empty scope resolves right away. Instances that appear while the promise is pending extend the wait. Instances constructed after it resolves are not covered, so call it again, or use `subscribeReady()` for a live signal.",
        example: `// A comments list: N read-only bodies + a composer.
// Wait only for the editors inside this list.
await Blok.whenAllReady({
  within: listElement,
  settleOn: 'rendered',
});
composer.focus();`,
      },
      {
        name: "readyState(options?)",
        returnType: "{ total: number; pending: number; ready: boolean }",
        description:
          "Static method. It gives a synchronous readiness snapshot for a scope.\n\nThe snapshot says how many instances match `within`. It also says how many are still pending at the requested `settleOn` depth, and whether the scope is settled. An empty scope reports `ready: true`, so you do not need a \"nothing to wait for\" special case.",
        example: `const { pending, ready } = Blok.readyState({ within: listElement });

if (!ready) {
  showSkeleton(pending);
}`,
      },
      {
        name: "subscribeReady(listener)",
        returnType: "() => void",
        description:
          "Static method. It subscribes to readiness changes across all instances (construction, boot, render-state flip, destroy) and returns an unsubscribe function. The listener takes no arguments, so re-read `Blok.readyState(scope)` when it fires. It works with `useSyncExternalStore` and other store adapters, and gives a live signal instead of a one-shot latch.",
        example: `const unsubscribe = Blok.subscribeReady(() => {
  setReady(Blok.readyState({ within: listElement }).ready);
});

// later
unsubscribe();`,
      },
      {
        name: "createSelector(attr, value?)",
        returnType: "string",
        description:
          "A named export of the package root, not a member of the Blok class. It builds a CSS selector from a `DATA_ATTR` value.\n\n- With no `value` it produces a presence selector.\n- With one it produces an equality selector.\n\nUse it together with `Blok.DATA_ATTR` instead of matching Blok's internal class names, which are not part of the public surface.",
        example: `import { DATA_ATTR, createSelector } from '@bloklabs/core';

createSelector(DATA_ATTR.element); // '[data-blok-element]'
document.querySelectorAll(createSelector(DATA_ATTR.selected, true));`,
      },
      {
        name: "icons",
        returnType: "string",
        description:
          "Named exports of the `@bloklabs/core/icons` subpath, not members of the Blok class. They are Blok's own glyphs as SVG strings, two `Icon*` constants per glyph: `Icon<Name>20` for 20 and 24 px, and `Icon<Name>16` for 16 px (`IconBold20`, `IconBold16`, `IconPlus20`, `IconTrash20`, …).\n\nThey are plain strings, so they drop straight into the places a tool must supply markup: a tool's `static get toolbox()` icon and the entries returned by `renderSettings()`. The subpath ships a generated, self-contained declaration file (`types/icons.d.ts`) that lists every constant, so editor autocomplete is the reference for the full set.",
        example: `import { IconBold20, IconPlus20 } from '@bloklabs/core/icons';

class Callout {
  static get toolbox() {
    return { title: 'Callout', icon: IconPlus20 };
  }

  renderSettings() {
    return [{ icon: IconBold20, title: 'Bold text', onActivate: () => this.toggleBold() }];
  }
}`,
      },
    ],
    properties: [
      {
        name: "DATA_ATTR",
        type: "Record<DataAttrKey, DataAttrValue>",
        description:
          "A named export of the package root (`import { DATA_ATTR } from '@bloklabs/core'`), not a property of the editor instance. It holds the stable `data-blok-*` attribute names Blok writes on its DOM.\n\nThis is the supported way to query editor DOM and write host tests, instead of matching internal class names. The `DataAttrKey` / `DataAttrValue` types and the `createSelector()` helper are exported alongside it.",
      },
      {
        name: "BLOK_FONT_SIZE_TOKENS",
        type: "BlokFontSizeTokens",
        description:
          "A named export of the package root (`import { BLOK_FONT_SIZE_TOKENS } from '@bloklabs/core'`), not a property of the editor instance. It gives the CSS custom property each `style.fontSize` scenario writes, in a map shaped exactly like the config itself (`BLOK_FONT_SIZE_TOKENS.paragraph`, `.heading[1]`, `.list.checklist`, `.bookmark.link`, …).\n\nUse it wherever typography is driven by a channel other than the constructor config: a per-region CSS rule, or `editor.tokens.set({ [BLOK_FONT_SIZE_TOKENS.paragraph]: '18px' })` at runtime. Then the custom property names never have to be hand-copied, and a rename is a compile error instead of a silent no-op.",
      },
      {
        name: "version",
        type: "string",
        description:
          "A named export of the package root (`import { version } from '@bloklabs/core'`), not a property of the editor instance. It is the running editor version, the same value stamped into `OutputData.version`.",
      },
      {
        name: "PendingBlok",
        type: "{ isReady; isRendered; destroy(); theme; width; placeholder; tokens; i18n }",
        description:
          "A type exported from the package root (`import type { PendingBlok } from '@bloklabs/core'`), not a property of the editor instance.\n\nIt is the surface guaranteed to exist synchronously between `new Blok(config)` and `isReady` resolving. Blok builds its module APIs (`blocks`, `caret`, `history`, `readOnly`, …) asynchronously, so reading them earlier returns `undefined`.\n\n`PendingBlok` declares only the eight members listed here. That turns the window into a compile error instead of an `undefined` at runtime: `const pending: PendingBlok = new Blok(config); const editor = await pending.isReady;`.",
      },
      {
        name: "isReady",
        type: "Promise<Blok>",
        description:
          "Promise that resolves with the ready editor instance. The API namespaces below (`blocks`, `caret`, `history`, `readOnly`, …) are built asynchronously. They are `undefined` until it resolves, so type the reference you hold during that window as `PendingBlok`.",
      },
      {
        name: "isRendered",
        type: "boolean",
        description:
          "Synchronous render-readiness flag. It is true once the current render batch has landed in the DOM, and it mirrors the `data-blok-rendered` wrapper attribute. It is false before the first render and while a re-render is in flight. It complements the async `isReady` and `onReady`: no await or callback is needed, so mount state can be polled synchronously.",
      },
      { name: "blocks", type: "Blocks", description: "Blocks API module" },
      { name: "caret", type: "Caret", description: "Caret API module" },
      { name: "history", type: "History", description: "History API module" },
      { name: "saver", type: "Saver", description: "Saver API module" },
      {
        name: "toolbar",
        type: "Toolbar",
        description: "Toolbar API module",
      },
      {
        name: "inlineToolbar",
        type: "InlineToolbar",
        description: "Inline toolbar API module",
      },
      { name: "tools", type: "Tools", description: "Tools API module" },
      {
        name: "uploader",
        type: "Uploader",
        description: "Uploader API module for asset uploads routed by asset kind",
      },
      { name: "events", type: "Events", description: "Events API module" },
      {
        name: "listeners",
        type: "Listeners",
        description: "Listeners API module",
      },
      { name: "notifier", type: "Notifier", description: "Notifier API module" },
      {
        name: "sanitizer",
        type: "Sanitizer",
        description: "Sanitizer API module",
      },
      {
        name: "selection",
        type: "Selection",
        description: "Selection API module",
      },
      {
        name: "marks",
        type: "Marks",
        description: "Marks API module for range-aware inline-mark operations",
      },
      { name: "styles", type: "Styles", description: "Styles API module" },
      { name: "tooltip", type: "Tooltip", description: "Tooltip API module" },
      { name: "readOnly", type: "ReadOnly", description: "ReadOnly API module" },
      { name: "ui", type: "Ui", description: "UI API module" },
      { name: "theme", type: "Theme", description: "Theme API module" },
      { name: "width", type: "Width", description: "Width API module" },
      { name: "title", type: "Title", description: "Page title API module" },
      {
        name: "placeholder",
        type: "Placeholder",
        description: "Placeholder API module",
      },
      {
        name: "tokens",
        type: "Tokens",
        description: "Runtime theme-tokens API module",
      },
      {
        name: "i18n",
        type: "EditorI18n",
        description:
          "I18n API module. It has everything a tool gets through `api.i18n`, plus `update()`",
      },
      {
        name: "config",
        type: "Readonly<Pick<BlokConfig, 'linkPaste' | 'link'>>",
        description:
          "Read-only view of selected editor configuration: the `link` and `linkPaste` options this instance was created with. A custom inline or link tool reads the host's link policy from here (as `api.config`) instead of working it out again.",
      },
      {
        name: "rectangleSelection",
        type: "{ cancelActiveSelection(): void; isRectActivated(): boolean; clearSelection(): void; startSelection(pageX: number, pageY: number, shiftKey?: boolean): void; endSelection(): void }",
        description:
          "Drag-select (rubber-band) control. It is also reachable inside a tool as `api.rectangleSelection`.\n\n- `startSelection(pageX, pageY, shiftKey?)` begins a rubber-band from page coordinates.\n- `endSelection()` resets the drag state and hides the overlay.\n- `isRectActivated()` reports whether a rubber-band is currently active.\n- `clearSelection()` drops the active flag.\n- `cancelActiveSelection()` aborts a selection in progress (clear + end).\n\nAnother selection system, for example table cell selection, calls it when it takes priority.",
      },
    ],
  },
  {
    id: "config",
    title: "Configuration",
    description:
      "The configuration object passed to the Blok constructor. It is formally split into two types.\n\n- `BlokMountOptions` holds the options that are fixed for the life of the instance (holder, tools, i18n, and so on).\n- `BlokState` holds the live fields: `readOnly` (including `hideControls`), `hideToolbar`, `toolbarPosition`, `inlineToolbar`, and the editor callbacks `onChange`, `onSave`, `onEnter`, `onSubmit`, `onBeforeRender` and `onAfterRender`.\n\nEvery `BlokState` field maps to a documented runtime setter (`readOnly.set`, `toolbar.setHidden`, `toolbar.setPosition`, `tools.setInlineToolbar`, `handlers.set`). Changing one never requires recreating the editor. The React, Vue, Svelte, Solid and Angular adapters react to these props and inputs in place.\n\nCallback presence is itself load-bearing: an `onSubmit` turns Enter into serialize-and-submit, and an `onSave` arms the change pipeline. That is why `handlers.set` also accepts `undefined`, to unset one.\n\n`BlokConfig = BlokMountOptions & BlokState`, so existing code compiles unchanged.",
    example: `import { Blok, type BlokConfig } from '@bloklabs/core';
import { Paragraph, Header } from '@bloklabs/core/tools';

const config: BlokConfig = {
  holder: 'editor',
  tools: {
    paragraph: Paragraph,
    header: { class: Header, placeholder: 'Enter a heading' },
  },
  placeholder: 'Start writing...',
  minHeight: 300,
  defaultBlock: 'paragraph',
  data: {
    blocks: [
      { id: '1', type: 'paragraph', data: { text: 'Hello!' } }
    ]
  },
  readOnly: false,
  onChange: (api, event) => {
    console.log('Content changed', event);
  },
};

const editor = new Blok(config);`,
    table: [
      {
        option: "holder",
        type: "string | HTMLElement",
        default: "'blok'",
        description: "Container element ID or reference",
      },
      {
        option: "tools",
        type: "Record<string, ToolConstructable | ToolSettings>",
        default: "{}",
        description:
          "Available block and inline tools. Nothing is registered by default. The `{}` default leaves only Blok's internal tools (`stub`, `delete`, `copyLink`, `convertTo`), so a bare `new Blok({ holder })` cannot render even a paragraph.\n\nTwo ready-made bundles are exported from `@bloklabs/core/full`.\n\n- `defaultTools` holds paragraph, header and list, all with `inlineToolbar: true`.\n- `allTools` holds `defaultTools` plus quote, callout, code, toggle and every inline tool.\n\nSetting `toolbox: false` on a tool keeps it registered, so existing blocks still render and blocks.insert() still works. It removes the tool from every user-insertion path: the + / slash menu, the convert menu, and its keyboard shortcut. That is useful for permission gating.\n\nYou can flip it at runtime via `tools.update(name, { toolbox })`. The React, Svelte and Solid adapters apply changes to the `tools` prop's `toolbox` values automatically. So a permission change never requires recreating the editor.",
      },
      {
        option: "tunes",
        type: "string[]",
        default: "undefined",
        description:
          "Names of block tunes added to every block tool that does not declare its own `tunes` set. The tune classes themselves must be registered in `tools` (a class with `static isTune = true`).",
      },
      {
        option: "placeholder",
        type: "string | false",
        default: "false",
        description:
          "Placeholder text handed to every block of the default tool. It reaches every block, not only the first, and not only while the document is empty. With the built-in paragraph it is visible whenever a block is empty and focused.\n\nNote that `false` (also the default) does not remove the placeholder. The paragraph tool then falls back to its own built-in localized text (\"Write something or press / to select a tool\").\n\nTo blank it, give the default tool an empty placeholder of its own: `tools: { paragraph: { class: Paragraph, placeholder: '' } }`.",
      },
      {
        option: "pageTitle",
        type: "boolean | TitleConfig",
        default: "false",
        description:
          "Turns on the page title and its icon above the first block. `true` uses the defaults. An object is a `TitleConfig`, described in the Title API section.\n\nIt is read once, when the editor is created. Later changes go through `editor.title`.\n\nWhen it is off, nothing is drawn. A saved `title` and `icon` still load and save unchanged.",
      },
      {
        option: "minHeight",
        type: "number",
        default: "300",
        description:
          "Height in px of the editor's bottom clickable zone",
      },
      {
        option: "captureClicksBelowEditor",
        type: "boolean",
        default: "false",
        description:
          "Opt-in: clicks on the host page below the editor append a block, with zero layout footprint. Pair it with `minHeight: 0` to remove the bottom zone entirely.\n\nOnly clicks landing on the empty background of an element that contains the editor count. Clicks on your own content rendered below are ignored. Propagation is never stopped, so host click handlers keep working alongside.",
      },
      {
        option: "inlineEmoji",
        type: "boolean",
        default: "true",
        description:
          "Inline emoji menu. Typing `:` followed by a name in a text block opens it, for example `:fire`. Picking an emoji replaces the typed `:query` with the character.\n\nThe colon opens the menu only at the start of a word. That means at the start of the block, or right after a space. `10:30`, `http://` and `Note: this` do not open it. At least one character must follow the colon.\n\nTyping a closing `:` can insert the emoji right away. That only happens when the query is an exact shortcode. `:fire:` gives 🔥 without the menu ever opening. Any other query is left as typed text.\n\nEscape closes the menu. It leaves the typed text unchanged. The page does not scroll while the menu is open. The menu's own grid still scrolls.\n\nThe menu has no search field, no random button, and no remove button. It also has no curated section. Those stay on the Callout tool's own emoji picker, which this option does not affect.\n\n`false` turns the menu off. An absent key keeps it on.",
      },
      {
        option: "recentBlocks",
        type: "boolean | { storageKey: string }",
        default: "true",
        description:
          "The \"Suggested\" group on top of the insert menu: the last four blocks the person picked. The group is empty before the first pick.\n\nBlok keeps the names of those menu entries, and nothing else, in the browser's `localStorage`. Set `false` to store and show nothing. Pass `{ storageKey }` to use your own key, for example one per signed-in person, or to clear it when they sign out.",
      },
      {
        option: "find",
        type: "boolean | FindConfig",
        default: "true",
        description:
          "Find in page. Cmd/Ctrl+F inside the editor opens Blok's own find bar instead of the browser's. The bar opens at the top right of the window, where browsers put their own find bar, and stays above everything on the page. If you select short, single-line text in the editor or a host field, such as a page title, the bar starts searching for it.\n\nPass an object to choose where the bar sits, for example `find: { placement: 'bottom-center', offset: { y: 24 } }`. `placement` is `top-end` (the default), `top-start`, `top-center`, `bottom-end`, `bottom-start` or `bottom-center`. `start` and `end` follow the editor's text direction.\n\n`offset` is the distance in pixels from those window edges. Use it to clear your own fixed UI, such as a header. The bar is fixed there: people using the editor cannot move it.\n\nMatching is loose by default.\n\n- Case is ignored. The `Aa` button (Alt+C) turns on match case.\n- Accents are ignored, so `cafe` finds `café`.\n- Curly and straight quotes match each other. So do the different dashes.\n- A run of spaces matches a single space.\n- The `ab` button (Alt+W) keeps only whole-word matches.\n\nA match can run across bold, italic and links. It never spans two blocks or two table cells. Search covers text across the host page and all Blok editors, including read-only content, code blocks, table cells and the children of collapsed toggles.\n\nEnter and Shift+Enter move to the next and previous match, and so do the Down and Up arrows in the search field. Cmd/Ctrl+G and F3 do the same, and Shift makes them go back. A counter shows your place, such as `3 of 12`. A strip under the field marks where each match sits on the page. Click it to jump there.\n\nTyping never opens a collapsed toggle, but the matches inside it still count. Moving to one of them opens its toggle. That goes for the keys, the arrow buttons and the match map. In an editable editor this is a normal change, the same as clicking the toggle's arrow. It is saved and can be undone.\n\nEscape closes the bar and selects the current match only when it is editable text in this editor. Typing then replaces it. Pressing Cmd/Ctrl+F again while the bar has focus selects the search text. It does not open the browser's find.\n\nOpen replace with the Replace button, the two arrows in a loop next to the close button, with Cmd+Option+F on macOS, or with Ctrl+H elsewhere. The bar opens down and shows the replace field, with Replace all and Replace under it.\n\nIn the replace field, Enter replaces the current match if it is in this editor, then moves to the next one. Cmd/Ctrl+Enter replaces every editable match in this editor as a single undo step. Text elsewhere on the page is never replaced. Replace is not available in read-only mode.\n\nWhile you type a replacement, editable text in this editor shows the result before you replace. Each match is gray and struck out. The replacement comes right after it and carries the match's highlight. Lines wrap the way they will. The preview is not saved, is not part of undo, and cannot be clicked.\n\nMatches are painted with the CSS Custom Highlight API. No markup is added to your content, so finding never changes the document. In a browser without that API the matches get no fill. Only the round ends of each match show, and stepping still works. The colors are theme tokens, listed in the Styles API section.\n\nCmd/Ctrl+F in your own page's fields, such as a page title or a search box, opens Blok's find too, and so does Cmd/Ctrl+F with nothing focused. A field that handles Cmd/Ctrl+F itself and calls `preventDefault()` keeps it. With several editors, it goes to the one used last. `false` leaves Cmd/Ctrl+F to the browser everywhere. An absent key keeps find on.",
      },
      {
        option: "defaultBlock",
        type: "string",
        default: "'paragraph'",
        description: "Default block type",
      },
      {
        option: "data",
        type: "OutputData | LooseOutputData | null",
        default: "undefined",
        description:
          "Initial data to render. The loose wire shape is accepted: `null` values for block `data`, `id`, or `time` (common in backend DTOs) are normalized at the boundary. A whole-document `null` is also accepted and normalized to an empty document.\n\nSo you can pass nullable controlled state straight through, without a `value ?? { blocks: [] }` guard.",
      },
      {
        option: "dataModel",
        type: "'legacy' | 'hierarchical' | 'auto'",
        default: "'auto'",
        description:
          "Input/output data model. 'auto' detects the format of the data you render and preserves it on save. 'legacy' always uses the nested `items[]` structure. 'hierarchical' always uses flat blocks with `parent`/`content` references.",
      },
      {
        option: "sanitizer",
        type: "SanitizerConfig",
        default: "{}",
        description:
          "Editor-wide default sanitizer allowlist. Blok composes it with each tool's own `sanitize` rules. It applies on save, on render, on paste and on copy of selected blocks.",
      },
      {
        option: "readOnly",
        type: "boolean | { hideControls?: boolean }",
        default: "false",
        description:
          "Enable read-only mode. Pass `{ hideControls: true }` to also hide the hover toolbar, block settings, and inline toolbar. Live field: change it at runtime via `readOnly.set(state, { hideControls })`. The same instance flips modes in place, preserving caret, undo history and scroll.",
      },
      {
        option: "onChange",
        type: "(api: API, event: BlockMutationEvent | BlockMutationEvent[]) => void",
        default: "undefined",
        description:
          "Change callback function. The event argument carries the mutation that occurred, or an array of them when several fire at once.\n\nLatency is bounded, so it is safe to drive UI from. The first change of an idle document arrives on the next microtask, in the same frame the user typed in. The changes after it are coalesced into one further call at the end of a short batch window, and later changes never extend that window.\n\nEach event's `detail.origin` says who made the change. It is `'local'` for this tab, including its undo and redo, `'tab'` for another tab of this browser, and `'remote'` for a collaborator.\n\nLive field: install, replace or unset it at runtime via `handlers.set({ onChange })`. Its presence, together with `onSave`, is what arms Blok's change-observation pipeline at all.",
      },
      {
        option: "onSave",
        type: "(data: OutputData, api: API) => void",
        default: "undefined",
        description:
          "Reactive save callback. It fires automatically with the full serialized content on every batched content change, so you do not have to call save() by hand.\n\nIt rides the trailing edge of the batch window only. Unlike onChange it never leads the window, because serializing the whole document is too expensive to front-run the batch with.\n\nLive field: install, replace or unset it at runtime via `handlers.set({ onSave })`. Its mere presence makes Blok serialize the document once per change batch.\n\nWith tab sync, only the tab you are working in calls it. In background tabs, read the document with `editor.save()`.",
      },
      {
        option: "onReady",
        type: "(blok?: Blok) => void",
        default: "undefined",
        description:
          "Fires once when the editor becomes ready, receiving the fully-initialized Blok instance",
      },
      {
        option: "onEnter",
        type: "(event: KeyboardEvent, api: API) => boolean | void",
        default: "undefined",
        description:
          "Fires when Enter is pressed in a block, before Blok splits it or creates a new one. Return true to mark it handled, and Blok suppresses its default block split or create (the native newline is still prevented).\n\nIt never fires for tools with enableLineBreaks, or while a popover or toolbar owns Enter, or for a soft-line-break Shift+Enter. The one exception is iOS: Safari reports Shift+Enter for a sentence-ending '. ', and Blok creates a block, so the hook fires there too.\n\nIt suits chat inputs (\"Enter sends\"). Pair it with the paragraph tool's preserveBlank config instead of subclassing Paragraph.\n\nLive field: install, replace or unset it at runtime via `handlers.set({ onEnter })`.",
      },
      {
        option: "onSubmit",
        type: "(data: OutputData, api: API) => void",
        default: "undefined",
        description:
          "Fires with the full serialized OutputData on the Enter that would otherwise create or split a block, the \"Enter sends\" gesture. Blok serializes the document and suppresses the default split, so you do not wire save() into onEnter by hand.\n\nIt inherits every onEnter escape. When both are set, an onEnter that returns true takes precedence and suppresses onSubmit.\n\nLive field: install, replace or unset it at runtime via `handlers.set({ onSubmit })`. Pass `undefined` to restore Blok's default Enter (split the block) without recreating the editor.",
      },
      {
        option: "onError",
        type: "(error: Error, context: { source: 'save' }) => void",
        default: "undefined",
        description:
          "Fires when an editor operation fails that Blok would otherwise only log. Today the sole source is serialization. Both the debounced auto-save and an explicit save() route through it.\n\nA failed save() rejects with the underlying error and never resolves with undefined, so wrap explicit saves in try/catch. onError additionally surfaces failures of the debounced auto-save, which has no promise of its own.",
      },
      {
        option: "onBeforePaste",
        type: "(html: string) => string | null",
        default: "undefined",
        description:
          "Transforms the raw `text/html` clipboard payload before any Blok preprocessing or sanitization, so you no longer need a capture-phase paste interceptor.\n\n- Return the HTML to feed into the rest of the paste pipeline.\n- Return null to skip the HTML path and fall through to plain text.\n\nEverything below runs after your hook. Blok normalizes what other apps put on the clipboard.\n\nCopy an answer out of ChatGPT, Claude or Gemini, or a page out of Notion or Google Docs. It arrives as real blocks, not one flat paragraph. That means headings, lists, tables, quotes and code.\n\nChatGPT and Gemini get a dedicated pre-pass on top, because each hides meaning in markup the sanitizer would otherwise drop.\n\n- ChatGPT ships no MathML. So a formula's LaTeX is recovered from its source attribute and rebuilt as an equation.\n- Its code blocks are also de-duplicated. Each one renders as a nested editor.\n- Gemini's code language is read off the label it prints above the block.\n\nClaude has no pre-pass of its own: its answers are already semantic HTML, so they come through the standard HTML and markdown paths.",
      },
      {
        option: "onBeforeRender",
        type: "(blocks: OutputBlockData[]) => OutputBlockData[]",
        default: "undefined",
        description:
          "Transforms the blocks array just before it is rendered. It runs on the initial render, on every `blocks.render()` call, and on the repaints Blok performs itself. Those repaints are a runtime `i18n.update()` and the read-only fallback re-render.\n\nIt receives the raw saved blocks, before format analysis or hierarchical expansion, and returns the blocks to render. That way app-specific data migrations run inside Blok instead of ahead of it.\n\nIt must therefore be idempotent: those repaints feed it blocks it has already transformed. Live field: install, replace or unset it at runtime via `handlers.set({ onBeforeRender })`.",
      },
      {
        option: "onAfterRender",
        type: "(api: API) => void",
        default: "undefined",
        description:
          "Fires after each render batch lands in the DOM: the initial render, every `blocks.render()`, and the repaints Blok performs itself.\n\nThose are a runtime `i18n.update()` locale or messages change, and a `readOnly.set()` toggle that falls back to a full re-render because a mounted tool does not support in-place read-only.\n\nUse it for post-render side effects such as scroll restoration or attaching observers. Keep those extra triggers in mind if you count renders. Distinct from onReady, which fires once when the editor first becomes ready.\n\nLive field: install, replace or unset it at runtime via `handlers.set({ onAfterRender })`.",
      },
      {
        option: "autofocus",
        type: "boolean",
        default: "false",
        description:
          "If true, sets the caret in the first block once the editor is ready",
      },
      {
        option: "scrollToBlock",
        type: "{ topOffset?: number }",
        default: "undefined",
        description:
          "Blok always smooth-scrolls to the block whose id matches the page URL hash (`#<blockId>`) once blocks are rendered. That includes blocks rendered later via `blocks.render()`. This option only tunes that behavior: `topOffset` (default 0) reserves space above the block for a sticky header.",
      },
      {
        option: "inlineToolbar",
        type: "string[] | boolean",
        default: "true",
        description:
          "Default inline toolbar for all tools. An array restricts it to the listed inline tools, and false disables it.\n\nThe array picks which tools appear, never where. The toolbar always renders the built-ins in one fixed order (convert, color, bold, italic, underline, clear formatting, link, strikethrough, inline code, equation, sup/sub). Any custom inline tool is appended after them, in registration order.\n\nLive field: reconfigure it at runtime via `tools.setInlineToolbar(config)`.",
      },
      {
        option: "hideToolbar",
        type: "boolean",
        default: "false",
        description:
          "Hide the hover block toolbar (plus button / drag handle) and collapse the editor gutter reserved for it. The keyboard \"/\" menu keeps working. Live field: flip it at runtime via `toolbar.setHidden(hidden)`.",
      },
      {
        option: "toolbarPosition",
        type: "'left' | 'right'",
        default: "'left'",
        description:
          "Which side of the content column the floating block controls (plus button and drag/settings handle) occupy. `'right'` moves both the controls and the gutter reserved for them to the editor's inline-end side. The start gutter collapses and an equal one opens at the end, so the text reclaims the space the controls used to occupy.\n\nThe values name the LTR-physical side and are applied through logical properties, so an RTL editor mirrors them. No effect while `hideToolbar` is on, or in chromeless read-only, because there are no controls to place.\n\nLive field: move them at runtime via `toolbar.setPosition(position)`.",
      },
      {
        option: "i18n",
        type: "I18nConfig",
        default: "undefined",
        description:
          "Internationalization config (locale plus message dictionary). Live field: switch language at runtime via `i18n.update({ locale, messages })`.\n\nThe editor relabels in place, so caret and undo history survive a language switch. `defaultLocale` is the exception and stays mount-only.\n\nCustom tool titles are localizable by registration name, for example a `fileLink` tool via `messages: { 'toolNames.fileLink': '…' }`, or via a `titleKey` in the tool's toolbox entry.",
      },
      {
        option: "uploader",
        type: "BlokUploader",
        default: "undefined",
        description:
          "Editor-level uploader for every media asset, routed by asset kind rather than by tool. `uploadByFile(file, { kind, tool })` and `uploadByUrl(url, { kind, tool })` receive `kind: 'image' | 'video' | 'audio' | 'file'`, so one implementation serves the image, video, audio and file blocks.\n\nThat includes assets a tool owns outside its own media family, such as the audio block's cover art (`kind: 'image'`, `tool: 'audio'`), which has no tool-level uploader of its own.\n\nA tool-level uploader (`tools.image.config.uploader`) stays authoritative for its own kind and takes precedence. This one is the fallback. Without either, assets become `blob:` URLs that do not survive a reload.\n\n`shouldUploadUrl(url, ctx)` decides whether a pasted image URL is uploaded with `uploadByUrl` (`true`) or kept as it is (`false`). Blok asks it for an `<img>` in pasted HTML, and for a bare image URL pasted and then embedded from the link menu.\n\n- `ctx` is `{ kind, tool, source, copiedFromBlok }`. `source` is `'html'` or `'url'`.\n- `copiedFromBlok` says the `<img>` carried the mark Blok puts on images it copies. Any web page can write that mark into the clipboard, so use it as a hint only.\n- Blok asks only the uploader that would upload the URL. A `data:` URL is never asked about. It always gets the same checks as a picked file, mark or not.\n- Without `shouldUploadUrl`, an image Blok copied keeps its URL, any other pasted `<img>` is uploaded, and a bare URL is kept. A bare GIF URL may still become a video.\n- When `shouldUploadUrl` throws or answers something other than a boolean, an unmarked `<img>` is uploaded and the rest is kept.\n- A kept URL must still be http or https. A kept GIF is not turned into a video.",
      },
      {
        option: "media",
        type: "MediaConfig",
        default: "undefined",
        description:
          "Convert every uploaded photo into several formats. The editor then shows the best format each browser supports. It is off until you list formats.\n\n- `formats.image` takes `'avif'`, `'webp'`, `'jpeg'` and `'png'`.\n- The order you write does not matter. Blok stores and renders the formats best first.\n- The most compatible format becomes `url`, so readers that ignore `variants` still work.\n- A format the browser cannot encode is skipped. When no JPEG or PNG was made, the original file is kept as the fallback.\n- A transparent image never gets a JPEG.\n\nEach format is a separate upload. Your uploader receives `variant: { mimeType, role }` in its context.\n\n`convert(file, formats, ctx)` replaces the built-in converter. Return `null` to use Blok's own.\n\nVideos work differently, because converting them takes time.\n\n- `formats.video` takes `'av1'`, `'webm'` and `'mp4'`.\n- The original plays at once. Each format is made in the background, most compatible first, and added when it is ready.\n- Once an MP4 exists it becomes `url`. Until then the original stays as `url`.\n- While a video converts, closing the page shows the browser's \"Leave site?\" dialog.\n- A track whose codec already fits the format is copied as it is, with no quality loss. 10-bit and 4:4:4 video is always re-encoded, because not every browser plays it.\n- Videos longer than `maxTranscodeDuration` seconds (default 600) are never re-encoded. They get only the formats their tracks can be copied into.\n\nBlok does not bundle the video converter, because it is MPL-2.0. Install `mediabunny` and pass `mediabunny: () => import('mediabunny')`. Without it, video formats come only from `convert`.",
      },
      {
        option: "server",
        type: "string",
        default: "undefined",
        description:
          "Base URL of a service speaking Blok's upload and unfurl contracts, such as `https://blok.myapp.com`, or a same-origin path like `/api/blok`. It is shorthand only.\n\nIt fills in `uploader`, the bookmark tool's `endpoint`, `link.unfurl`, `linkPaste.checkEmbed` and the file tool's `previewEndpoint` when you have not set them yourself, and anything you set explicitly wins. That is what lets you take the service for link previews while uploading into your own S3, with no bridging code.\n\nIt does not configure document storage. Your documents stay yours. See `persistence`.",
      },
      {
        option: "ticket",
        type: "string",
        default: "undefined",
        description:
          "Endpoint in your app that mints a short-lived access pass for the signed-in user, answering `{ \"ticket\": \"<pass>\" }`. You need it whenever the routes check passes: a standalone service run with `--auth ticket`, or routes inside your own app run with `Auth = \"ticket\"`. With `Auth` set to `none` or `proxy`, no pass is read.\n\nThe editor caches the pass and replaces it ahead of expiry rather than at it, so no request arrives already invalid. Uploads and link previews share the same pass. `@bloklabs/server/ticket` exports `blokTicket()` for minting it, and a .NET backend uses `BlokTicket.Create` from `Blok.Server`. Any other backend can sign one with its own JWT library. The header must then be exactly `{\"alg\":\"HS256\",\"typ\":\"JWT\"}`, because the server compares it byte for byte.",
      },
      {
        option: "persistence",
        type: "{ load(): Promise<OutputData | PersistedDocument | null>; save(data: OutputData, ctx: SaveContext): Promise<SaveResult | void>; onError?(error: unknown): void }",
        default: "undefined",
        description:
          "Load the document on mount and save it as it changes, against your own endpoint. The Blok service stores no documents. It takes two callbacks rather than a URL, because the endpoint shape, its auth and the document id are yours.\n\nSaves never run in parallel, and only the newest pending document follows the one in flight. So a slow save finishing after a fast one cannot bring stale content back. Loading only happens when you passed no `data`, and setting `onSave` yourself wins.\n\n`load` may answer with a version alongside the document. Each `save` is told the version it is overwriting and may report the one it wrote. Blok only carries that version between the two calls, so your endpoint stays the only place a stale write is detected.",
      },
      {
        option: "collaboration",
        type: "{ doc: string; user?: { name: string; color?: string }; offline?: boolean; offlineScope?: string; socketFactory?: (url: string, protocols: string[]) => WebSocketLike }",
        default: "undefined",
        description:
          "Real-time multiplayer editing against the sync service `server` points at. Two editors opened on the same `doc` see each other's edits live.\n\n`doc` is the shared document id, and it becomes one path segment of the sync URL. It must therefore be a single path segment: no `/`, no encoded slash, no `.` or `..`. Anything else is refused at construction rather than failing at the door.\n\n`user` is the display identity the other people see. It is the name on their avatar, and the color of their cursor and of the small face parked in the margin beside the block they are in. It is also what the `user: { id }` option, which records edit attribution, gets named by.\n\nSet both and peers can read \"Last edited by <name>\" on the blocks you edited, because the id rides into the presence state alongside that name. The name is published to the room. `user.name` is not, so a host that sets only `user.name` names itself and nobody else.\n\nEveryone in the room also sees when you were last active, alongside where your cursor is. Set neither and you are present as an anonymous avatar with no id published at all.\n\n`color` is HEX only (`#rgb`, `#rrggbb`, with or without alpha). Anything else is replaced with a color from the built-in palette.\n\n`offline` keeps a copy of the document in that browser, so edits made while disconnected survive a reload. It is off by default, because it writes document content into browser storage, and it is dropped whenever the service resets the document.\n\nIt requires `offlineScope`, an opaque stable id for the signed-in account. Browser storage belongs to the browser rather than to a person, so without a partition the next person on a shared profile is handed the previous one's document.\n\nIt is never an authorization claim, because the server never sees it, and it is never the display identity. Do not derive it from anything that rotates: a new partition on every refresh strands every copy before it.\n\nIt requires `server`, and is mutually exclusive with `persistence`. The sync service owns the whole document round-trip, so a second load/save pair would give the document two owners. Both pairings are refused at construction.\n\nAbsent, it costs nothing: Blok opens no socket. Mount-only: changing it means recreating the editor.\n\n- React, Vue, Svelte and Solid take it as a `collaboration` prop.\n- Angular takes it as the `[collaboration]` input.\n\nConnection state and the people present arrive on the `collaboration:status` event.",
      },
      {
        option: "documentId",
        type: "string",
        default: "undefined",
        description:
          "Your app's id for this document. Tabs of one browser that show the same `documentId` stay in sync live, with no server.\n\nUse the id your app already loads and saves the document by, such as a route param or a record key. It must be unique across the whole site. An empty string is refused, and `isReady` rejects.\n\nWithout it, Blok uses the `id` it writes into saved data, plus the page path. That only covers a document that `persistence` loads or saves.\n\nMount-only: to show another document, recreate the editor. The Tab sync guide covers where the id comes from.",
      },
      {
        option: "tabSync",
        type: "boolean | { settings?: boolean }",
        default: "true",
        description:
          "Live sync between the tabs of one browser. It is on by default.\n\n- `false` turns it off.\n- `{ settings: false }` keeps document sync but stops syncing locale, theme mode, contrast mode and width.\n\nIt never runs with `collaboration`, whose server already syncs every tab. Mount-only: changing it means recreating the editor.",
      },
      {
        option: "theme",
        type: "'auto' | 'light' | 'dark'",
        default: "'auto'",
        description:
          "Color theme; 'auto' follows the OS preference via prefers-color-scheme",
      },
      {
        option: "onThemeChange",
        type: "(resolvedTheme: ResolvedTheme) => void",
        default: "undefined",
        description:
          "Fires with the resolved theme ('light' or 'dark') whenever it changes. That covers the OS preference flipping while `theme` is 'auto', and `theme.set()` changing what the theme resolves to. It does not fire on initialization, and it does not fire when a `theme.set()` leaves the resolved theme unchanged.\n\nIt is a core config option, not an adapter-only prop. The framework adapters expose the same callback as the `onThemeChange` prop, the `theme-change` emit and the `themeChange` output.",
      },
      {
        option: "contrast",
        type: "'auto' | 'high' | 'normal'",
        default: "'auto'",
        description:
          "High-contrast colors, for either theme. 'auto' turns them on when the OS asks for more contrast (prefers-contrast: more).\n\n'high' and 'normal' pin it. Blok then writes `data-blok-contrast` on `<html>`, like `data-blok-theme`.",
      },
      {
        option: "onContrastChange",
        type: "(resolvedContrast: ResolvedContrast) => void",
        default: "undefined",
        description:
          "Fires with the resolved contrast whenever it changes: the OS setting flipping while `contrast` is 'auto', or `contrast.set()` changing what it resolves to. It does not fire on initialization. The adapters expose it as the `onContrastChange` prop, the `contrast-change` emit and the `contrastChange` output.",
      },
      {
        option: "link",
        type: "{ target?: string; rel?: string; transformHref?: (href: string) => string; transform?: (context: LinkTransformContext) => LinkTransformResult | void; unfurl?: { endpoint: string; headers?: Record<string, string> | (() => Promise<Record<string, string>>) } }",
        default: "undefined",
        description:
          "Controls the anchors Blok creates, instead of post-processing the rendered DOM. It applies on every path that produces an `<a>`: the Link inline tool, `blocks.render()` (anchors coming from stored block HTML) and paste.\n\n- `target` defaults to '_blank' and `rel` to 'nofollow'.\n- `transform` is the superset and supersedes `transformHref`, which is then ignored.\n  - It receives the href, text and element, and may return `href`, `target`, `rel` and extra `attributes`.\n  - Omitted fields fall back to the shorthand defaults, including the same-page `_self` rule.\n\nBoth must be idempotent: on the render and paste paths they re-run against already-transformed anchors on every render.\n\n`unfurl` feeds the Recents list in the Link field. That list shows the last 3 web links you added. Each one is a row with the page title and the site name under it.\n\n- `unfurl` takes `{ endpoint, headers? }`, the same contract as the bookmark tool's `endpoint`.\n- Blok looks each link up once and reads `meta.title`. `server` fills `unfurl` in for you.\n- Without it, a recent link shows its site name in place of the page title.\n- Page pictures and site icons are not shown.\n- The list lives in the browser's localStorage under `blok-recent-links`.",
      },
      {
        option: "linkPaste",
        type: "{ allowGenericEmbed?: boolean; allowedEmbedOrigins?: string[]; blockedEmbedOrigins?: string[]; genericEmbedClickToLoad?: boolean; checkEmbed?: (url: string) => Promise<{ verdict: 'allowed' | 'blocked' | 'insecure' | 'unknown' }>; hostAliases?: string[] }",
        default: "undefined",
        description:
          "Notion-style link-paste behavior. Set `allowGenericEmbed: true` to also offer \"Create embed\" (framed in a sandboxed iframe) for https URLs that match no registered embed provider. The URL must start with `https://`. The default keeps Blok's registry-only embed guarantee.\n\n`allowedEmbedOrigins` is the fine-grained middle ground: hostnames (`dashboards.example.com`) or wildcard subdomain patterns (`*.internal.example.dev`) that may be framed as generic embeds. A stored generic embed matching neither renders as a safe clickable link card instead of an iframe, so the URL stays visible without being framed.\n\nPaste a URL while text is selected, and the selected text becomes a link to it. No menu opens.\n\nA pasted link to an image, video or audio file stays a link too. Its menu offers to embed it as an image, video or audio block, even for a link to your own site.\n\n`hostAliases` lists other hostnames (or `*.` wildcards) that count as your own site, next to the page's hostname. A pasted link to your own site never offers \"Create bookmark\". If no other choice is left, no menu opens.\n\nA generic embed is framed with a strict sandbox: no cookies or storage of its own, no `allow` permissions, no referrer. A generic embed of your own site never frames: the page's hostname, a `hostAliases` entry, or a subdomain or parent domain of either renders as a link card, even when listed in `allowedEmbedOrigins`.\n\n`blockedEmbedOrigins` lists hosts, in the same syntax, that never get a generic embed, even with `allowGenericEmbed: true` or a matching `allowedEmbedOrigins` entry. A wildcard does not cover the bare domain, so list both to block a whole site. Registry providers are not affected.\n\nAn entry in `allowedEmbedOrigins`, `blockedEmbedOrigins` or `hostAliases` may be a host or an origin. Blok trims it, lower-cases it and reads Unicode as punycode.\n\n- Hosts: `good.com`, `*.good.com`, `bücher.de`, or an IPv6 address such as `::1` or `[::1]`.\n- Origins: `https://good.com` or `https://good.com:8443`.\n- In `allowedEmbedOrigins`, a port allows only that port. An entry with a path, another scheme or a user name allows nothing.\n- In `blockedEmbedOrigins` and `hostAliases`, only the host counts. The scheme, port and path are ignored, so an entry blocks at least the host it names.\n\nA generic embed waits for a click. Until the reader presses \"Load content from <host>\", no frame exists and the site gets no request, so it never learns the reader's IP address. The click is not saved. Set `genericEmbedClickToLoad: false` to load generic frames at once.\n\n`checkEmbed(url)` asks your backend before a generic embed is inserted from the paste menu or the embed URL input. `blocked` or `insecure` inserts a bookmark instead, with a short notice. `allowed`, `unknown`, an error, or no answer within 3 seconds inserts the embed. The verdict is never saved and never lifts another rule. With `server` set, Blok calls the server's `GET /frame-check` unless you pass your own.",
      },
      {
        option: "user",
        type: "{ id: string; name?: string }",
        default: "undefined",
        description:
          "Identity of the current editor. Blok stamps `user.id` onto the `lastEditedBy` of every block this user edits, and without it `lastEditedBy` stays null.\n\nAdd `name` and the block settings footer reads \"Last edited by <name>\" with no callback to wire. That name is local only, so peers name you from `collaboration.user.name`. Set both to be named everywhere.\n\nFor other people's ids Blok asks `resolveUser`, and in a collaborative room it also learns names from the peers themselves.\n\nThe id is not private under collaboration: it goes into the shared document as `lastEditedBy`, and, only when `collaboration.user.name` is set too, into the presence state next to that name. That is how peers name each other. Pass an opaque per-document token instead of an internal account key if that matters.",
      },
      {
        option: "resolveUser",
        type: "(id: string) => UserInfo | Promise<UserInfo | null> | null",
        default: "undefined",
        description:
          "Resolves the `lastEditedBy` user id Blok shows in the block settings footer. It may return synchronously or asynchronously. Return null for an unknown user, and Blok falls back to the name that user published to the collaborative room, or to the date alone.\n\nBlok asks at most once per id: it keeps both an answer and an \"I don't know this one\" for the editor's lifetime. A callback that throws or rejects is absorbed rather than breaking the menu, and because that is not an answer, the id is asked about again later.\n\nWiring this callback also means an unauthenticated name from the room is never shown while the lookup is still running.\n\nThe id arrives trimmed and stripped of NUL. One longer than 128 characters is refused rather than passed on.",
      },
      {
        option: "people",
        type: "MentionPeople",
        default: "undefined",
        description:
          "The people \"@\" can mention in text, as in Notion. It is `{ list(), me?(), open?(id) }`.\n\n- `list` returns everyone the menu may offer, as `{ id, name, avatarUrl?, email?, role?, guest?, timeZone? }`. Blok asks once per editor and matches the typed text against the name and the email.\n- The \"@\" menu shows a People section after the dates. Your own row reads \"(You)\": the id comes from `me`, or `user.id` without it. A `guest` gets a Guest badge.\n- A picked person becomes a chip, saved as `<span data-blok-person=\"id\">@Name</span>`. It shows the name `list` gives now, and copies and exports as `@Name`.\n- Hovering the chip shows a profile card with the avatar, `role` and the local time in `timeZone`. Someone else's card has an Email button when `email` is set.\n- A click on the chip calls `open(id)`. Open the person's profile there.\n\nThe same object fits the database's `people` option.",
      },
      {
        option: "dates",
        type: "boolean",
        default: "true",
        description:
          "Whether \"@\" offers dates and a to-do offers \"Add due date\". Set `false` when your app has its own dates. Dates already in the document still show, save and open their picker.",
      },
      {
        option: "notifierPosition",
        type: "NotifierPosition",
        default: "'bottom-center'",
        description:
          "Where the built-in toast container is anchored on screen.",
      },
      {
        option: "notifier",
        type: "(options: NotifierOptions | ConfirmNotifierOptions | PromptNotifierOptions) => void",
        default: "undefined",
        description:
          "Replaces the built-in toast entirely. Blok calls your handler with the same options object instead of rendering its own DOM notification.",
      },
      {
        option: "agent",
        type: "{ assistant?: AgentAssistantConfig; overrides?: ManifestOverrides; versionHistory?: AgentVersionHistory }",
        default: "undefined",
        description:
          "Settings for `editor.agent`. The Agent API section describes it.\n\n- `assistant`: turns on the built-in assistant. It adds `editor.agent.ask()`, the Cmd/Ctrl+J prompt bar and Ask AI in the inline toolbar. It is off when absent.\n  - `model`: your function that calls the LLM. It gets `{ system, messages, tools, signal }` in Anthropic Messages form and returns `{ content, stop_reason }`. An Anthropic `Message` fits as it is.\n  - `request.onStream`: set when Blok can show edits live. Call it with each tool call's input as the reply streams. The Agent API section lists the events.\n  - `name`: shown in announcements, and on the agent's caret during `editor.agent.ask()`. Default `\"AI\"`.\n  - While the model works, the prompt bar shows one status line for the current step, such as `Thinking…`, `Reading the page…`, `Writing a paragraph…` or `Structuring the table cells…`. Custom tools get `Adding a block…` or `Editing a block…`.\n  - Reword any status line with `i18n.messages`. The keys start with `assistant.status.`.\n  - `maxSteps`: model calls allowed per prompt. Default `100`.\n  - `tools`: extra tools the model may call, after the Blok tools. Each is `{ name, description, input_schema, run }`, and names must not start with `blok_`. Blok calls `run(input)` in the browser and sends the returned string to the model; a throw goes back as an error, and the run goes on.\n  - `allowMediaUrl`: a function `(url) => boolean`. It decides if an agent may write a media URL that the editor loads at once. It gets the absolute URL.\n  - Media URLs are image, video, audio and file sources, audio covers, bookmark images and favicons, row covers and files, and page icon pictures. An image inside inline HTML counts too, such as a Markdown image in a sentence.\n  - When `allowMediaUrl` returns `false` or throws, the command fails with `DATA_REJECTED` and nothing is written. `data:` and `blob:` URLs are never checked. Without it, every URL is allowed.\n  - Set `allowMediaUrl` if the document can hold text you do not trust. A prompt hidden in that text can make the agent put page text into an image URL. Loading that image sends the text to another server.\n  - `allowMediaUrl` covers every agent edit in this editor, not only Ask AI. It also runs before your uploader's `uploadByUrl` copies a URL an agent passes, so a refused URL is never fetched. Blok's MCP server checks against a list of allowed origins instead, set with `--media-origins`.\n  - `thinking`: levels the user may pick in the Ask AI bar, as `{ levels, default }`, where `default` is optional and falls back to the first level. The levels are `off`, `low`, `medium`, `high`, `xhigh` and `max`. The picker shows with two or more levels, and the pick reaches your `model` as `request.thinking`.\n  - `actions`: buttons under the empty Ask AI field. Each is `{ label, prompt, context }`, and a press sends `prompt`.\n  - An action's `context` is `selection` (text is selected) or `caret` (no text is selected). Without it the button always shows.\n  - Your `actions` list replaces the built-in one, and `[]` shows none. A page with no text shows none.\n  - The built-in buttons for a selection are Improve writing, Fix spelling and grammar, Make shorter, Make longer, Simplify language and Explain.\n  - The built-in buttons at a caret are Summarize, Find action items, Fix spelling and grammar and Continue writing. @bloklabs/mcp serves the built-in buttons as MCP prompts too, with the same prompt text.\n  - When an answer does not edit the page, the bar shows Insert. It adds the answer under the block as it reads, and Undo takes it out with the rest.\n- `overrides`: hides tools or tool actions from agents, or adds guidance to one tool. Keys are tool names from `tools`. A hidden action is missing from `editor.agent.tools()`.\n- `versionHistory`: your saved versions of this document, as your version history shows them. It is `{ list({ group }), read(version), restore?(version, { expectRevision }), previewRestore?(version, { databases }) }`.\n  - `list` returns versions newest first. `group` is 1, 15 or 60 minutes per version.\n  - Each version is `{ version, savedAt, startedAt?, actors, beforeReset? }`.\n  - `read` returns that version's saved document, or `null`.\n  - With `versionHistory` set, agents can call `history.versions`, `history.read` and `history.changes`. Without it those commands are unavailable.\n  - `restore` does what your Restore button does. It returns `false` when there is no such version.\n  - `expectRevision` is the newest version `list` gave when the agent checked the restore. If the document has moved past it, write nothing and return `\"stale\"`. The agent then gets `STALE`.\n  - A `restore` that ignores `expectRevision` still works.\n  - With `restore`, agents can call `history.restore`. Without it that command is unavailable with reason `host`.\n  - `previewRestore` plans a restore and writes nothing. It returns the sync server's restore preview answer, `{ wouldUndo, guards, fits, frameBytes, limitBytes }`, or `null` when there is no such version. `databases` is `\"keep\"` or `\"restore\"`, as the route takes it.\n  - With `previewRestore`, agents can call `history.previewRestore`. Without it that command is unavailable with reason `host`. The editor cannot work out a preview by itself.\n  - Agents are told to preview before each restore, then to pin the restore to the `revision` the preview batch answered. A restore onto a document that changed since then fails with `STALE`.\n  - Undo does not take a restore back, and Discard in Ask AI keeps it. To go back, restore the version that was current before.\n  - A restore that removes, unlocks or reshapes a database a person locked asks the user first. It fails with `APPROVAL_REQUIRED` when they say no or cannot be asked.\n  - A call that throws is a failed call.\n  - A list or read that fails plainly, with `status` 500 or no `status` and no `retryable`, is asked once more, then reported. A restore is never asked twice.\n  - Agents retry a failed call only when the error has `retryable: true`, or a `status` of 429 or 5xx other than 500 and 501.\n\nFor other providers, `@bloklabs/core/agent-models` ships `agentModel`. Name your provider in `provider`, and it sends the best API that provider serves. It also takes `model` and `send`, `stream` or both. Your `send` posts the body to your backend, which adds the key.\n\nThe providers, grouped by API:\n\n- Anthropic Messages: `anthropic`, `deepseek`, `qwen`, `kimi` and `minimax`.\n- OpenAI Responses: `openai`, `azure` and `xai`. Requests are stateless, with `store: false`.\n- Gemini: `gemini`.\n- Chat Completions: `zai`, `mistral`, `groq`, `ollama`, `openrouter`, `fireworks`, `cerebras`, `sambanova`, `together`, `cohere`, `huggingface`, `vercel`, `litellm`, `lmstudio`, `vllm`, `vertex`, `bedrock` and `yandex`.\n- `openai-compatible` covers any other endpoint that speaks Chat Completions.\n\nFor example: `agentModel({ provider: 'deepseek', model: 'deepseek-v4-pro', stream })`.\n\n`send` returns the provider's reply parsed as JSON, not a fetch `Response`. Pass `context.signal` to `fetch` so Stop cancels the request. `context.model` holds the model id. With `provider: 'gemini'`, your `send` puts it in the request URL.\n\n`stream` posts the body to your backend and returns the provider's streaming reply (SSE) unchanged, as a `Response` or a `ReadableStream`. `agentModel` has already set the provider's stream flag. With `stream` set, every request streams and Ask AI shows edits live.\n\nWith `provider: 'gemini'`, your `stream` posts to `:streamGenerateContent?alt=sse` instead of `:generateContent`. The body is the same. Gemini sends each tool call whole, so its edits apply only when the stream ends, with the fallback fade-in described in the Agent API section.\n\nSome providers need more from your backend:\n\n- `azure`: `model` is your deployment name.\n- `yandex`: send `Authorization: Api-Key …` and put the folder id in the `OpenAI-Project` header. The model is `gpt://<folder>/<model>`.\n- `vertex`: the request needs an OAuth access token.\n- `litellm`: it raises an error on a parameter the model does not support. Set `drop_params` to drop such parameters instead.\n- `vllm`: tools need the server flags `--enable-auto-tool-choice` and `--tool-call-parser`.\n\nThe options also take `maxTokens`, the output token cap, with a default of `16000`. `levels` replaces the request fragment of a level. It is deep-merged into the body, so give the full path, for example `{ high: { reasoning: { effort: 'high', summary: 'auto' } } }`.\n\nThe default fragments per API:\n\n- Anthropic Messages: `output_config.effort`. `off` sends `low`, because some models cannot turn thinking off. It also turns on prompt caching for the system prompt, the tools and the conversation.\n- OpenAI Responses: `reasoning.effort`. `off` sends `low`, because some models refuse `none`.\n- Gemini: `generationConfig.thinkingConfig.thinkingLevel`. `off` sends `LOW`, because some models refuse `MINIMAL`, and both `xhigh` and `max` send `HIGH`. Gemini 2.5 refuses `thinkingLevel`, so pass `levels` with `thinkingBudget` there, for example `{ high: { generationConfig: { thinkingConfig: { thinkingBudget: 8192 } } } }`.\n- Chat Completions: `reasoning_effort`. `off` sends `none`.\n\nEach provider maps the levels to the values it documents. For example, providers that list only `low`, `medium` and `high` leave the field out for `off`. They send `high` for `xhigh` and `max`. Your `levels` still win over these values. Put in `thinking.levels` only the levels your model supports.\n\n`qwen` sends no effort, because each Qwen model takes different values. Set `levels` for your model. `zai` also turns `thinking` on for every level except `off`.\n\n`minimax` turns on adaptive thinking for every level except `off`. `ollama` sends only `none`, for `off`, because older versions refuse other values on many models. Pass `levels` to set an effort. `openrouter` leaves the field out for `off`, because some models must reason.\n\n`agentModel` throws a `TypeError` at once for an unknown provider, for `webSearch` on a provider without one, and with neither `send` nor `stream`. A failed request ends the run. The Ask AI bar then shows `AI could not answer:` with the error. Errors start with the provider's own name, such as `DeepSeek: Your api key is invalid`.\n\n`webSearch: true` lets the model search the web on the provider's side. It works with `anthropic`, `openai`, `gemini`, `azure`, `xai`, `deepseek` and `qwen`. The provider runs each search and bills it.\n\n`agentModel` adds the provider's tool: `{ type: 'web_search_20250305', name: 'web_search' }` on Anthropic Messages, `{ type: 'web_search' }` on OpenAI Responses and `{ googleSearch: {} }` on Gemini. Pass an object instead of `true` to merge settings into that entry. The fields are the provider's own: for Anthropic, for example, `{ max_uses: 5, allowed_domains: ['example.com'] }`. It is off by default.\n\n- `anthropic`, `deepseek` and `qwen` send `web_search_20250305`. Later versions search from code execution, which Anthropic-compatible APIs such as DeepSeek do not run.\n  - Pass `{ type: 'web_search_20260318' }` for a newer one.\n  - A tool in `assistant.tools` named `web_search` fails the run, because the API refuses two tools with one name.\n- `qwen` searches only when `system` holds the text block `x-anthropic-billing-header: cc_entrypoint=cli;`. `agentModel` puts it first in `system` when `webSearch` is on.\n- `gemini` combines Google Search with Blok's tools on Gemini 3 and newer only. `agentModel` also sets `toolConfig.includeServerSideToolInvocations`, which that needs.\n- The other providers do not take `webSearch`: TypeScript rejects it, and `agentModel` throws if it gets through. These APIs share no search tool. Add your provider's search to the body in `send`, or pass a search tool in `assistant.tools`.\n- Ask AI writes the answer into the document as plain text, so the provider's citations are not shown. Check your provider's terms on showing sources.",
      },
      {
        option: "logLevel",
        type: "LogLevels",
        default: "LogLevels.VERBOSE",
        description:
          "How much Blok logs to the console. The values are `VERBOSE`, `INFO`, `WARN` and `ERROR`. There is no \"silent\" level, so `LogLevels.ERROR` is the quietest. `LogLevels` is a named export of the package root.",
      },
    ],
  },
  {
    id: "blocks-api",
    badge: "Blocks",
    title: "Blocks API",
    description:
      "Manage blocks in the editor: create, delete, update, and reorder content.",
    methods: [
      {
        name: "blocks.clear()",
        returnType: "Promise<void>",
        description: "Remove all blocks from the editor.",
        example: `await editor.blocks.clear();
// All content removed; editor keeps one empty paragraph`,
      },
      {
        name: "blocks.render(data)",
        returnType: "Promise<void>",
        description:
          "Render passed JSON data as blocks, replacing the current document. It is echo-safe: when the incoming document is structurally equal to the current saved content (`time`/`version` are ignored), the call is a caret-preserving no-op. So the `data → render → onSave → setState → data` round-trip needs no dedupe on your side.\n\nIt accepts the loose wire shape (`LooseOutputData`). The editor deep-clones the data, so the passed object is never mutated or retained. You can pass frozen store state (Redux, Immer) directly.\n\nA render that replaces the document also clears undo history, so undo cannot bring the previous document back.",
        example: `const data = {
  blocks: [
    { id: '1', type: 'paragraph', data: { text: 'Hello World' } },
    { id: '2', type: 'header', data: { text: 'Title', level: 1 } }
  ]
};
await editor.blocks.render(data);`,
      },
      {
        name: "blocks.renderFromHTML(data)",
        returnType: "Promise<void>",
        description:
          "Render HTML string as blocks by converting it to block format.",
        example: `const html = '<h1>Title</h1><p>Hello World</p>';
await editor.blocks.renderFromHTML(html);
// HTML is converted to appropriate blocks`,
      },
      {
        name: "blocks.importMarkdown(md, options?)",
        returnType: "Promise<OutputData>",
        description:
          "Converts a Markdown string to blocks and renders them. This replaces the current document, because it calls `blocks.render()` internally.\n\nThe converter is lazy-loaded on the first call. The resolved OutputData is the document that was rendered. `options` is a `MarkdownImportConfig` (tool mapping, GFM toggle).\n\nTo add blocks instead of replacing them, use `markdownToBlocks()` from the standalone `@bloklabs/core/markdown` subpath together with `blocks.insertMany()`.\n\nWith `title: true` in `options`, a leading `#` heading becomes the page title, and a leading emoji in it becomes the icon. The Markdown then owns both fields. A heading with no emoji clears the icon, and no such heading clears both. Without the option, they stay as they are.",
        example: `const data = await editor.blocks.importMarkdown('# Title\\n\\n- one\\n- two');
// The whole document is replaced; data is the rendered OutputData`,
        params: [
          {
            name: "md",
            type: "string",
            required: true,
            description: "Markdown source string.",
          },
          {
            name: "options",
            type: "MarkdownImportConfig",
            required: false,
            default: "undefined",
            description: "Tool mapping, GFM toggle and `title`.",
          },
        ],
      },
      {
        name: "blocks.exportMarkdown(options?)",
        returnType: "Promise<string>",
        description:
          "Serializes the current document to Markdown. It is the outbound twin of `importMarkdown`. Blocks are read through the Saver, so the output reflects the saved (validated) document, not the raw DOM.\n\nThe promise resolves to '' when there is nothing to save. Blocks owned by a table cell are serialized inside the pipe table, not repeated as loose lines.\n\nWhat Markdown cannot express is degraded.\n\n- Table `colspan`/`rowspan` and heading columns are dropped.\n- A table with no heading row gets an empty header row, because GFM requires one.\n\nPass `{ title: true }` to write the page title first, as a `#` heading led by an emoji icon. An image icon is left out.",
        example: `const md = await editor.blocks.exportMarkdown();
// → '# Title\\n\\n- one\\n- two'`,
        params: [
          {
            name: "options.title",
            type: "boolean",
            required: false,
            default: "false",
            description: "`true` writes the page title first, as a `#` heading led by an emoji icon.",
          },
        ],
      },
      {
        name: "blocks.delete(index?, setCaret?)",
        returnType: "Promise<void>",
        description:
          "Remove the block at the specified index, or current block if no index provided.",
        example: `// Delete current block
await editor.blocks.delete();

// Delete block at index 0
await editor.blocks.delete(0);

// Delete without moving the user's caret (programmatic deletion)
await editor.blocks.delete(0, false);`,
        params: [
          {
            name: "index",
            type: "number",
            required: false,
            default: "current block index",
            description: "Index of the block to delete.",
          },
          {
            name: "setCaret",
            type: "boolean",
            required: false,
            default: "true",
            description:
              "Whether to move the caret to the surviving block after deletion. Pass false to avoid stealing the user's caret during programmatic deletion.",
          },
        ],
      },
      {
        name: "blocks.move(toIndex, fromIndex?)",
        returnType: "void",
        description:
          "Moves a block to a new position. If fromIndex is not provided, moves the current block.",
        example: `// Move current block to top
editor.blocks.move(0);

// Move block from index 2 to index 0
editor.blocks.move(0, 2);`,
      },
      {
        name: "blocks.getBlockByIndex(index)",
        returnType: "BlockAPI | undefined",
        description:
          "Get the BlockAPI object for the block at the specified index.",
        example: `const block = editor.blocks.getBlockByIndex(0);
if (block) {
  console.log(block.id, block.name);
}`,
      },
      {
        name: "blocks.getById(id)",
        returnType: "BlockAPI | null",
        description:
          "Get the BlockAPI object for the block with the specified ID.",
        example: `const block = editor.blocks.getById('block-123');
if (block) {
  await editor.blocks.update(block.id, { text: 'New content' });
}`,
      },
      {
        name: "blocks.getCurrentBlockIndex()",
        returnType: "number",
        description: "Get the index of the currently focused block.",
        example: `const index = editor.blocks.getCurrentBlockIndex();
console.log('Current block index:', index);`,
      },
      {
        name: "blocks.getBlockIndex(blockId)",
        returnType: "number | undefined",
        description: "Get the index of a block by its ID.",
        example: `const index = editor.blocks.getBlockIndex('block-123');
if (index !== undefined) {
  console.log('Block is at index:', index);
}`,
      },
      {
        name: "blocks.getBlockByElement(element)",
        returnType: "BlockAPI | undefined",
        description:
          "Get the BlockAPI object for the block containing the given HTML element.",
        example: `document.addEventListener('click', (e) => {
  const block = editor.blocks.getBlockByElement(e.target);
  if (block) {
    console.log('Clicked on block:', block.id);
  }
});`,
      },
      {
        name: "blocks.scrollToBlock(id)",
        returnType: "void",
        description:
          "Scrolls a block into view, selects it, pulses the arrival highlight and announces the navigation to assistive tech. It is the public counterpart of the boot-time URL-hash scroll. It does nothing when no block with that id is in the document.\n\nA new jump replaces any blocks that are already selected. Pass `{ select: false }` as the second argument to jump without selecting, as in-page navigation such as a table of contents does: a selected block is deleted by the next Backspace.\n\nFramework adapters that mount into a detached holder (React/Vue/Svelte/Solid/Angular) render seeded content before it joins the page, so the boot hash scroll defers. @bloklabs/react, @bloklabs/svelte and @bloklabs/solid drain it automatically once the holder connects.\n\nFor deep linking, call this method yourself after the editor is ready.",
        example: `editor.blocks.scrollToBlock(nodeId);`,
      },
      {
        name: "blocks.copy(event, ids)",
        returnType: "void",
        description:
          "Writes blocks to a `copy` event's clipboard, the way a copy of selected blocks does. Call it from your own `copy` handler, for example when your tool keeps its own selection.\n\n- It writes Blok's own format with each block's children, plus HTML and Markdown text.\n- Blocks go in the order of `ids`. An id that names no block is skipped.\n- It calls `preventDefault` on the event. Stop the event yourself if Blok's own copy must not run after yours.",
        example: `document.addEventListener('copy', (event) => {
  if (pickedIds.length === 0) return;
  event.stopPropagation();
  editor.blocks.copy(event, pickedIds);
}, true);`,
      },
      {
        name: "blocks.getChildren(parentId)",
        returnType: "BlockAPI[]",
        description: "Get all child blocks of a parent container block.",
        example: `const children = editor.blocks.getChildren('parent-block-id');
children.forEach(child => {
  console.log('Child:', child.id);
});`,
      },
      {
        name: "blocks.setBlockParent(blockId, parentId)",
        returnType: "void",
        description:
          "Reparents a block. It updates the block's `parentId` and the parent's `contentIds` through core's single reparent chokepoint.\n\n- Pass `null` to move the block back to the root level.\n- An unknown `blockId` does nothing and logs a warning.\n- A `parentId` that would make the block a descendant of itself throws.\n\nThe block's place in the document order follows its new parent.\n\n- If the block already sits inside the parent's subtree, it does not move. That means it comes right after the parent, or right after one of the parent's descendants.\n- Otherwise the block moves to the end of the parent's subtree. Its own children move with it.\n- A table or a database places its own children, so a block that joins one does not move.\n- A block that leaves for the root or for one of its ancestors moves, with its children, to just after the subtree it left, unless it already sits there. To move several siblings out of a container and keep their order, move the last one first.",
        example: `// Move a block into a container block
editor.blocks.setBlockParent('child-block-id', 'parent-block-id');

// Move it back to the root level
editor.blocks.setBlockParent('child-block-id', null);`,
      },
      {
        name: "blocks.insertInsideParent(parentId, insertIndex, childData?, toolName?)",
        returnType: "BlockAPI",
        description:
          "Inserts a block as a child of `parentId` atomically. The creation and the parent assignment are grouped into one undo entry, so a single Cmd+Z removes it completely. That is better than `insert()` followed by a reparent, which is two entries.\n\n- `insertIndex` is the flat document index where the child should appear. It is clamped into the parent's subtree.\n  - An index at or before the parent becomes the slot right after the parent.\n  - An index past the end of the subtree becomes the end of the subtree.\n- `toolName` picks the child's block tool and defaults to `config.defaultBlock`.\n  - A tool that is restricted inside table cells is demoted to the default block when the new child would land inside one.\n  - An unregistered name throws before anything is written.\n- `childData` defaults to `{ text: '' }` for the default block.\n  - For any other `toolName` it defaults to `{}`, which lets the tool apply its own defaults.",
        example: `const parentIndex = editor.blocks.getBlockIndex('parent-block-id') ?? 0;
const child = editor.blocks.insertInsideParent(
  'parent-block-id',
  parentIndex + 1,
  { text: 'Nested content' },
);

// A typed child in the same single undo entry — no insert-then-reparent
editor.blocks.insertInsideParent(
  'parent-block-id',
  parentIndex + 1,
  { text: 'Nested heading', level: 2 },
  'header',
);`,
      },
      {
        name: "blocks.insertAt(type?, data?, options?)",
        returnType: "BlockAPI",
        description:
          "Inserts a new block at a place named by its parent and its siblings, not by a flat index. It is one undo entry.\n\n- `position` is `'start'`, `'end'` (the default), `{ before: id }` or `{ after: id }`.\n  - `{ after: id }` lands after that sibling's whole subtree, not among its children.\n- `parentId` names the parent; `null` is the root.\n  - When you omit it, `before`/`after` use the sibling's parent, and `'start'`/`'end'` use the root.\n- `replace: id` puts the new block in that block's place. It keeps the parent; the children follow the turn-into rules. It cannot be combined with `parentId` or `position`.\n- `focus` defaults to `false`, so a programmatic insert does not move the current block.\n- A tool the parent does not allow is demoted, as with `insertInsideParent`.\n\nIt throws, and changes nothing, when the parent, the sibling or the replaced block is not found, or when the sibling is not a child of `parentId`.",
        example: `// Last child of a toggle
editor.blocks.insertAt('paragraph', { text: 'Inside' }, { parentId: toggleId });

// Right after a block's whole subtree, at the block's own level
editor.blocks.insertAt('header', { text: 'Next', level: 2 }, { position: { after: blockId } });

// First block of the document
editor.blocks.insertAt('paragraph', { text: 'Top' }, { parentId: null, position: 'start' });`,
      },
      {
        name: "blocks.create(type?, options?)",
        returnType: "Promise<BlockAPI>",
        description:
          "Adds a block the way a toolbox pick does. Use it for your own button, such as \"New page\".\n\n- The block goes to the end of the root by default. `parentId` and `position` work as in `insertAt`.\n- It waits for the tool's `prepareInsert` first. For a page, that calls your `create` hook, so the block is born with your backend's id.\n- The insert counts as a user gesture (origin `'user'`). A page opens through your `open` hook, as it does from the toolbox.\n- `data` is merged under the `prepareInsert` answer. `id`, `tunes` and `focus` work as in `insertAt`.\n\nIt rejects, and inserts nothing, when `prepareInsert` rejects. It rejects like `insertAt` when the place does not exist.",
        example: `// A "New page" button: a top-level page at the end of the document
newPageButton.addEventListener('click', async () => {
  await editor.blocks.create('page');
});

// The same, as the first child of a toggle
await editor.blocks.create('page', { parentId: toggleId, position: 'start' });`,
      },
      {
        name: "blocks.moveTo(id, target)",
        returnType: "void",
        description:
          "Moves a block, with its whole subtree, to a place named by its parent and its siblings. It is one undo entry, even when the parent changes.\n\n- `position` works as in `insertAt`. `{ after: id }` lands after that sibling's whole subtree.\n- `parentId` names the new parent; `null` is the root. When you omit it, `before`/`after` use the sibling's parent, and `'start'`/`'end'` use the root.\n\nIt throws, and changes nothing, when:\n\n- a block is not found, or the sibling is not a child of `parentId`;\n- the target is the block itself or inside its own subtree;\n- the move would leave or enter a container that owns its children (a table, a column list), a column, or a table cell;\n- the new parent does not allow the tool (`childTools`).",
        example: `// Into a toggle, as its first child
editor.blocks.moveTo(blockId, { parentId: toggleId, position: 'start' });

// Out of a container, right after it
editor.blocks.moveTo(childId, { position: { after: containerId } });`,
      },
      {
        name: "blocks.getBlocksCount()",
        returnType: "number",
        description: "Get the total number of blocks in the editor.",
        example: `const count = editor.blocks.getBlocksCount();
console.log('Total blocks:', count);`,
      },
      {
        name: "blocks.insert(type?, data?, config?, index?, needToFocus?, replace?, id?, tunes?, origin?, parentId?)",
        returnType: "BlockAPI",
        description:
          "Insert a new block with full control over its properties and position.",
        example: `// Insert after the current block with the default type
const block = editor.blocks.insert();
// → BlockAPI { id: 'kP3xQ...', name: 'paragraph', ... }

// Insert paragraph with data at index 0
const block = editor.blocks.insert('paragraph', { text: 'Hello' }, undefined, 0);

// Insert with custom ID
const block = editor.blocks.insert('header', { text: 'Title' }, undefined, undefined, undefined, undefined, 'custom-id');

// From your own slash menu / toolbar: declare the user gesture so a container
// tool seeds its default children (see BlockOrigin on the tool contract)
const block = editor.blocks.insert('column_list', undefined, undefined, index, undefined, undefined, undefined, undefined, 'user');

// Create a block straight under its parent, in one write
const child = editor.blocks.insert('paragraph', { text: '' }, undefined, index, false, false, undefined, undefined, undefined, 'toggle-1');`,
        params: [
          {
            name: "type",
            type: "string",
            required: false,
            default: "config.defaultBlock",
            description: "Tool name to instantiate.",
          },
          {
            name: "data",
            type: "BlockToolData",
            required: false,
            default: "{}",
            description: "Initial tool data for the new block.",
          },
          {
            name: "config",
            type: "ToolConfig",
            required: false,
            default: "{}",
            description:
              "Ignored. It is accepted only to keep the positional signature stable. The editor binds it to `_config` and never reads it. The block-manager insert options carry no `config` field, so the created block still uses the editor-level tool config from `config.tools`.\n\nPass `undefined`.",
          },
          {
            name: "index",
            type: "number",
            required: false,
            default: "current block index + 1",
            description:
              "Position to insert the block at.\n\nThe new block also takes the parent that this position implies. That holds when `index` is left out, too.\n\n- Right after a container that has children, it becomes the container's first child.\n- Anywhere else, it gets the same parent as the block that follows it. So between two children of a toggle, it becomes a child of that toggle.\n- At the start or the end of the document, it is a root block.\n- Right after a collapsed toggle that has children, it goes after those hidden children instead. The rules above then pick its parent there, and its final index can be larger than `index`.\n- Right after a block inside a `column`, it joins that column.\n\nA column row never takes the block this way. Right after a table or a database, or a block inside one, no parent is inferred. The block is a root block, unless it comes right after a block in a column. With `replace: true`, no parent is inferred.\n\nThe parent's `childTools` rules apply. A tool the parent does not allow is swapped for one it allows.",
          },
          {
            name: "needToFocus",
            type: "boolean",
            required: false,
            default: "true",
            description: "Whether to move focus to the inserted block. Pass false to insert without moving the caret.",
          },
          {
            name: "replace",
            type: "boolean",
            required: false,
            default: "false",
            description: "Replace the existing block at index instead of inserting around it.",
          },
          {
            name: "id",
            type: "string",
            required: false,
            default: "auto-generated",
            description: "Custom id for the new block.",
          },
          {
            name: "tunes",
            type: "{ [name: string]: BlockTuneData }",
            required: false,
            default: "undefined",
            description: "Optional tune data applied at creation, keyed by tune name.",
          },
          {
            name: "origin",
            type: "BlockOrigin",
            required: false,
            default: "'api'",
            description:
              "Why the block is being created. It is handed to the tool constructor as `origin`. That is how a container tool tells a genuine creation (seed default children) from a re-materialisation, such as a document load, an undo/redo replay or a paste (never seed).\n\n- Pass `'user'` when the insert comes from your own insertion UI: a custom toolbar, slash menu or keyboard shortcut.\n  - Then Blok's own containers (`column_list`, `column`) and your own behave the same as they do for the built-in menu.\n- Leave it out for programmatic inserts and refetches.\n  - The `'api'` default is still a creation, but it is never mistaken for a user gesture.",
          },
          {
            name: "parentId",
            type: "string",
            required: false,
            default: "undefined",
            description:
              "The new block's parent. The block is created under it in one write, at `index` in the flat order. `index` is kept inside the parent's subtree; leave it out to add the block at the end of that subtree.\n\n- Use it instead of `insert()` followed by `setBlockParent()`. The two-step way writes the block at the root first, and every block ever moved out leaves an entry in the root list for good.\n- A tool the parent does not allow is swapped for one it allows.\n- It cannot be combined with `replace: true`.",
          },
        ],
        errors: [
          {
            condition: "No `type` is given and no `defaultBlock` is configured.",
            message: "Could not insert Block. Tool name is not specified.",
            resolution: "Pass an explicit `type`, or set `defaultBlock` in the editor config.",
          },
          {
            condition: "The resolved tool name is not registered in the editor.",
            message: 'Could not compose Block. Tool «<type>» not found.',
            resolution: "Register the tool in the editor's `tools` config before inserting a block of that type.",
          },
          {
            condition: "`replace: true` is passed but no block exists at `index`.",
            message: 'Could not replace Block at index <index>. Block not found.',
            resolution: "Check `index` against `blocks.getBlocksCount()` before calling with `replace: true`.",
          },
          {
            condition: "`parentId` names no block.",
            message: 'Parent block with id "<parentId>" not found',
            resolution: "Pass the id of a block that exists.",
          },
          {
            condition: "`parentId` names a block that takes no children, such as a page.",
            message: '"<parentId>" takes no children',
            resolution: "Insert under a block that can hold children.",
          },
          {
            condition: "`parentId` is passed together with `replace: true`.",
            message: 'replace cannot be combined with parentId',
            resolution: "Drop `replace`, or drop `parentId`: the replaced block's parent is kept.",
          },
        ],
      },
      {
        name: "blocks.insertMany(blocks, index?)",
        returnType: "BlockAPI[]",
        description:
          "Insert multiple blocks at once. When the index is omitted, the blocks are appended at the end of the document. A block whose id is already in the document gets a new id, so read the ids from the returned blocks.",
        example: `const blocksToInsert = [
  { id: '1', type: 'paragraph', data: { text: 'First' } },
  { id: '2', type: 'paragraph', data: { text: 'Second' } }
];
const inserted = editor.blocks.insertMany(blocksToInsert, 0);
console.log('Inserted:', inserted.length, 'blocks');`,
        params: [
          {
            name: "blocks",
            type: "OutputBlockData[] | LooseOutputBlockData[]",
            required: true,
            description:
              "The blocks to insert. Loose wire blocks are accepted. A `null` `data` becomes `{}`, and a `null`/empty `id` gets a generated one.",
          },
          {
            name: "index",
            type: "number",
            required: false,
            default: "end of document",
            description:
              "Position to insert at. When omitted, defaults to appending at the end of the document.",
          },
        ],
        errors: [
          {
            condition: "The provided `index` is negative.",
            message: "Index should be greater than or equal to 0",
            resolution: "Pass an `index` of 0 or greater, or omit it to append.",
          },
        ],
      },
      {
        name: "blocks.composeBlockData(toolName)",
        returnType: "Promise<BlockToolData>",
        description: "Create empty block data for the specified tool type.",
        example: `const emptyData = await editor.blocks.composeBlockData('paragraph');
// Returns: { text: '' } or appropriate empty state for the tool`,
        errors: [
          {
            condition: "`toolName` is not a registered tool.",
            message: 'Block Tool with type "<toolName>" not found',
            resolution: "Register the tool in the editor's `tools` config first.",
          },
        ],
      },
      {
        name: "blocks.update(id, data?, tunes?)",
        returnType: "Promise<BlockAPI>",
        description:
          "Updates a block's data and/or tunes. The data update is applied in place when the block's tool implements `setData(newData)` on its prototype. Every React/Vue/Svelte/Solid/Angular block does, as do the built-in header, list, code, toggle and table tools.\n\nIn place means the same block instance, the same DOM holder and the same mounted component keep living. So ephemeral tool state, adopted child blocks and the caret all survive. That is what makes `update()` safe to call on every keystroke, for example when renaming a card while the user types.\n\nThree cases fall back to recomposing the block:\n\n- tools without `setData`\n- a tool whose `setData` returns `false` (it needs a different DOM shape)\n- any call that passes `tunes`\n\nRecomposing means a fresh tool instance replaces the old one, which is destroyed.",
        example: `// Update block data
const block = await editor.blocks.update('block-123', { text: 'New text' });

// Update with tunes
const block = await editor.blocks.update('block-123', undefined, { alignment: 'center' });

// Guard against an id that no longer exists (e.g. the block was deleted
// concurrently) instead of letting the rejection surface unhandled
try {
  await editor.blocks.update(staleId, { text: 'New text' });
} catch {
  console.warn('Block was already removed, skipping update');
}`,
        params: [
          {
            name: "id",
            type: "string",
            required: true,
            description: "Id of the block to update.",
          },
          {
            name: "data",
            type: "Partial<BlockToolData>",
            required: false,
            default: "undefined",
            description: "Partial data merged into the block's existing data.",
          },
          {
            name: "tunes",
            type: "Record<string, BlockTuneData>",
            required: false,
            default: "undefined",
            description: "Tune data merged into the block's existing tunes.",
          },
        ],
        errors: [
          {
            condition: "No block exists with the given `id`.",
            message: 'Block with id "<id>" not found',
            resolution: "Confirm the id with `blocks.getById()` before calling `update()`.",
          },
        ],
      },
      {
        name: "blocks.convert(id, newType, dataOverrides?)",
        returnType: "Promise<BlockAPI>",
        description:
          "Convert a block to a different type. Both tools must support conversion config.",
        example: `// Convert paragraph to header
const headerBlock = await editor.blocks.convert('block-123', 'header', { level: 2 });

// Convert with data overrides
const headerBlock = await editor.blocks.convert('block-123', 'header', { text: 'New Title', level: 1 });

// Not every pair of tools supports conversion — guard it rather than
// assuming the target type is always convertible
try {
  await editor.blocks.convert('block-123', 'table');
} catch (error) {
  console.warn('Conversion not supported between these tools:', error);
}`,
        params: [
          {
            name: "id",
            type: "string",
            required: true,
            description: "Id of the block to convert. Its tool must declare conversionConfig.export.",
          },
          {
            name: "newType",
            type: "string",
            required: true,
            description: "Name of the registered tool to convert to. Its tool must declare conversionConfig.import.",
          },
          {
            name: "dataOverrides",
            type: "BlockToolData",
            required: false,
            default: "undefined",
            description: "Data fields to overwrite on the resulting block after conversion.",
          },
        ],
        errors: [
          {
            condition: "No block exists with the given `id`.",
            message: 'Block with id "<id>" not found',
            resolution: "Confirm the id with `blocks.getById()` before calling `convert()`.",
          },
          {
            condition: "`newType` is not a registered tool.",
            message: 'Block Tool with type "<newType>" not found',
            resolution: "Register the target tool in the editor's `tools` config.",
          },
          {
            condition: "The source tool has no conversionConfig.export, the target tool has no conversionConfig.import, or neither does.",
            message: 'Conversion from "<sourceType>" to "<newType>" is not possible. <ToolName(s)> tool(s) should provide a "conversionConfig"',
            resolution: "Add a conversionConfig to whichever tool is missing one, or convert through an intermediate tool that supports both directions.",
          },
        ],
      },
      {
        name: "blocks.splitBlock(currentBlockId, currentBlockData, newBlockType, newBlockData, insertIndex)",
        returnType: "BlockAPI",
        description:
          "Atomically split a block by updating the current block and inserting a new block. Both operations are grouped into a single undo entry.",
        example: `// Split a paragraph at cursor position
const newBlock = editor.blocks.splitBlock(
  'current-block-id',
  { text: 'First part' },
  'paragraph',
  { text: 'Second part' },
  1
);`,
      },
      {
        name: "blocks.stopBlockMutationWatching(index)",
        returnType: "void",
        description:
          "Stop mutation watching on a block at the specified index. Use this to prevent spurious block-changed events during block replacement operations.",
        example: `// Replace a block without triggering change events
editor.blocks.stopBlockMutationWatching(0);
// Perform block replacement...
// Mutation observer will not fire for this block`,
      },
      {
        name: "blocks.startBlockMutationWatching(blockId)",
        returnType: "void",
        description:
          "Re-arms mutation watching on a block previously silenced by `stopBlockMutationWatching`. It takes an id, not an index, because inserts and replacements between the two calls shift indexes. An id that no longer exists is silently skipped: a block replaced in place was constructed with its own watcher.",
        example: `const blockId = editor.blocks.getBlockByIndex(0)?.id;
editor.blocks.stopBlockMutationWatching(0);
// Perform block replacement...
if (blockId) {
  editor.blocks.startBlockMutationWatching(blockId);
}`,
      },
      {
        name: "blocks.transact(fn)",
        returnType: "void",
        description:
          "Groups every block operation performed inside `fn` into a single undo entry. `fn` must be synchronous. Operations that land after an await are no longer part of the group. Use it so structural edits are not partially undoable.",
        example: `editor.blocks.transact(() => {
  editor.blocks.insert('paragraph', { text: 'One' });
  editor.blocks.insert('paragraph', { text: 'Two' });
});
// A single Cmd+Z removes both blocks`,
      },
      {
        name: "blocks.beginTransaction()",
        returnType: "void",
        description:
          "Opens an undo group that stays open across async boundaries. Every block operation until `endTransaction()` lands in one undo entry.\n\nUse it for pointer gestures that mutate the document continuously, such as dragging a table's corner to add rows. `transact()` cannot help there, because it only wraps a synchronous function. Pair every call with `endTransaction()`.",
        example: `editor.blocks.beginTransaction();
// ... continuous mutations across async boundaries ...
editor.blocks.endTransaction();`,
      },
      {
        name: "blocks.endTransaction()",
        returnType: "void",
        description: "Close the undo group opened by `beginTransaction()`.",
        example: `editor.blocks.beginTransaction();
// ... continuous mutations across async boundaries ...
editor.blocks.endTransaction();`,
      },
      {
        name: "blocks.transactWithoutCapture(fn)",
        returnType: "void",
        description:
          "Run block operations without recording anything in the undo history. Use it for auto-repair and normalization (e.g. ensuring an empty cell always has a block) that Cmd+Z should never step through.\n\nPass `{ derivedFrom: blockId, from: ['url'] }` when the operations are data worked out from those keys of a block, such as a finished upload that replaces the block. They still add no undo step and keep redo, but they join the step that wrote those values: undoing it takes them back, and redo brings them back. An `update()` started inside `fn` counts too, although it finishes later. While a save of that block is still in flight, `fn` runs once it lands, after the call returns.",
        example: `editor.blocks.transactWithoutCapture(() => {
  editor.blocks.insert('paragraph', {}, undefined, 0);
});
// Nothing was added to the undo history`,
      },
      {
        name: "blocks.setPointerDragActive(active)",
        returnType: "void",
        description:
          "Tell core that a pointer drag interaction started or ended. While it is active, DOM-mutation-triggered Yjs syncs are suppressed. That way browser DOM churn during the drag cannot corrupt Yjs state.",
        example: `editor.blocks.setPointerDragActive(true);
// ... run the drag gesture ...
editor.blocks.setPointerDragActive(false);`,
      },
    ],
    properties: [
      {
        name: "isSyncingFromYjs",
        type: "boolean",
        description:
          "A readonly getter. It is true while a Yjs sync operation (undo/redo) is in progress. Tools read it to skip cleanup that would fight undo state. This is a property on `editor.blocks`, unlike the React hook's `isSyncingFromYjs()` method.",
      },
      {
        name: "isPointerDragActive",
        type: "boolean",
        description:
          "A readonly getter. It is true while a pointer drag interaction is active. Framework adapters read it to defer a programmatic `dispatchChange` in the middle of a drag, because core silently drops such a change. They re-dispatch it once the drag ends.",
      },
      {
        name: "isApplyingRemoteChange",
        type: "boolean",
        description:
          "A readonly getter. It is true while the editor applies a change another client made. A peer's new block can arrive before the write that gives it a parent. A container tool reads this to tell such a block from one this client adds in its own sync window.",
      },
      {
        name: "isRenderingDocument",
        type: "boolean",
        description:
          "A readonly getter. It is true while the editor draws a loaded document. `isSyncingFromYjs` is true then too, so a tool's `rendered()` reads this to tell a load from an undo, redo or peer replay.",
      },
    ],
  },
  {
    id: "block-api",
    badge: "Block",
    title: "BlockAPI",
    description:
      "Interface for working with individual blocks. Returned by blocks.getById(), blocks.getBlockByIndex(), and blocks.insert().",
    methods: [
      {
        name: "block.save()",
        returnType: "Promise<void|SavedData>",
        description: "Save the block content and return its data.",
        example: `const block = editor.blocks.getById('block-123');
const saved = await block.save();
// saved resolves to a SavedData object (or undefined if extraction fails):
// { id: 'block-123', tool: 'paragraph', data: { text: 'Block content' }, time: 1717000000000 }
console.log(saved?.data); // { text: 'Block content' }`,
      },
      {
        name: "block.validate(data)",
        returnType: "Promise<boolean>",
        description: "Validate block data against the tool's validation rules.",
        example: `const block = editor.blocks.getById('block-123');
const isValid = await block.validate({ text: 'Hello' });
if (!isValid) {
  console.log('Block data is invalid');
}`,
      },
      {
        name: "block.call(methodName, param?)",
        returnType: "void",
        description: "Call a custom method on the block's tool.",
        example: `const block = editor.blocks.getById('block-123');
// Call a custom method defined in the tool
block.call('showNotification', { message: 'Hello' });`,
      },
      {
        name: "block.dispatchChange()",
        returnType: "void",
        description: "Manually trigger the onChange callback for this block.\n\nPass `{ derived: true }` when the change is data the tool worked out itself (a measured size, a fetched preview), not a user edit. It is saved but adds no undo step and keeps redo. Add `from` with the data keys it came from (`{ derived: true, from: ['url'] }`): it then joins the undo step that wrote those values.\n\nPass `{ edit: false }` when the change is an undo step but not an edit of the content, such as a new place in a manual order. It is saved and undoable, but `lastEditedAt` and `lastEditedBy` stay as they were.",
        example: `const block = editor.blocks.getById('block-123');
// Trigger change after invisible modification
block.dispatchChange();`,
      },
      {
        name: "block.getActiveToolboxEntry()",
        returnType: "Promise<ToolboxConfigEntry | undefined>",
        description:
          "Get the active toolbox entry for this block (e.g., Heading 1 vs Heading 2).",
        example: `const block = editor.blocks.getById('block-123');
const entry = await block.getActiveToolboxEntry();
if (entry) {
  console.log('Active entry:', entry.title);
}`,
      },
      {
        name: "block.getChildren()",
        returnType: "BlockAPI[]",
        description:
          "This block's direct children as BlockAPI objects, in order. Every BlockAPI the editor hands out is live. So you can walk the children it returns recursively (`child.getChildren()`) and change them (`child.setParent(...)`, `child.insertChild(...)`).",
        example: `const block = editor.blocks.getById('toggle-123');
block?.getChildren().forEach((child) => console.log(child.id));`,
      },
      {
        name: "block.setParent(parentId)",
        returnType: "void",
        description:
          "Reparent this block under `parentId`, or back to the root level with `null`. It goes through core's single `setBlockParent` entry point, so the parent's `contentIds` is updated together with this block's `parentId`.",
        example: `const block = editor.blocks.getById('block-123');
block?.setParent('parent-block-id');

// Back to the root level
block?.setParent(null);`,
      },
      {
        name: "block.insertChild(childData?, position?, toolName?, options?)",
        returnType: "BlockAPI",
        description:
          "Insert a child block under this block atomically. Creation and parent assignment land in a single undo entry (it delegates to `blocks.insertInsideParent`).\n\n- `position` is a `BlockChildPosition`: 'start' | 'end' | { before: childId } | { after: childId }.\n  - It defaults to 'end', which appends past the whole subtree.\n- `toolName` picks the child's block tool and defaults to `config.defaultBlock`, so a typed child is one operation instead of insert-then-reparent.\n  - A tool that is restricted inside table cells is demoted to the default block when the new child would land inside one.\n- `childData` defaults to `{ text: '' }` for the default block, and to `{}` when `toolName` names a different tool.\n- `options` uses the same `{ focus, caret, id, tunes, replace }` vocabulary as the framework adapters' rich `insert` spec.\n\nSo a container tool never has to place the caret by hand, or follow up with an `update` to apply tunes.",
        example: `const block = editor.blocks.getById('toggle-123');
const child = block?.insertChild({ text: 'Hidden content' });

// Place it among the existing children instead of appending
block?.insertChild({ text: 'First' }, 'start');
block?.insertChild({ text: 'After that one' }, { after: 'child-id' });

// A typed child, in a single undo entry
block?.insertChild({ text: 'Section', level: 3 }, 'end', 'header');

// Drop the caret into the new child at a specific offset
block?.insertChild({ text: 'Draft' }, 'end', undefined, { caret: { offset: 5 } });

// Idempotent: a re-running effect cannot duplicate this child
block?.insertChild({ text: 'Intro' }, 'start', undefined, { id: 'intro-row' });

// Child-level "turn into" — overwrite an existing child, keeping it parented
block?.insertChild({ text: 'Now a heading', level: 3 }, { before: 'child-id' }, 'header', { replace: true });`,
        params: [
          {
            name: "childData",
            type: "BlockToolData",
            required: false,
            default: "{ text: '' } / {}",
            description:
              "Data for the new child block. It defaults to an empty paragraph blob for the default block tool. When toolName is given it defaults to {}, which lets the tool apply its own defaults.",
          },
          {
            name: "position",
            type: "BlockChildPosition",
            required: false,
            default: "'end'",
            description:
              "Where among the existing children to insert: 'start', 'end', { before: childId } or { after: childId }.",
          },
          {
            name: "toolName",
            type: "string",
            required: false,
            default: "config.defaultBlock",
            description:
              "Block tool to create for the child. It is demoted to the default block when it is restricted inside table cells and the new child would land inside one.",
          },
          {
            name: "options",
            type: "InsertChildOptions",
            required: false,
            default: "{}",
            description:
              "focus makes the new child the current block. caret places the caret inside it ({ position?, offset? }), and applies only when a child is actually created.\n\nid sets an explicit id. An id that already exists works as insert-if-absent: that child is returned and nothing is created.\n\ntunes is block tune data applied at creation. replace overwrites the child named by an object position instead of inserting beside it. With 'start' or 'end' there is nothing to overwrite, so the call throws.",
          },
        ],
      },
      {
        name: "block.moveChild(childId, delta)",
        returnType: "void",
        description:
          "Move a direct child by `delta` positions among its siblings, clamped to the valid range. A child carrying its own subtree lands past the target sibling's descendants, not inside them. It does nothing when `delta` is 0, when `childId` is not a direct child, or when the clamped move would not change the position.",
        example: `const block = editor.blocks.getById('toggle-123');
block?.moveChild('child-id', -1); // one position toward the start
block?.moveChild('child-id', 1);  // one position toward the end`,
      },
    ],
    properties: [
      { name: "id", type: "string", description: "Unique block identifier" },
      {
        name: "name",
        type: "string",
        description: 'Tool name (e.g., "paragraph", "header")',
      },
      {
        name: "config",
        type: "ToolConfig",
        description: "Tool config passed on initialization",
      },
      {
        name: "holder",
        type: "HTMLElement",
        description: "Wrapper of Tool's HTML element",
      },
      {
        name: "isEmpty",
        type: "boolean",
        description: "True if block content is empty",
      },
      {
        name: "selected",
        type: "boolean",
        description:
          "True if the block is part of a block-level selection (rubber-band drag, Shift+Click, Shift+Arrow, Cmd/Ctrl+A). A drag across the text of several blocks makes a character-level selection instead. That marks no block as selected, so read it from the document's own Selection.",
      },
      {
        name: "focusable",
        type: "boolean",
        description: "True if block has inputs to be focused",
      },
      {
        name: "stretched",
        type: "boolean",
        description: "Getter/setter for block stretch state",
      },
      {
        name: "parentId",
        type: "string | null",
        description: "Id of the parent block, or null if this block has no parent",
      },
      {
        name: "contentIds",
        type: "readonly string[]",
        description:
          "Ids of this block's direct children, in order. It is a read-only copy, so changing it does nothing. This is the block-level counterpart of parentId: it lets a container tool read its children without reaching for the editor API",
      },
      {
        name: "preservedData",
        type: "BlockToolData",
        description:
          "Last successfully extracted block tool data. It is synchronous, so it helps when async save() is not feasible, e.g. clipboard operations.\n\nIt is an internal snapshot, so rich text fields here stay HTML strings. `save()` returns them as segments.",
      },
      {
        name: "preservedTunes",
        type: "{ [name: string]: BlockTuneData }",
        description:
          "Last successfully extracted block tune data. It is synchronous, so it helps when async save() is not feasible, e.g. clipboard operations",
      },
    ],
  },
  {
    id: "caret-api",
    badge: "Caret",
    title: "Caret API",
    description: "Control cursor position and selection within the editor.",
    methods: [
      {
        name: "caret.setToFirstBlock(position?, offset?)",
        returnType: "boolean",
        description:
          "Set caret to the first block with optional position and offset.",
        example: `// Set to start of first block
editor.caret.setToFirstBlock('start');

// Set to end of first block
editor.caret.setToFirstBlock('end');

// Offset applies only to the 'default' position —
// 'start' and 'end' place the caret at the boundary and ignore it
editor.caret.setToFirstBlock('default', 5);`,
      },
      {
        name: "caret.setToLastBlock(position?, offset?)",
        returnType: "boolean",
        description:
          "Set caret to the last block with optional position and offset.",
        example: `// Focus last block at end
editor.caret.setToLastBlock('end');

// Focus last block at start
editor.caret.setToLastBlock('start');`,
      },
      {
        name: "caret.setToPreviousBlock(position?, offset?)",
        returnType: "boolean",
        description: "Move caret to the previous block.",
        example: `editor.caret.setToPreviousBlock('end');
// Caret now at end of previous block`,
      },
      {
        name: "caret.setToNextBlock(position?, offset?)",
        returnType: "boolean",
        description: "Move caret to the next block.",
        example: `editor.caret.setToNextBlock('start');
// Caret now at start of next block`,
      },
      {
        name: "caret.setToBlock(blockOrIdOrIndex, position?, offset?)",
        returnType: "boolean",
        description: "Set caret to a specific block by BlockAPI, ID, or index.",
        example: `// By index
editor.caret.setToBlock(0, 'end');
// → true if the caret moved, false if the target block doesn't exist

// By ID
editor.caret.setToBlock('block-123', 'start');

// By BlockAPI (getById can return null, so guard it)
const block = editor.blocks.getById('block-123');
if (block) {
  editor.caret.setToBlock(block);
}`,
        params: [
          {
            name: "blockOrIdOrIndex",
            type: "BlockAPI | string | number",
            required: true,
            description: "Target block, given as a BlockAPI instance, block id, or numeric index.",
          },
          {
            name: "position",
            type: "'start' | 'end' | 'default'",
            required: false,
            default: "'default'",
            description: "Where within the block to place the caret.",
          },
          {
            name: "offset",
            type: "number",
            required: false,
            default: "0",
            description: "Absolute character offset from the start of the block's current input. It applies only when `position` is `'default'`. The values `'start'` and `'end'` place the caret at the boundary and ignore the offset.",
          },
        ],
        errors: [
          {
            condition: "blockOrIdOrIndex is a valid id or index that does not resolve to an existing block (unknown id or out-of-range index).",
            resolution: "For id and index inputs, check the boolean return value. Only a falsy result tells you the target was not found. Passing a null BlockAPI, such as an unchecked getById() result, is invalid input and throws, so null-check before calling.",
          },
        ],
      },
      {
        name: "caret.focus(atEnd?)",
        returnType: "boolean",
        description:
          "Set focus to the editor, optionally at the end of content.",
        example: `// Focus at start
editor.caret.focus();

// Focus at end
editor.caret.focus(true);`,
      },
      {
        name: "caret.updateLastCaretAfterPosition()",
        returnType: "void",
        description:
          'Update the "after" position of the most recent caret undo entry. Use it after async caret movements.',
        example: `// After moving caret asynchronously
requestAnimationFrame(() => {
  editor.caret.setToBlock(0);
  editor.caret.updateLastCaretAfterPosition();
});`,
      },
    ],
  },
  {
    id: "events-api",
    badge: "Events",
    title: "Events API",
    description: "Subscribe to and manage editor lifecycle events.",
    methods: [
      {
        name: "on(event, callback)",
        returnType: "void",
        description: "Subscribe to an editor event.",
        example: `// Listen for block mutations — the callback receives the event payload,
// not an API object
editor.on('block changed', ({ event }) => {
  console.log('Block mutated:', event.type);
});

// Listen for individual block renders
editor.on('block:rendered', ({ blockId }) => {
  console.log('Rendered block:', blockId);
});

// Wait for a container block's child holders to settle before touching them.
// A React/Vue/Svelte/Solid/Angular block adopts its child holders after
// block:rendered, so a caret set in that window is dropped; this event fires
// once the holders are in the container's slot (it repeats on every later
// reconciliation pass — it is a settle signal, not a change signal).
const child = editor.blocks.insertInsideParent(containerId);

editor.on('block:childrenMounted', ({ blockId, childIds }) => {
  if (blockId === containerId && childIds.includes(child.id)) {
    editor.caret.setToBlock(child.id);
  }
});

// With the \`collaboration\` config on, this is the sync/presence indicator
// feed: status is 'connecting' | 'connected' | 'offline' | 'error', and
// participants lists everyone in the document, the reader included. 'offline'
// is still retrying (retryInMs says when) and local edits stay pending;
// 'error' has stopped for good and carries the reason. Single-player editors
// never emit it.
editor.on('collaboration:status', ({ status, participants }) => {
  console.log(status, participants.map((person) => person.user.name));
});

// A "Try again" button starts the next try now. The wait for the document stays
// as long as it had become, and unsent edits stay in the queue. The answer is
// 'started', 'running' (a try is under way and is left alone), 'connected', or
// 'stopped' (it ended for good: open a new editor). Call it on a person's
// press, not on every 'offline'.
retryButton.addEventListener('click', () => {
  console.log(editor.collaboration.connect());
});

// A dialog, a sheet, a file shown large, or a page inside a sheet opened or
// went away. Blok adds no step to the browser's history for these, so an app
// that wants Back to close them adds the step itself and calls close().
// close() is what the layer's own Close button does: typed text is kept. It
// returns false when the layer stays, for instance to ask about changes. Close
// the newest first: a page inside a sheet goes back to the page before it.
//
// While the page layout builder of a database holds unsaved changes, it cancels
// a cancelable 'navigate' event that goes back or forward within the document,
// and asks. That includes a history.go() of the app. An app that takes its own
// step away with history.go() listens to 'navigate' on window.navigation before
// the editor is made and calls stopImmediatePropagation() for that step.
const layers = [];

editor.on('layer:changed', ({ id, kind, coversWindow, open, close }) => {
  if (open) {
    layers.push({ id, close });
  } else {
    layers.splice(layers.findIndex((layer) => layer.id === id), 1);
  }
});

const closeNewest = () => layers.at(-1)?.close() ?? true;

// To react to content changes with access to the API, use the
// onChange(api, event) config callback (async is allowed there):
//   onChange: async (api) => { const data = await api.save(); }`,
      },
      {
        name: "off(event, callback)",
        returnType: "void",
        description: "Unsubscribe from an editor event.",
        example: `const handleRendered = (payload) => console.log('Rendered');
editor.on('block:rendered', handleRendered);

// Later, remove the listener (pass the same function reference)
editor.off('block:rendered', handleRendered);`,
      },
      {
        name: "emit(event, data)",
        returnType: "void",
        description:
          "Emit a custom event. It is fire-and-forget over the listeners registered at that moment. There is no replay, so a handler subscribed after the emit never sees it.",
        example: `// Subscribe first — an emit with no listener is simply dropped
editor.on('custom-event', (data) => {
  console.log(data.message); // 'Hello'
});

editor.emit('custom-event', { message: 'Hello', data: 123 });`,
      },
    ],
  },
  {
    id: "history-api",
    badge: "History",
    title: "History API",
    description: "Control undo and redo for editor operations.",
    methods: [
      {
        name: "history.undo()",
        returnType: "void",
        description: "Undo the last operation. It does nothing while the editor is read-only, the same as Cmd+Z. Cmd+Z also tells screen readers \"Undone\". This call says nothing, so an undo button of your own can say what it wants.\n\nIf a database cell editor is open with typed text, that text is saved first as its own step, and this call undoes it. Redo brings it back. The undo runs once that save lands, a moment after the call returns.",
        example: `// Undo last change
editor.history.undo();

// Undo multiple times
for (let i = 0; i < 3; i++) {
  editor.history.undo();
}`,
      },
      {
        name: "history.redo()",
        returnType: "void",
        description: "Redo the last undone operation. It does nothing while the editor is read-only, the same as Cmd+Shift+Z. Cmd+Shift+Z also tells screen readers \"Redone\", or \"Nothing to redo\" when there is nothing left. This call says nothing.\n\nIf a database cell editor is open with typed text, that text is saved first. That is a new edit, so there is then nothing left to redo.",
        example: `// Redo last undone change
editor.history.redo();

// Redo multiple times
for (let i = 0; i < 3; i++) {
  editor.history.redo();
}`,
      },
      {
        name: "history.canUndo()",
        returnType: "boolean",
        description: "Check if undo is available (there are operations to undo).",
        example: `if (editor.history.canUndo()) {
  editor.history.undo();
} else {
  console.log('Nothing to undo');
}`,
      },
      {
        name: "history.canRedo()",
        returnType: "boolean",
        description: "Check if redo is available (there are undone operations to redo).",
        example: `if (editor.history.canRedo()) {
  editor.history.redo();
} else {
  console.log('Nothing to redo');
}`,
      },
      {
        name: "history.clear()",
        returnType: "void",
        description: "Clear all history. Removes all undo/redo entries.",
        example: `// render() already clears history.
// Clear it yourself after loading content another way.
editor.blocks.insertMany(loadedBlocks);
editor.history.clear();`,
      },
    ],
  },
  {
    id: "saver-api",
    badge: "Saver",
    title: "Saver API",
    description: "Save and export editor content.",
    methods: [
      {
        name: "saver.save()",
        returnType: "Promise<OutputData>",
        description:
          "Alias for the main save() method. It rejects while read-only mode is enabled. It warns and throws `Error(\"Blok's content can not be saved in read-only mode\")` before reaching the Saver. Guard the call with `editor.readOnly.isEnabled`, or call `await editor.readOnly.set(false)` first.",
        example: `if (!editor.readOnly.isEnabled) {
  const data = await editor.saver.save();
  // Returns: { version, time, blocks }
}`,
        errors: [
          {
            condition: "Read-only mode is enabled (`editor.readOnly.isEnabled === true`).",
            message: "Blok's content can not be saved in read-only mode",
            resolution:
              "Disable read-only with `readOnly.set(false)` before saving, or gate the call on `readOnly.isEnabled`.",
          },
          {
            condition: "Collecting the data failed (a tool's save() threw).",
            message: "Blok's content can not be saved because collecting data failed",
            resolution:
              "Inspect the rejected error: it is the tool's own error whenever the Saver recorded one.",
          },
        ],
      },
    ],
  },
  {
    id: "selection-api",
    badge: "Selection",
    title: "Selection API",
    description: "Work with text selection within the editor.",
    methods: [
      {
        name: "selection.findParentTag(tagName, className?)",
        returnType: "HTMLElement | null",
        description:
          "Find the parent element of the current selection matching the tag and optionally class.",
        example: `const bold = editor.selection.findParentTag('B');
if (bold) {
  console.log('Selection is inside bold text');
}

const link = editor.selection.findParentTag('A', 'external-link');`,
      },
      {
        name: "selection.expandToTag(node)",
        returnType: "void",
        description: "Expand selection to cover the entire element.",
        example: `const element = editor.selection.findParentTag('B');
if (element) {
  editor.selection.expandToTag(element);
  // Now entire bold element is selected
}`,
      },
      {
        name: "selection.setFakeBackground()",
        returnType: "void",
        description:
          "Set a fake background to imitate selection when focus moves away. Useful for inline tools.",
        example: `// Save selection visual before opening a modal
editor.selection.setFakeBackground();
// Open modal - selection stays visually highlighted`,
      },
      {
        name: "selection.removeFakeBackground()",
        returnType: "void",
        description: "Remove the fake background selection.",
        example: `// After closing modal
editor.selection.removeFakeBackground();`,
      },
      {
        name: "selection.clearFakeBackground()",
        returnType: "void",
        description:
          "Clear all fake background state: both DOM elements and internal flags.",
        example: `// Full cleanup after undo/redo
editor.selection.clearFakeBackground();`,
      },
      {
        name: "selection.save()",
        returnType: "void",
        description: "Save the current selection range to restore later.",
        example: `// Save selection before moving focus
editor.selection.save();

// Do something that moves focus away...

// Restore selection
editor.selection.restore();`,
      },
      {
        name: "selection.restore()",
        returnType: "void",
        description: "Restore a previously saved selection range.",
        example: `editor.selection.save();
// ... operations that move focus ...
editor.selection.restore();`,
      },
    ],
  },
  {
    id: "marks-api",
    badge: "Marks",
    title: "Marks API",
    description:
      "Range-aware inline-mark operations for building inline formatting tools. selection.findParentTag inspects only the selection's two boundary nodes (anchor and focus) and their ancestors. api.marks works on the whole range instead.\n\n- has answers \"is every text node in the selection covered\".\n- apply and remove split partially-covered wrappers at the range boundaries, update fully-covering wrappers in place, and restore the selection afterwards.\n  - apply and remove also extend the range over trailing whitespace that browsers exclude from double-click selections.\n\nA MarkSpec describes a mark declaratively: tag, aliasTags, className, attributes, style. aliasTags lets legacy tag variants match as the same mark, for example <b> next to <strong>, or <em> next to <i>. New wrappers always use the canonical tag.\n\nString values are static and take part in the mark's identity. Function-form values are resolved from the state passed to apply/toggle, and are deliberately excluded from identity. That is what makes a colour picker one mark that updates in place, rather than N mutually-cancelling marks.\n\nTwo specs sharing tag, classNames and static attributes belong to the same family. They compose on a single element. A text-colour spec and a background-colour spec can both sit on one <mark>.\n\nEvery method defaults to the live selection's first range when no range is passed.\n\nThe core export markSanitizerConfig(spec) derives the sanitizer rule a mark produces. It allowlists the spec's tag, strips style properties and classes the spec does not declare, and keeps declared attributes. Function-form values are handled by property name, so dynamic values are never dropped on save.\n\ncreateReactInlineTool, createSvelteInlineTool and createSolidInlineTool apply the same derivation automatically when a tool declares a mark spec.",
    example: `// One spec = one mark. Static values (tag, className, attribute/style
// strings) form the mark's identity; function-form values do not.
const textColor = {
  tag: 'mark',
  style: { color: (state) => state.color },
};
const bgColor = {
  tag: 'mark',
  style: { 'background-color': (state) => state.color },
};

// Range-aware: splits partially-covered wrappers at the boundaries,
// updates fully-covering wrappers in place, restores the selection
editor.marks.apply(textColor, { color: '#2563eb' });

// Same family (same tag, no conflicting statics) → composes on one element
editor.marks.apply(bgColor, { color: '#fef3c7' });
// → <mark style="color: #2563eb; background-color: #fef3c7">…</mark>

// Derive the sanitizer rule the mark produces for a vanilla inline tool
import { markSanitizerConfig } from '@bloklabs/core';

class TextColorTool {
  static get sanitize() {
    return markSanitizerConfig(textColor);
  }
}`,
    methods: [
      {
        name: "marks.has(spec, range?)",
        returnType: "boolean",
        description:
          "Whether every text node in the range is inside a wrapper matching the spec. Whitespace-only text nodes are ignored. At a collapsed caret, the caret's ancestors are checked.\n\nselection.findParentTag checks only the selection's boundary nodes and their ancestors. This method is stricter: a selection that only partially carries the mark reports false.",
        params: [
          {
            name: "spec",
            type: "MarkSpec",
            required: true,
            description: "Declarative mark description: tag plus optional className, attributes, and style.",
          },
          {
            name: "range",
            type: "Range",
            required: false,
            default: "current selection",
            description: "Range to check. Defaults to the live selection's first range.",
          },
        ],
        example: `const highlight = { tag: 'span', className: 'my-highlight' };

// True only when the whole selection is covered — a half-highlighted
// selection reports false, so a toolbar icon cannot lie
const active = editor.marks.has(highlight);`,
      },
      {
        name: "marks.find(spec, from?)",
        returnType: "HTMLElement | null",
        description:
          "Nearest ancestor element matching the spec, starting from the given node (or the current selection's start container). Matching respects the full spec, not just the tag name: tag, classNames, and static attribute/style values.",
        params: [
          {
            name: "spec",
            type: "MarkSpec",
            required: true,
            description: "Declarative mark description: tag plus optional className, attributes, and style.",
          },
          {
            name: "from",
            type: "Node",
            required: false,
            default: "selection start container",
            description: "Node to start the upward search from. Defaults to the current selection's start container.",
          },
        ],
        example: `const wrapper = editor.marks.find({ tag: 'mark' });

if (wrapper) {
  editor.selection.expandToTag(wrapper);
}`,
      },
      {
        name: "marks.read(spec, range?)",
        returnType: "MarkSnapshot | null",
        description:
          "Read the current values of the spec's declared properties from the wrapper at the range start. Returns null when the range is not inside a matching wrapper. The snapshot carries the matched element plus its declared style properties and attributes. Unset and transparent-valued style properties are omitted.",
        params: [
          {
            name: "spec",
            type: "MarkSpec",
            required: true,
            description: "Declarative mark description: tag plus optional className, attributes, and style.",
          },
          {
            name: "range",
            type: "Range",
            required: false,
            default: "current selection",
            description: "Range to read from. Defaults to the live selection's first range.",
          },
        ],
        example: `const colorMark = {
  tag: 'mark',
  style: { color: (state) => state.color },
};

// Preselect the current colour in a picker UI
const snapshot = editor.marks.read(colorMark);
const current = snapshot?.style['color']; // e.g. 'rgb(37, 99, 235)'`,
      },
      {
        name: "marks.apply(spec, state?, range?)",
        returnType: "HTMLElement[]",
        description:
          "Wrap the range in the mark, or update matching wrappers in place.\n\n- Splits partially-covered same-family wrappers at the range boundaries.\n- Extends the range over trailing whitespace that browsers exclude from double-click selections.\n- Leaves the new contents selected.\n- Returns the created or updated wrapper elements.\n\nA collapsed range (a bare caret with nothing selected) is a no-op: apply returns an empty array without touching the DOM or the selection.",
        params: [
          {
            name: "spec",
            type: "MarkSpec",
            required: true,
            description: "Declarative mark description: tag plus optional className, attributes, and style.",
          },
          {
            name: "state",
            type: "State",
            required: false,
            description: "Value passed to the spec's function-form attribute/style properties.",
          },
          {
            name: "range",
            type: "Range",
            required: false,
            default: "current selection",
            description: "Range to format. Defaults to the live selection's first range.",
          },
        ],
        example: `editor.marks.apply(colorMark, { color: '#d97706' });

// Same identity → the same wrapper is updated in place, not nested
editor.marks.apply(colorMark, { color: '#2563eb' });`,
      },
      {
        name: "marks.remove(spec, range?)",
        returnType: "HTMLElement[]",
        description:
          "Removes the spec's declared properties and classes from wrappers in the range, and unwraps wrappers left bare.\n\n- For a non-collapsed range, partially-covered wrappers are split so text outside the range keeps its formatting.\n- A collapsed caret instead targets its enclosing wrapper whole: no split happens, and the spec's properties are stripped from the entire wrapper.\n\nEither way, the selection is restored. Returns the wrappers that survived because they still carry other properties.",
        params: [
          {
            name: "spec",
            type: "MarkSpec",
            required: true,
            description: "Declarative mark description: tag plus optional className, attributes, and style.",
          },
          {
            name: "range",
            type: "Range",
            required: false,
            default: "current selection",
            description: "Range to deformat. Defaults to the live selection's first range.",
          },
        ],
        example: `editor.marks.remove(colorMark);
// A <mark> that also carried a background-colour spec survives
// with only the colour stripped`,
      },
      {
        name: "marks.toggle(spec, state?, range?)",
        returnType: "boolean",
        description:
          "Calls remove when the range already carries the mark, and apply otherwise. Returns the resulting state: true when the mark is now applied.\n\nAt a collapsed caret with no existing mark it returns true without applying anything, because apply is a no-op on a collapsed range. Call toggle on a non-collapsed range, or treat the return value as the intended state rather than a confirmation.",
        params: [
          {
            name: "spec",
            type: "MarkSpec",
            required: true,
            description: "Declarative mark description: tag plus optional className, attributes, and style.",
          },
          {
            name: "state",
            type: "State",
            required: false,
            description: "Value passed to the spec's function-form attribute/style properties.",
          },
          {
            name: "range",
            type: "Range",
            required: false,
            default: "current selection",
            description: "Range to toggle. Defaults to the live selection's first range.",
          },
        ],
        example: `const highlight = { tag: 'span', className: 'my-highlight' };

const nowApplied = editor.marks.toggle(highlight);`,
      },
    ],
  },
  {
    id: "styles-api",
    badge: "Styles",
    title: "Styles API",
    description:
      "Access CSS class names for styling custom tools and UI elements. You can also customize the editor's layout and chrome through public CSS custom properties.\n\nThe main way to override theme tokens is `style.tokens` in the Blok constructor config. Pass `--blok-*` keys and values. Blok injects a per-instance stylesheet that reaches the editor and, automatically, UI portaled to `document.body` (popovers, tooltips, top-layer elements).\n\nInvalid keys are skipped with a warning. The stylesheet is removed on destroy.\n\nInjected `style.tokens` values are static per application. They apply identically in light and dark themes and across read-only state. So state-dependent tokens like the editor gutter belong in CSS instead. `style.tokens` ignores `--blok-editor-gutter-*` keys with a warning.\n\nThey are not frozen at construction, though. `editor.tokens.set(tokens)` rewrites the injected stylesheet at runtime, which is what a host light/dark toggle needs. Without it, flipping a token meant recreating the editor or hand-writing a global stylesheet that targets the portal scopes yourself.\n\n`set()` takes the complete token set: it replaces, it does not merge, mirroring `style.tokens`. Tokens you leave out of the new palette stop applying, and `{}` removes the stylesheet. `editor.tokens.get()` returns what is currently applied.\n\nThe API is available synchronously right after construction. Calls made before `isReady` are buffered and replayed. The React, Vue, Svelte, Solid and Angular adapters drive it reactively: pass `style={{ tokens }}` (React/Vue/Svelte/Solid) or `[styleTokens]` (Angular), and changes sync in place without recreating the editor.\n\nThere is a CSS-only alternative. Blok declares its own palette at zero specificity via `:where()`. So one plain selector like `[data-blok-interface] { --blok-popover-fill: … }` wins whatever the stylesheet order. But popovers portal to `document.body`, so that global stylesheet must also target `[data-blok-popover], [data-blok-top-layer]` to reach them.\n\n`--blok-content-max-width` stays authoritative in both width modes. `width='full'` only swaps its fallback to `none`.\n\nIn edit mode Blok automatically reserves 56px of gutter for the floating +/⠿ block controls. The wrapper carries `data-blok-readonly` while read-only is active. Plain read-only keeps the gutter.\n\nThe block-hover copy-link control lives there. And `readOnly.set()` flips modes in place, so collapsing the gutter would shift the document sideways on every toggle.\n\nThe gutter collapses to 0 automatically only where it is genuinely dead space.\n\n- Chromeless read-only: `readOnly: { hideControls: true }`, where the wrapper carries `data-blok-controls-hidden`.\n- `hideToolbar: true` in the constructor config. There the hover toolbar never opens, the wrapper carries `data-blok-toolbar-hidden`, and no gutter space is reserved.\n\n`--blok-editor-gutter-start` is an override hook, not a required incantation. Set it to any value to change the default, including `0px` to remove the gutter.\n\nThe gutter override contract is guaranteed, not incidental. Blok declares the gutter default and both state collapses at zero specificity via `:where()`. A unit contract test enforces that. So a host declaration of the gutter tokens at any positive specificity always wins the cascade.\n\nDeclare them on the wrapper element itself, for example `[data-blok-interface] { --blok-editor-gutter-start: 16px }`, not only on an ancestor. The controls-hidden and toolbar-hidden collapses re-declare the tokens on the wrapper, and custom properties resolve from the nearest declaration. So an ancestor-level value loses to the collapse, while a wrapper-level one survives it.\n\nThe content column's horizontal position is configurable at the API level too. Use `style.contentAlign?: 'left' | 'center' | 'right'` (default `'left'`) in the Blok constructor config.\n\nBlok also repaints native text selection inside the editor with `--blok-blue-fill-text-selection-overlay`. Override that token to recolor it. Or pass `style.nativeSelection: true` (default `false`) to opt out entirely. Blok then falls back to the selection colors defined by the browser or the host.\n\nA token override cannot express CSS-wide keywords like `revert`, so reverting needs this flag. With the flag on, the wrapper carries `data-blok-native-selection` and Blok's `::selection` rules skip the editor. The fake-background highlight, shown while a menu input holds focus, then follows the UA `Highlight` color. Popovers keep Blok's selection color.\n\nBackground surfaces are public tokens too.\n\n- Media empty-state cards and the image upload card use `--blok-embed-placeholder-fill`. A hovered empty-state card gets a `--blok-line` border.\n- The image loading placeholder uses `--blok-fill-strong`.\n\n`--blok-embed-placeholder-fill` paints only these cards. `--blok-fill-strong` and `--blok-line` are shared role tokens, so changing them also changes other parts.\n\nLike all palette-backed color tokens, the surface tokens are re-declared by Blok on the editor wrapper at zero specificity. So apply overrides through `style.tokens`, `editor.tokens.set()`, or a CSS selector matching the wrapper (`[data-blok-interface]`) itself. A custom-property declaration on an ancestor container is shadowed by the wrapper's own declaration and silently does nothing.\n\nFind in page has its own tokens.\n\n- `--blok-find-highlight-match-unselected-fill` fills every match. It is painted under the text, so keep it translucent.\n- `--blok-find-highlight-match-selected-fill` fills the current match, and `--blok-text-find-match` colors its text. This fill may be solid.\n- `--blok-yellow-line-accent` colors the line between two matches that touch.\n- `--blok-find-bar-width` (default 362px) sizes the bar. `--blok-find-control-size` (default 34px) is the height of its buttons and of the find field.\n- `--blok-icon-find` colors the bar's icons. It is one gray in both themes.\n- `--blok-blue-fill-button` fills the Replace button, and `--blok-blue-text-on-accent` colors its label. The hover and press colors are computed from the fill.\n\n`--blok-yellow-line-accent`, `--blok-blue-fill-button` and `--blok-blue-text-on-accent` are shared role tokens, so they also recolor other parts.\n\nBlok declares these on the editor wrapper, like the palette. Set them through `style.tokens` or a rule on `[data-blok-interface]` itself.\n\nLayout hooks such as `--blok-content-max-width` are read with fallbacks and never declared by Blok. The same is true for the list, heading, embed and block-padding tokens. That is why those do inherit from any ancestor. The gutter tokens are wrapper-declared like the palette, so they too need a wrapper-level rule.\n\nNote that the injected token stylesheets target Blok's scope attributes globally. With several editor instances on one page, each instance's `style.tokens` / `tokens.set()` stylesheet applies to all Blok UI on the page. It does not stop at its own instance. Each sheet is removed when its own instance is destroyed.\n\nWhere sets conflict between instances, the stylesheet order in `<head>` decides, not application recency. So give every instance one shared set instead of relying on conflict order. Scope per-instance differences with a CSS rule on each editor's own wrapper instead. Body-mounted popover UI always follows the page-wide sheets.\n\nThe sheets are injected at the start of `<head>`. So a host stylesheet rule of equal specificity, a plain `[data-blok-interface] { … }`, still beats `style.tokens` for the tokens it declares.\n\nBlock rhythm is public too. `--blok-block-padding-top`, `--blok-block-padding-bottom` and `--blok-block-padding-inline` drive the padding of every block tool wrapper: paragraph, heading, list, toggle and quote. Each tool keeps its historical value as the fallback: 7px/7px/2px for most blocks, and 0.2em vertical for quotes.\n\nSo one override retunes all blocks at once. That is exactly what a read-only host needs for tight inline-style rendering. Previously that was only possible by overriding `[data-blok-tool]` internals.\n\nThe callout panel is the deliberate exception. Its card inset is `--blok-callout-padding-block` (default 12px), not the rhythm tokens. So tightening rhythm cannot collapse the callout card onto its text.\n\nThe emoji still stays on the first text line, because its button follows `--blok-block-padding-top` together with the child text. Note that non-default padding slightly shifts derived geometry, such as the toggle-heading arrow offset, which follows `--blok-block-padding-top`.\n\nColumn layout is public in the same way. A columns row is `[data-blok-columns]`, and each column holder is one of its direct `[data-blok-element]` children. A read-only row also carries `data-blok-columns-static-gutter`.\n\nPublished rows take their gutter from the container, not from the `[data-blok-column-resizer]` separators. Those separators only exist while editing.\n\n- `--blok-column-gutter` sets the gap (default `min(2rem, 4vw)`).\n- `--blok-column-min-width` sets how far a column may be squeezed.\n  - The default is `0`, so a column can be dragged all the way to collapse.\n\nBoth the layout and the resizer drag honor that floor, because the drag reads the resolved value back at pointer-down. So raising it stops the handle at the floor instead of persisting a width the layout refuses to render.\n\nBlock nesting is public the same way. A block nested under another (Tab at root level) is indented by `--blok-block-indent-step` per level (default `30px`). It is real CSS, not an inline style, so a plain host rule retunes or removes it with no `!important`.\n\nBlok zeroes the step inside every `[data-blok-nested-blocks]` child slot. That is the marker every container tool renders for its children, first-party and third-party alike. So blocks a container already positions are never pushed sideways by their depth on top of that. A container that does want the indent declares the step back on its own slot.\n\nThe reset rides on inheritance rather than on a JS check. That is deliberate: it also holds for a slot created after the child was inserted. A framework adapter's portal does exactly that.\n\nText size is public per block and per scenario through `style.fontSize`. That is the supported alternative to targeting Blok's internal class names. Every key writes one public token.\n\n- `fontSize.paragraph` → `--blok-paragraph-font-size`.\n- `fontSize.heading[1]` → `--blok-heading-1-font-size`.\n- `fontSize.list.checklist` → `--blok-checklist-font-size`.\n- The same holds for both quote variants, callout, code, toggle and the two table densities (`compact` / `comfortable`).\n- It also holds for every media caption (image, video, audio, file, embed) and the three bookmark parts (title, description, link).\n\nHeadings reuse the pre-existing heading tokens rather than minting parallel ones. Omitted keys keep Blok's built-in size, so an editor renders exactly as before everywhere it does not opt in.\n\nPer-tool size settings still outrank it. A paragraph tool configured with `styles.size` writes that size as an inline style on the block. So does a list with `itemSize`. No token can override an inline style.\n\nSo scenarios you want to drive from `style.fontSize` must not also carry a per-tool size. Values may be absolute or relative (`px`, `rem`, `em`, `%`).\n\nEvery ornament sitting beside sized text derives its own metrics from the same token. That covers a list bullet, checkbox, callout emoji or toggle arrow. So each one stays optically aligned at any scale, with no extra CSS.\n\nThese tokens are read with fallbacks. Blok never declares them on its own. So an editor that does not configure `style.fontSize` also accepts them from a plain CSS rule on any ancestor. It accepts them from `style.tokens` / `editor.tokens.set()` too.\n\nThe token names ship as a constant. `import { BLOK_FONT_SIZE_TOKENS } from '@dodopizza/blok'` gives you a map shaped exactly like the config (`BLOK_FONT_SIZE_TOKENS.paragraph`, `BLOK_FONT_SIZE_TOKENS.heading[1]`, `BLOK_FONT_SIZE_TOKENS.bookmark.link`…). A host that scopes typography from CSS then never hand-copies the strings. And a rename becomes a compile error rather than a silent no-op.\n\nThe channels compose. `style.fontSize` is the construction-time value, and `editor.tokens.set({ [BLOK_FONT_SIZE_TOKENS.paragraph]: '18px' })` overrides it at runtime. The theme-token sheet is injected directly after the fontSize sheet at equal specificity, so it wins.\n\nThat is the channel for a size that must change after mount, such as a density, zoom or accessibility toggle. `style.fontSize` itself is read once at construction.\n\nUnlike `style.tokens`, the injected fontSize sheet is scoped to its own editor. The wrapper carries `data-blok-instance`, and the sheet's editor selector is keyed to it. So a second editor on the page keeps Blok's built-in sizes, or its own config. It does not inherit the first one's.\n\nThe one part that stays page-wide is body-mounted UI. Popovers and tooltips render outside every editor's subtree, so those rules follow `<head>` order when instances disagree.\n\nOne nesting rule is worth knowing. A callout renders its body text as a child paragraph block. So callout text follows `fontSize.callout`. It falls back to `fontSize.paragraph` when that key is unset.\n\nSetting only `paragraph` resizes callout bodies along with body text. To make the two differ, set `fontSize.callout` explicitly.\n\nFinally, the view renderer (`@bloklabs/core/view`) emits semantic HTML, and its stylesheet carries only the class-based scenarios. Paragraph, headings, list, checklist, both quote sizes, callout, code and toggle respond in view output. The caption, table-cell and bookmark sizes are editor-only.\n\nHigh contrast swaps the palette too. Blok re-declares its color tokens when `<html>` carries `data-blok-contrast=\"high\"`, or when the OS asks for more contrast (`prefers-contrast: more`) and the attribute is absent. Set the mode with the `contrast` config option or `editor.contrast.set()`.\n\nTwo helpers carry hover strength for your own tool CSS. `--blok-hover-dir` is -1 in light and 1 in dark, so a solid hover moves toward more contrast. `--blok-hover-mult` is 1 normally and 3 in high contrast. Blok declares both on the editor wrapper and on popovers, like the palette.\n\n- A see-through fill hovers at `rgb(from var(--blok-x) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult))))`.\n- A solid fill hovers at `hsl(from var(--blok-x) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 5) / alpha)`.\n\nUse them instead of a separate hover color per theme.",
    example: `// Customize the editor from your host app via CSS custom properties —
// no need to target Blok's internal test IDs or data attributes.
// The hooks below are read with fallbacks and never declared by Blok, so
// they inherit from any ancestor — a plain container rule works:
.my-editor-container {
  /* Cap the content column at a custom width (default: 720px) */
  --blok-content-max-width: 650px;

  /* Extra start padding on list blocks (default: 0px) */
  --blok-list-padding-start: 18px;

  /* Checklists follow --blok-list-padding-start unless this is set —
     use it to indent checklists independently of other list styles */
  --blok-checklist-padding-start: 0px;

  /* Gap between a list marker/checkbox and its content (default: 0px) */
  --blok-list-gap: 6px;

  /* Indent applied per nesting level to blocks nested with Tab
     (default: 30px). Set it to 0px to switch nesting indentation off. */
  --blok-block-indent-step: 30px;

  /* Padding of every block tool wrapper. Fallbacks keep each tool's own
     default (7px/7px/2px for most blocks; quotes fall back to 0.2em
     vertical). Tighten all three for compact read-only inline
     rendering — no need to override [data-blok-tool]: */
  --blok-block-padding-top: 0;
  --blok-block-padding-bottom: 0.2em;
  --blok-block-padding-inline: 0;

  /* The callout card's own inset (default 5px) is deliberately separate
     from block rhythm — the rhythm override above leaves it alone: */
  --blok-callout-padding-block: 4px;

  /* Heading typography (defaults mirror the built-in scale) */
  --blok-heading-1-font-size: 32px;
  --blok-heading-font-weight: 600;
  --blok-heading-margin-top: 16px;
  --blok-heading-margin-bottom: 16px;

  /* Space above embed blocks (default: 8px) */
  --blok-embed-margin-top: 16px;
}

// Container tools decline the nesting indent automatically: Blok zeroes the
// step inside every [data-blok-nested-blocks] child slot, so blocks your
// container positions itself are never also pushed by their depth. The indent
// is plain CSS, so opting it back in inside your container is a declaration,
// not an !important fight:
.my-container-tool [data-blok-nested-blocks] {
  --blok-block-indent-step: 30px;
}

// Primary way to override theme tokens: style.tokens in the constructor
// config. Blok injects a per-instance stylesheet that reaches the editor
// and UI portaled to document.body (popovers, tooltips, top-layer
// elements) automatically — no manual selector targeting needed.
new Blok({
  style: {
    tokens: {
      // Text selection inside the editor.
      '--blok-blue-fill-text-selection-overlay': 'rgba(35, 131, 226, 0.28)',
      '--blok-popover-fill': '#1f1f1f',

      // Media empty-state cards and the image upload card. Palette tokens
      // are declared by Blok on the editor wrapper itself, so set them
      // here (or with a rule on the wrapper, as below). A rule on an
      // ancestor container is shadowed and does nothing.
      '--blok-embed-placeholder-fill': '#f7f8fa',

      // Find-in-page fills are painted under the text. Keep the fill of
      // every match translucent, or the text loses contrast.
      '--blok-find-highlight-match-unselected-fill': 'rgba(255, 212, 0, 0.42)',
      // The current match may be solid. It sets its own text color.
      '--blok-find-highlight-match-selected-fill': '#ffd84d',
      '--blok-text-find-match': '#1f1a00',
    },
  },
});

// CSS-only alternative: a plain host selector works too — Blok's palette
// is declared at zero specificity via :where(), so this always wins.
// Popovers/menus portal to document.body, so target them explicitly too.
[data-blok-interface],
[data-blok-popover],
[data-blok-top-layer] {
  --blok-popover-fill: #1a1a1a;

  /* Placeholder text in empty blocks and in popover search fields. A
     palette token, so set it here or via style.tokens, never on an
     ancestor container: */
  --blok-text-off-overlay: rgba(112, 118, 132, 0.8);
}

// Blok reserves 56px of start gutter automatically in edit mode for the
// floating +/⠿ block controls, collapsing to 0 only when the gutter is
// dead space: chromeless read-only (data-blok-controls-hidden) or
// hideToolbar (data-blok-toolbar-hidden). Plain read-only keeps the
// gutter so in-place mode flips never shift the layout.
// The gutter tokens are declared on the wrapper by Blok (default + state
// collapses), so overrides must target the wrapper itself — an ancestor
// container rule is shadowed and does nothing. Set any value, including
// 0px to remove the gutter, or redeclare it to opt back into the
// reserved space while controls are hidden:
.my-editor-container [data-blok-interface] {
  --blok-editor-gutter-start: 56px;
  --blok-editor-gutter-end: 16px;
}

// Center the content column instead of left-aligning it (default: 'left')
const editor = new Blok({
  holder: 'editor',
  style: { contentAlign: 'center' },
});

// Per-block, per-scenario type scale — every text-bearing block (and every
// scenario inside it: a caption, a density mode, a size variant) is settable
// from the config. This is the supported way to resize block text; there is
// no need to target Blok's internal class names. Each entry writes that
// block's --blok-*-font-size token. Omitted keys keep Blok's built-in size,
// and values may be absolute or relative (px / rem / em / %) — bullets,
// checkboxes, the callout emoji and the toggle arrow derive their metrics
// from the same token, so they stay aligned at any scale.
new Blok({
  holder: 'editor',
  style: {
    fontSize: {
      paragraph: '17px',
      // Headings reuse the existing --blok-heading-N-font-size tokens
      heading: { 1: '2.25rem', 2: '1.75rem', 3: '1.375rem' },
      list: { item: '17px', checklist: '17px' },
      quote: { default: '17px', large: '1.4em' },
      // Callout text is a child paragraph block: it follows this key, and
      // falls back to fontSize.paragraph when this key is omitted. Set it
      // explicitly to make callout text differ from body text.
      callout: '17px',
      code: '13px',
      toggle: '17px',
      table: { compact: '14px', comfortable: '17px' },
      image: { caption: '13px' },
      video: { caption: '13px' },
      audio: { caption: '13px' },
      file: { caption: '13px' },
      embed: { caption: '13px' },
      bookmark: { title: '15px', description: '13px', link: '13px' },
    },
  },
});

// Sizes that must change after mount (density / zoom / accessibility toggle)
// go through the token channel instead — style.fontSize is read once at
// construction and its stylesheet outranks tokens.set() for the scenarios it
// declares. So leave those scenarios out of style.fontSize entirely and
// size them from the token channel only:
editor.tokens.set({
  '--blok-paragraph-font-size': compact ? '15px' : '18px',
  '--blok-list-font-size': compact ? '15px' : '18px',
});

// Unconfigured scenarios also accept a plain CSS rule from any ancestor —
// Blok reads these tokens with fallbacks and never declares them itself:
.my-editor-container {
  --blok-quote-large-font-size: 24px;
}

// note: the sheet Blok injects for style.fontSize is page-global, like
// style.tokens — it retypes every editor on the page, including instances
// that set no fontSize of their own. Scope per-instance differences with a
// rule on that editor's own wrapper:
#editor-b [data-blok-interface] {
  --blok-paragraph-font-size: 15px;
}

// Flip theme tokens at runtime — e.g. from a host light/dark toggle.
// set() replaces the whole set, so tokens dropped from the new palette
// stop applying. Available immediately; calls before isReady are buffered.
editor.tokens.set({
  '--blok-popover-fill': isDark ? '#1f1f1f' : '#ffffff',
  '--blok-text': isDark ? '#e6e6e6' : '#1a1a1a',
});
editor.tokens.get(); // -> currently applied tokens

// In React/Vue/Svelte/Solid the same channel is a reactive prop (Angular: [styleTokens])
<BlokEditor style={{ tokens: isDark ? darkTokens : lightTokens }} />

// Opt out of Blok's ::selection repaint and use the native/host-defined
// selection colors instead (recoloring is possible via
// --blok-blue-fill-text-selection-overlay; reverting to the UA default needs this flag)
new Blok({
  holder: 'editor',
  style: { nativeSelection: true },
});

// Access CSS class names for styling custom tools
const styles = editor.styles;

// Use class names in your custom tool
class MyCustomTool {
  constructor({ api }) {
    this.api = api;
  }

  render() {
    const wrapper = document.createElement('div');
    wrapper.className = this.api.styles.block;

    const input = document.createElement('input');
    input.className = this.api.styles.input;

    const button = document.createElement('button');
    button.className = this.api.styles.button;
    button.textContent = 'Click me';

    wrapper.appendChild(input);
    wrapper.appendChild(button);

    return wrapper;
  }
}

// Available class names:
// - api.styles.block              // Base block wrapper
// - api.styles.inlineToolButton   // Inline toolbar button
// - api.styles.inlineToolButtonActive  // Active inline tool
// - api.styles.input              // Input elements
// - api.styles.loader             // Loading spinner
// - api.styles.settingsButton     // Settings button
// - api.styles.settingsButtonActive   // Active settings
// - api.styles.settingsButtonFocused  // Focused settings
// - api.styles.settingsButtonFocusedAnimated  // Focused settings with click animation
// - api.styles.button             // General button`,
    properties: [
      {
        name: "block",
        type: "string",
        description: "Base block wrapper styles",
      },
      {
        name: "inlineToolButton",
        type: "string",
        description: "Inline toolbar button styles",
      },
      {
        name: "inlineToolButtonActive",
        type: "string",
        description: "Active inline tool button styles",
      },
      { name: "input", type: "string", description: "Input element styles" },
      { name: "loader", type: "string", description: "Loading spinner styles" },
      {
        name: "settingsButton",
        type: "string",
        description: "Settings button styles",
      },
      {
        name: "settingsButtonActive",
        type: "string",
        description: "Active settings button styles",
      },
      {
        name: "settingsButtonFocused",
        type: "string",
        description: "Focused settings button styles",
      },
      {
        name: "settingsButtonFocusedAnimated",
        type: "string",
        description: "Focused settings button styles with click animation",
      },
      { name: "button", type: "string", description: "General button styles" },
    ],
  },
  {
    id: "toolbar-api",
    badge: "Toolbar",
    title: "Toolbar API",
    description: "Control the block toolbar and its state.",
    methods: [
      {
        name: "toolbar.close(options?)",
        returnType: "void",
        description: "Close the toolbar with optional configuration.",
        example: `// Standard close. The next mousemove re-opens the toolbar: close() clears the
// hovered block and resets the hover dedup, so BlockHovered fires again.
editor.toolbar.close();

// Close and keep it closed while the pointer stays on the same block
// (skips the hover-state reset, so no BlockHovered is re-emitted for it).
editor.toolbar.close({ setExplicitlyClosed: false });`,
      },
      {
        name: "toolbar.open()",
        returnType: "void",
        description: "Open the toolbar.",
        example: `editor.toolbar.open();`,
      },
      {
        name: "toolbar.toggleBlockSettings(openingState?, trigger?, options?)",
        returnType: "void",
        description: "Toggle the block settings menu (☰).",
        example: `// Toggle current state
editor.toolbar.toggleBlockSettings();

// Force open
editor.toolbar.toggleBlockSettings(true);

// Force close
editor.toolbar.toggleBlockSettings(false);

// Anchor the settings popover to a custom trigger element.
// Left placement is already the default for an element trigger —
// opt out to open the popover to the right instead:
editor.toolbar.toggleBlockSettings(true, triggerEl, { placeLeftOfAnchor: false });`,
        params: [
          {
            name: "openingState",
            type: "boolean",
            required: false,
            default: "toggle current state",
            description: "Force the settings menu open (true) or closed (false).",
          },
          {
            name: "trigger",
            type: "HTMLElement",
            required: false,
            default: "undefined",
            description:
              "Element to anchor the settings popover to. If it sits inside a block, the menu opens for that block, not for the block holding the caret.",
          },
          {
            name: "options",
            type: "ToolbarBlockSettingsOptions",
            required: false,
            default: "undefined",
            description:
              "Placement overrides. `placeLeftOfAnchor` is already `true` when you pass a trigger element. Set it to `false` to open the popover to the right of the trigger instead. Pass `at: { x, y }`, such as a right-click's point, to open the menu 1px under that point, or above it when there is no room below.",
          },
        ],
      },
      {
        name: "toolbar.toggleToolbox(openingState?)",
        returnType: "void",
        description: "Toggle the toolbox (+ menu).",
        example: `// Toggle current state
editor.toolbar.toggleToolbox();

// Force open
editor.toolbar.toggleToolbox(true);`,
      },
      {
        name: "toolbar.setHidden(hidden)",
        returnType: "void",
        description:
          "Runtime setter for `config.hideToolbar`. It hides or shows the hover toolbar (plus button and drag handle). It also collapses or restores the editor gutter reserved for it.\n\nThe wrapper's `data-blok-toolbar-hidden` attribute is kept in sync, so no dead space is left behind. The keyboard \"/\" menu keeps working while the toolbar is hidden.",
        params: [
          {
            name: "hidden",
            type: "boolean",
            required: true,
            description: "true hides the hover toolbar and collapses the gutter. false restores both.",
          },
        ],
        example: `// Hide the hover toolbar and collapse its gutter
editor.toolbar.setHidden(true);

// Restore it
editor.toolbar.setHidden(false);`,
      },
      {
        name: "toolbar.setPosition(position)",
        returnType: "void",
        description:
          "Runtime setter for `config.toolbarPosition`. It moves the floating block controls between the editor's inline-start and inline-end gutters. The wrapper's `data-blok-toolbar-position` attribute is kept in sync. That attribute drives both the gutter swap and the side the controls dock to.\n\nThe block-settings menu mirrors with them, so it never opens over the block it belongs to. An open toolbar is re-laid out in place rather than closed.",
        params: [
          {
            name: "position",
            type: "'left' | 'right'",
            required: true,
            description: "'left' for the inline-start gutter (the default), 'right' for inline-end.",
          },
        ],
        example: `// Move the +/\u283F controls to the right of the content column
editor.toolbar.setPosition('right');

// Back to the left gutter
editor.toolbar.setPosition('left');`,
      },
    ],
  },
  {
    id: "inline-toolbar-api",
    badge: "Inline",
    title: "InlineToolbar API",
    description: "Control the inline formatting toolbar (bold, italic, etc.).",
    methods: [
      {
        name: "inlineToolbar.close()",
        returnType: "void",
        description: "Close the inline toolbar.",
        example: `editor.inlineToolbar.close();`,
      },
      {
        name: "inlineToolbar.open()",
        returnType: "void",
        description: "Open the inline toolbar at the current selection.",
        example: `editor.inlineToolbar.open();`,
      },
    ],
  },
  {
    id: "notifier-api",
    badge: "Notifier",
    title: "Notifier API",
    description:
      "Display notification messages to users. Rendering is pluggable. Pass `notifier: (options) => …` in the constructor config and Blok calls your handler instead of rendering anything.\n\nThe built-in toast is skipped entirely, including its i18n `okText`/`cancelText` defaults. Any error your handler throws propagates to the `show()` call site.\n\n`notifierPosition` places the built-in container: 'bottom-left' | 'bottom-right' | 'bottom-center' | 'top-left' | 'top-right' | 'top-center' (default 'bottom-center').",
    methods: [
      {
        name: "notifier.show(options)",
        returnType: "void",
        description:
          "Show a notification message. Supports simple, confirm, and prompt notifications.",
        example: `// Simple notification
editor.notifier.show({
  message: 'Changes saved',
  style: 'success'
});
// → renders a body-mounted, viewport-fixed toast (default: bottom-center —
//   see config.notifierPosition); returns nothing to await

// Confirm notification
editor.notifier.show({
  message: 'Delete this block?',
  type: 'confirm',
  okHandler: () => console.log('Confirmed'),
  cancelHandler: () => console.log('Cancelled')
});

// Prompt notification
editor.notifier.show({
  message: 'Enter a title',
  type: 'prompt',
  okHandler: (value) => console.log('Entered:', value)
});`,
        params: [
          {
            name: "options",
            type: "NotifierOptions | ConfirmNotifierOptions | PromptNotifierOptions",
            required: true,
            description: "Notification configuration. Shape depends on type.",
          },
          {
            name: "options.message",
            type: "string",
            required: true,
            description: "Notification text. May contain HTML.",
          },
          {
            name: "options.type",
            type: "'alert' | 'confirm' | 'prompt'",
            required: false,
            default: "'alert'",
            description: "Notification type. confirm and prompt add action buttons.",
          },
          {
            name: "options.style",
            type: "'success' | 'error'",
            required: false,
            default: "undefined",
            description: "Marks the notification's semantic kind. With `'error'` the message's screen-reader live region is `assertive`. Otherwise it is `polite`. The value is also stamped onto `data-blok-testid` as `notification-success` / `notification-error`.\n\nThe built-in toast looks the same either way. There is no success/error coloring.",
          },
          {
            name: "options.time",
            type: "number",
            required: false,
            default: "8000",
            description: "Auto-dismiss delay in ms for alert notifications (default 8000). Confirm and prompt notifications ignore this and stay until the user resolves them.",
          },
          {
            name: "options.okText",
            type: "string",
            required: false,
            default: "i18n `notifier.confirm` / `notifier.ok` ('Confirm' / 'OK' in English)",
            description: "Label for the confirm/submit button (confirm/prompt types only).",
          },
          {
            name: "options.okHandler",
            type: "(event: Event) => void | (value: string) => void",
            required: false,
            default: "undefined",
            description: "Confirm/submit callback. Receives the click event for confirm, or the input value for prompt. Required for prompt notifications.",
          },
          {
            name: "options.cancelText",
            type: "string",
            required: false,
            default: "i18n `notifier.cancel` ('Cancel' in English)",
            description: "Label for the cancel button (confirm and prompt types).",
          },
          {
            name: "options.cancelHandler",
            type: "(event: Event) => void",
            required: false,
            default: "undefined",
            description: "Cancel/close callback. If you provide it, Blok calls it before the dialog closes via the cancel button or dismiss/Escape. It runs for both confirm and prompt types.",
          },
          {
            name: "options.inputType",
            type: "string",
            required: false,
            default: "'text'",
            description: "HTML input type for the prompt's text field (prompt type only).",
          },
          {
            name: "options.placeholder",
            type: "string",
            required: false,
            default: "undefined",
            description: "Placeholder text for the prompt's input field (prompt type only).",
          },
          {
            name: "options.default",
            type: "string",
            required: false,
            default: "undefined",
            description: "Default value pre-filled in the prompt's input field (prompt type only).",
          },
        ],
        errors: [
          {
            condition: "The notifier module fails to load (e.g. blocked by CSP, dynamic import failure).",
            message: "[Blok] Failed to display notification. Reason: <error>",
            resolution: "The built-in notifier never throws or rejects. Check the browser console instead: the failure is logged, not passed to your call site. A custom `config.notifier` handler is different. Blok calls it synchronously, and its exceptions are not caught.",
          },
        ],
      },
    ],
  },
  {
    id: "sanitizer-api",
    badge: "Sanitizer",
    title: "Sanitizer API",
    description:
      "Clean and sanitize HTML content to prevent XSS attacks. A tool's `static get sanitize()` can also map a data field to the string `'plaintext'` instead of a tag map. That marks the field as literal source text rather than markup.",
    example: `// A tool declares which of its data fields are markup and which are literal text
class CodeTool {
  static get sanitize() {
    return {
      code: 'plaintext',            // literal source — never HTML-parsed
      caption: { b: true, i: true } // markup — sanitized against these tags
    };
  }
}`,
    methods: [
      {
        name: "sanitizer.clean(taintString, config)",
        returnType: "string",
        description:
          "Clean an HTML string using the provided sanitizer configuration. `'plaintext'` entries are field-level directives, not tag rules, so `clean()` filters them out of the config before parsing.\n\nAllowlisting `href`/`src` allows the attribute, not its scheme. `clean()` also drops URL values that can execute (`javascript:`, `data:text/html`, `data:image/svg+xml`), so an allowlisted anchor can never come back as a live script link.\n\nEvent handler attributes (`onclick`, `onerror` and every other `on*`) and `srcdoc` are always removed, even when a rule lists them or keeps every attribute with `true`. So is a `javascript:` or `data:` value in any other URL attribute (`xlink:href`, `action`, `formaction`, `background`…). An allowed `<template>` has its content cleaned with the same rules. `<script>` and `<style>` inside `<svg>` or `<math>` are always removed with their text, even when the config allows them.",
        example: `const dirtyHtml = '<script>alert("xss")</script><p>Hello</p>';
const clean = editor.sanitizer.clean(dirtyHtml, {
  p: true,  // Allow <p> tags
  b: true   // Allow <b> tags
});
// Returns: '<p>Hello</p>' (script tag removed)

const link = editor.sanitizer.clean('<a href="javascript:alert(1)">x</a>', { a: { href: true } });
// Returns: '<a>x</a>' (executable scheme dropped, text kept)`,
      },
    ],
    properties: [
      {
        name: "plaintext",
        type: "'plaintext'",
        description:
          "A field-level sanitizer rule a tool declares in `static get sanitize()`. It is part of the `SanitizerRule` union exported from the package root.\n\nSanitization is an HTML parse: it entity-encodes bare `<`/`&` and drops text shaped like a stray end tag. For a field holding literal source text, such as a code block's `code`, that is irrecoverable corruption.\n\nA field marked `'plaintext'` skips tag sanitization, the URL-scheme pass and the editor-level global sanitizer, and round-trips byte-identical. It is declared as a plain string literal rather than a Symbol, so tool sanitize configs survive JSON and `structuredClone`.",
      },
    ],
  },
  {
    id: "tooltip-api",
    badge: "Tooltip",
    title: "Tooltip API",
    description: "Display tooltip hints on UI elements.",
    methods: [
      {
        name: "tooltip.show(element, content, options?)",
        returnType: "void",
        description: "Show a tooltip on the specified element.",
        example: `const button = document.querySelector('button');
editor.tooltip.show(button, 'Click to save', {
  placement: 'top',
  delay: 200 // timeout before showing
});`,
        params: [
          {
            name: "element",
            type: "HTMLElement",
            required: true,
            description: "Element the tooltip is anchored to.",
          },
          {
            name: "content",
            type: "TooltipContent",
            required: true,
            description: "Tooltip content: a string, HTMLElement, DocumentFragment or Node.",
          },
          {
            name: "options",
            type: "TooltipOptions",
            required: false,
            default: "undefined",
            description: "Placement and timing overrides. `onHover()` takes the same object.",
          },
          {
            name: "options.placement",
            type: "string",
            required: false,
            default: "'bottom'",
            description: "Declared as `string`. The values honored are 'top', 'bottom', 'left' and 'right'. The tooltip auto-flips to the opposite side when the requested side lacks room in the viewport.",
          },
          {
            name: "options.delay",
            type: "number",
            required: false,
            default: "500",
            description: "Milliseconds to wait before showing. A hint never shows instantly: values below 300 are raised to 300, and moving to the next trigger waits again.",
          },
          {
            name: "options.marginTop",
            type: "number",
            required: false,
            default: "0",
            description: "Extra vertical offset, applied for bottom placement only.",
          },
          {
            name: "options.marginLeft",
            type: "number",
            required: false,
            default: "0",
            description: "Extra horizontal offset, applied for left placement only.",
          },
          {
            name: "options.marginRight",
            type: "number",
            required: false,
            default: "0",
            description: "Extra horizontal offset, applied for right placement only.",
          },
        ],
      },
      {
        name: "tooltip.hide()",
        returnType: "void",
        description: "Hide the currently visible tooltip.",
        example: `editor.tooltip.hide();`,
      },
      {
        name: "tooltip.onHover(element, content, options?)",
        returnType: "void",
        description: "Show tooltip on hover using event listeners, after `delay`. It takes the same `options` as `show()`. Focus does not show it, so a click on the element shows nothing at once. Pressing the element hides the tooltip.",
        example: `const button = document.querySelector('button');
editor.tooltip.onHover(button, 'Click me', {
  placement: 'bottom'
});`,
      },
    ],
  },
  {
    id: "theme-api",
    badge: "Theme",
    title: "Theme API",
    description:
      "Read and switch the editor color theme at runtime. The configured mode and the theme actually painted are two different questions. `get()` answers the first, `getResolved()` the second.\n\nTo be notified instead of polling, pass the core config option `onThemeChange`. It fires with the resolved theme when the theme changes, including OS-preference flips while the mode is 'auto'.",
    methods: [
      {
        name: "theme.get()",
        returnType: "'light' | 'dark' | 'auto'",
        description:
          "The configured theme mode. It is exactly what was passed as `config.theme`, or last set via `theme.set()`. Returns 'auto' when the editor follows the OS preference, so this is not the theme currently painted.",
        example: `console.log(editor.theme.get()); // 'auto'`,
      },
      {
        name: "theme.set(mode)",
        returnType: "void",
        description:
          "Set the theme mode. Pass 'light' or 'dark' to pin it, or 'auto' to follow the OS preference via prefers-color-scheme.",
        example: `editor.theme.set('dark');

// Back to following the OS
editor.theme.set('auto');`,
      },
      {
        name: "theme.getResolved()",
        returnType: "'light' | 'dark'",
        description:
          "The theme actually being painted. When the mode is 'auto', it is the theme left after evaluating the OS preference. Use it to match surrounding UI to the editor.",
        example: `editor.theme.set('auto');
console.log(editor.theme.getResolved()); // 'dark' on a dark-mode OS`,
      },
    ],
  },
  {
    id: "contrast-api",
    badge: "Contrast",
    title: "Contrast API",
    description:
      "Read and switch high contrast at runtime. `get()` returns the configured mode, `getResolved()` whether high contrast is painted now.",
    methods: [
      {
        name: "contrast.get()",
        returnType: "'auto' | 'high' | 'normal'",
        description: "The configured contrast mode: `config.contrast`, or the last `contrast.set()`.",
        example: `console.log(editor.contrast.get()); // 'auto'`,
      },
      {
        name: "contrast.set(mode)",
        returnType: "void",
        description: "Pin high or normal contrast, or pass 'auto' to follow the OS setting (prefers-contrast: more).",
        example: `editor.contrast.set('high');`,
      },
      {
        name: "contrast.getResolved()",
        returnType: "'high' | 'normal'",
        description: "Whether high contrast is painted now. In 'auto' mode this is the OS setting.",
        example: `console.log(editor.contrast.getResolved()); // 'high' when the OS asks for more contrast`,
      },
    ],
  },
  {
    id: "width-api",
    badge: "Width",
    title: "Width API",
    description:
      "Control the editor content width mode. 'narrow' keeps content inside the default `--max-width-content`. 'full' drops the constraint, so content fills its container.",
    methods: [
      {
        name: "width.get()",
        returnType: "'narrow' | 'full'",
        description: "The active content width mode. Defaults to 'narrow'.",
        example: `console.log(editor.width.get()); // 'narrow'`,
      },
      {
        name: "width.set(value)",
        returnType: "void",
        description:
          "Set the content width mode. This is what the React/Vue/Svelte/Solid/Angular `width` prop syncs to after mount.",
        example: `editor.width.set('full');`,
      },
      {
        name: "width.toggle()",
        returnType: "void",
        description:
          "Flip the content width mode between 'narrow' and 'full'. It is the one-call \"full width\" switch.",
        example: `editor.width.toggle();`,
      },
    ],
  },
  {
    id: "placeholder-api",
    badge: "Placeholder",
    title: "Placeholder API",
    description:
      "Read and change the editor-level placeholder (the hint shown on the empty default block) at runtime, without recreating the editor.",
    methods: [
      {
        name: "placeholder.get()",
        returnType: "string | false",
        description:
          "The current editor placeholder, or false when it is disabled.",
        example: `console.log(editor.placeholder.get()); // 'Type / for commands'`,
      },
      {
        name: "placeholder.set(value)",
        returnType: "void",
        description:
          "Sets the editor placeholder. It updates existing blocks in place and applies to blocks created afterward. Pass false to disable, or undefined to bring the default hint back. Available synchronously after construction: pre-ready calls are buffered and replayed.",
        example: `const editor = new Blok({ holder: 'blok' });

// Safe before isReady — buffered and replayed once the editor boots
editor.placeholder.set('Write something…');

// Disable it
editor.placeholder.set(false);`,
      },
    ],
  },
  {
    id: "title-api",
    badge: "Title",
    title: "Title API",
    description:
      "Read and change the page title and its icon. They sit above the first block, or in an element of your own. The title is one line of plain text. Both are stored in the document and saved as `title` and `icon` in OutputData.\n\nTurn it on with the `pageTitle` option. `editor.title` exists right after `new Blok()`, and calls made before `isReady` are replayed once the editor is ready. `title.focus()` is the exception: before `isReady` it does nothing.\n\nThe opt-in `title: true` option carries the title through conversions. Without it, every conversion works as it did before.\n\n- `blocksToHtml` writes it first as an `<h1>`, led by the icon.\n- `blocksToMarkdown`, `blocksToMarkdownWithReport` and `blocks.exportMarkdown` write it as a `#` heading. An image icon is left out.\n- `blocksToPlainText` writes it as the first line.\n- `markdownToBlocksWithReport` and `htmlToBlocksWithReport` lift a leading `#` heading or `<h1>` out of the blocks. They return it as `title` and `icon`. A heading that starts with an emoji and a space comes back as the icon plus the title.\n  - The title is plain text, so formatting in that heading is dropped. Both reports add a `heading` warning for it.\n  - `markdownToBlocks` and `htmlToBlocks` with the option only drop the heading.\n- `blocks.importMarkdown` sets the editor's title and icon from that heading. A heading with no emoji clears the icon, and no heading clears both.\n- `extractTexts` puts the title first in the list, and `injectTexts` writes it back from there. Every other index moves by one. A blank translation removes the title.\n\nThese limits are known.\n\n- Restoring a version saved before the server kept page titles clears the current title.\n- A collaborative editor that opens offline shows its last-known blocks, but no title.\n- A host cannot set the title through the server's `/edit` endpoint.\n- When two people type in the title at once, the last write wins.",
    example: `import { Blok } from '@bloklabs/core';

const editor = new Blok({
  holder: 'editor',
  pageTitle: {
    placeholder: 'Untitled',
    onChange: (title, change) => {
      if (change.source !== 'remote') {
        saveTitle(title);
      }
    },
  },
  data: { title: 'Roadmap', icon: { type: 'emoji', value: '🗺️' }, blocks: [] },
});

editor.title.get(); // 'Roadmap'

const saved = await editor.save();
// saved.title === 'Roadmap'`,
    methods: [
      {
        name: "title.get()",
        returnType: "string",
        description:
          "The current title. It is `''` when there is none.",
        example: `console.log(editor.title.get()); // 'Roadmap'`,
      },
      {
        name: "title.set(text, options?)",
        returnType: "void",
        description:
          "Replaces the title. It makes one undo step and calls `onChange` with source `api`. Setting the text the title already has does nothing.\n\nPass `{ record: false }` for a write that should add no undo step, such as a rename that came from your own backend. Peers still get the write, and `onChange` gets `{ source: 'api', record: false }`.\n\n- Undo does not go past this value until the next recorded title change. After that, undo can bring back a title from before it.\n- To make the value a floor, call `history.clear()` right after the write.\n- A typing run that goes on after it stays one undo step. Undo goes back to the value you wrote, not to the value before the run.",
        example: `editor.title.set('Roadmap 2027');

// A rename from your backend: no undo step
editor.title.set(serverTitle, { record: false });`,
        params: [
          {
            name: "text",
            type: "string",
            required: true,
            description: "The new title. `''` clears it.",
          },
          {
            name: "options.record",
            type: "boolean",
            required: false,
            default: "true",
            description: "`false`: no undo step. Peers still get the write.",
          },
        ],
      },
      {
        name: "title.focus(position?)",
        returnType: "void",
        description:
          "Puts the caret in the title, at the end by default. Pass `'start'` for the start. It does nothing when the title is off, and before `isReady`.",
        example: `editor.title.focus('start');`,
      },
      {
        name: "title.mount(holder)",
        returnType: "void",
        description:
          "Moves the title and icon into `holder`, an element or a selector. Focus and the caret are kept. `null` puts the title back above the first block.\n\nAfter `isReady`, a selector that matches nothing throws. Before `isReady` the call waits for the editor. A bad selector is then logged, and the title stays where it is.\n\nTo line up a section of your own between the title and the editor, copy the title's layout. Its `--blok-content-column` variable is set on the title's own element, so a section beside it cannot read it.\n\n- Pad the section's start by the editor gutter, `56px` by default.\n  - It is `0` with `hideToolbar: true` or `readOnly: { hideControls: true }`.\n  - `toolbarPosition: 'right'` moves it to the end.\n- Inside it, give the content `box-sizing: border-box`, `max-width: var(--blok-content-max-width, 720px)` and `padding-inline: var(--blok-block-padding-inline, 2px)`.\n- In `full` width, use `none` instead of `720px`.\n- Align it as `style.contentAlign` says.\n  - The default `'left'` needs no margin.\n  - `'center'` needs `margin-inline: auto`.\n  - `'right'` needs `margin-inline-start: auto`.\n\nThe section reads these variables only from its own ancestors. Blok applies `style.tokens` to its own elements only, so a section beside the title does not see them.\n\n- If you set `--blok-content-max-width`, declare it on an element that holds both the section and the editor.\n- Otherwise the section falls back to `720px` and drifts away from the title.\n\nThe gutter works differently. Blok declares `--blok-editor-gutter-start` on the editor's own element, so a value on an ancestor does not reach the editor. `style.tokens` skips gutter variables with a warning.\n\n- Change the gutter with a CSS rule on the editor, such as `[data-blok-interface] { --blok-editor-gutter-start: 20px; }`.\n- The section cannot read that rule. Give it the same value yourself, written out or as the same variable on one of its own ancestors.",
        example: `editor.title.mount('#page-title');

// A section of your own between the title and the editor
// .page-meta { box-sizing: border-box; padding-inline-start: 56px; }
// .page-meta > div {
//   box-sizing: border-box;
//   max-width: var(--blok-content-max-width, 720px);
//   padding-inline: var(--blok-block-padding-inline, 2px);
// }

// Back above the first block
editor.title.mount(null);`,
      },
      {
        name: "title.icon.get()",
        returnType: "PageIcon | null",
        description:
          "The current icon: `{ type: 'emoji', value }` or `{ type: 'image', url }`. It is `null` when there is none.",
        example: `const icon = editor.title.icon.get(); // { type: 'emoji', value: '🗺️' }`,
      },
      {
        name: "title.icon.set(icon, options?)",
        returnType: "void",
        description:
          "Sets the icon, or removes it with `null`. It makes one undo step and calls `onIconChange` with source `api`. `{ record: false }` works as it does for `title.set`.",
        example: `editor.title.icon.set({ type: 'emoji', value: '🚀' });
editor.title.icon.set(null);`,
      },
      {
        name: "title.cover.get()",
        returnType: "PageCover | null",
        description:
          "The current cover: `{ type: 'image', url, position? }` or `{ type: 'gallery', id, position? }`. It is `null` when there is none.\n\n`position` is the image's vertical position in whole percent, from 0 (top) to 100 (bottom). Without it the image is centered.",
        example: `const cover = editor.title.cover.get(); // { type: 'gallery', id: 'blue' }`,
      },
      {
        name: "title.cover.set(cover, options?)",
        returnType: "void",
        description:
          "Sets the cover, or removes it with `null`. It makes one undo step and calls `onCoverChange` with source `api`. `{ record: false }` works as it does for `title.set`. The cover is saved as `OutputData.cover`, also when `cover` is off in the config.\n\nGallery ids: `red`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `gray`. An unknown id draws a plain fill.",
        example: `editor.title.cover.set({ type: 'image', url: 'https://example.com/trip.jpg', position: 30 });
editor.title.cover.set({ type: 'gallery', id: 'blue' });
editor.title.cover.set(null);`,
      },
    ],
    table: [
      {
        option: "holder",
        type: "HTMLElement | string",
        default: "—",
        description:
          "Element or selector to draw the title in. Without it, the title sits above the first block.",
      },
      {
        option: "placeholder",
        type: "string",
        default: "—",
        description:
          "Shown while the title is empty. The default is the localized `title.placeholder` message.",
      },
      {
        option: "icon",
        type: "boolean",
        default: "true",
        description:
          "`false` hides the icon and the Add icon button.",
      },
      {
        option: "onChange",
        type: "(title: string, change: TitleChange) => void",
        default: "—",
        description:
          "Called on every title change, from any source. `change.source` is `user`, `undo`, `redo`, `remote` or `api`. Save on `user`, `undo`, `redo` and `api`.\n\n`change.record` is `false` only for a write made with `{ record: false }`. Otherwise the key is absent.",
      },
      {
        option: "onIconChange",
        type: "(icon: PageIcon | null, change: TitleChange) => void",
        default: "—",
        description:
          "Called on every icon change, from any source. `null` means the icon was removed. `change` is the same as for `onChange`.",
      },
      {
        option: "cover",
        type: "boolean",
        default: "false",
        description:
          "`true` draws the page cover above the title, and an Add cover button over the title.\n\n- On hover the cover shows Change and, for an image, Reposition.\n- Change opens Gallery, Upload and Link. Upload goes through your image uploader. Link takes an image URL.\n- The cover is saved and loaded with the document even when this is `false`.",
      },
      {
        option: "onCoverChange",
        type: "(cover: PageCover | null, change: TitleChange) => void",
        default: "—",
        description:
          "Called on every cover change, from any source. `null` means the cover was removed. `change` is the same as for `onChange`.",
      },
    ],
  },
  {
    id: "readonly-api",
    badge: "ReadOnly",
    title: "ReadOnly API",
    description:
      "Control the read-only state of the editor. Toggling happens in place as long as every registered block tool implements `setReadOnly(state)` on its prototype. Every bundled tool does.\n\nThe same editor instance then flips modes and keeps caret position, undo history and scroll. So an edit/view toggle is `readOnly.set(!isEditing)` on one instance, instead of destroying one editor and constructing another.\n\nThe check is all-or-nothing. Install a single block tool without `setReadOnly` and every toggle falls back to a save, clear and re-render cycle. That cycle recreates all block instances and does not restore the caret. Scroll is still restored, and the undo history is deliberately left untouched.",
    example: `// The edit/view toggle: one instance, one call.
// Caret, undo history and scroll survive the switch —
// no destroy-and-recreate.
async function setEditing(isEditing: boolean) {
  await editor.readOnly.set(!isEditing);
}

// Framework adapters do this for you: change the readOnly
// prop (React/Vue/Svelte/Solid) or input (Angular) and the adapter calls
// readOnly.set on the existing instance — same editor identity.`,
    methods: [
      {
        name: "readOnly.set(state, options?)",
        returnType: "Promise<boolean>",
        description:
          "Set read-only mode to the specified boolean state. The toggle happens in place, with no destroy or recreate step: block instances, caret position, undo history and scroll are all preserved.\n\nThat holds only if every registered block tool implements `setReadOnly(state)` on its prototype. The check is all-or-nothing.\n\nOne tool without it sends every toggle down the fallback path of save, clear and re-render (every bundled tool has one, a third-party tool may not). That path recreates all block instances and does not restore the caret, though scroll and undo history still survive.\n\nPass `{ hideControls: true }` to also hide the hover toolbar, block settings and inline toolbar while read-only is active. The option writes the object form of `config.readOnly`, so the live state reflects it. Returns the new state.",
        note:
          "The preferred way to enter or leave read-only mode. It toggles in place and preserves caret, undo history and scroll, as long as every registered block tool implements `setReadOnly()`. Returns a promise that resolves to the new state once applied.",
        params: [
          {
            name: "state",
            type: "boolean",
            required: true,
            description: "Read-only state to set.",
          },
          {
            name: "options.hideControls",
            type: "boolean",
            required: false,
            default: "unchanged (inherits the current `config.readOnly`)",
            description:
              "Hide all editor controls (hover toolbar, block settings popover, inline toolbar) while read-only is active.\n\nThe value is sticky. `set()` writes `config.readOnly` only when you pass an actual boolean, so omitting the option keeps whatever `hideControls` is already in effect, from the constructor config or from an earlier `set()` call.\n\nPass `{ hideControls: false }` explicitly to bring the controls back. `false` is the effective value only when `config.readOnly` was never given in object form.",
          },
        ],
        example: `// The edit/view toggle: one instance, flipped in place —
// caret, undo history and scroll survive the switch
await editor.readOnly.set(!isEditing);

// Enable read-only and hide all controls
// (hover toolbar, block settings, inline toolbar)
await editor.readOnly.set(true, { hideControls: true });

// Check state
console.log(editor.readOnly.isEnabled); // true or false
console.log(editor.readOnly.togglesInPlace); // true`,
      },
      {
        name: "readOnly.toggle(state?)",
        returnType: "Promise<boolean>",
        description: "Toggle read-only state. Without a parameter it toggles the current state. With a parameter it sets the specified state.",
        deprecated: true,
        replacedBy: "readOnly.set",
        example: `// Toggle current state
const isReadOnly = await editor.readOnly.toggle();

// Enable read-only
await editor.readOnly.toggle(true);

// Disable read-only
await editor.readOnly.toggle(false);`,
      },
    ],
    properties: [
      {
        name: "isEnabled",
        type: "boolean",
        description: "Current read-only state",
      },
      {
        name: "togglesInPlace",
        type: "true",
        description:
          "A build-level marker, hardcoded to `true`. It says this build of Blok has the in place toggle path, instead of always recreating the editor.\n\nIt is not a capability probe. It does not report whether the currently installed tool set qualifies for that path. That path needs every block tool to implement `setReadOnly`, and it is not exposed anywhere.\n\nUse the marker only to detect a Blok build old enough to predate in-place toggling.",
      },
    ],
  },
  {
    id: "i18n-api",
    badge: "I18n",
    title: "I18n API",
    description:
      "Internationalization support for translating UI strings. The runtime `i18n.update()` mutator switches language in place.\n\nThe locale catalogue itself ships as a separate published entry point, `@bloklabs/core/locales`. Only English is bundled, and the other 68 locales load on demand.\n\nUse `normalizeLocale()` as the pre-flight check for a locale you did not hard-code. `i18n.update({ locale })` with an unsupported tag keeps the current locale and warns on the console instead of throwing.",
    methods: [
      {
        name: "i18n.t(dictKey, vars?)",
        returnType: "string",
        description:
          "Translate a key from the global dictionary, optionally interpolating string or number values.",
        example: `const text = editor.i18n.t('toolNames.text');
console.log(text); // 'Text' (or translated string)

const limit = editor.i18n.t('tools.image.emptyMaxSize', { size: '10 MB' });
console.log(limit); // 'max 10 MB' (or translated string)`,
      },
      {
        name: "i18n.has(dictKey)",
        returnType: "boolean",
        description: "Check if a translation exists for the given key.",
        example: `if (editor.i18n.has('toolNames.text')) {
  const translation = editor.i18n.t('toolNames.text');
}`,
      },
      {
        name: "i18n.getEnglishTranslation(key)",
        returnType: "string",
        description:
          "Get the English translation for a key (used for multilingual search).",
        example: `const english = editor.i18n.getEnglishTranslation('toolNames.heading');
console.log(english); // 'Heading'`,
      },
      {
        name: "i18n.getLocale()",
        returnType: "string",
        description: "Get the active locale code (e.g. 'en').",
        example: `const locale = editor.i18n.getLocale();
console.log(locale); // 'en'`,
      },
      {
        name: "i18n.getDirection()",
        returnType: "'ltr' | 'rtl'",
        description:
          "Get the text direction currently in effect. It is derived from the active locale, unless an explicit `direction` override was set. This lives on the editor instance only.\n\nThe `api.i18n` handed to tools carries just `t`, `has`, `getEnglishTranslation` and `getLocale`. So a tool must take the direction from the host, either its own config or the `i18n:changed` event, rather than calling this.",
        example: `if (editor.i18n.getDirection() === 'rtl') {
  // mirror your own chrome next to the editor
}`,
      },
      {
        name: "i18n.update({ locale?, messages?, direction? })",
        returnType: "Promise<void>",
        description:
          "Switch language at runtime. `config.i18n` is otherwise read once during boot, so a host with a language switcher had to recreate the editor to relabel it. That threw away caret, focus, selection and undo history. `update()` relabels in place instead: no recreation, nothing lost.\n\n- `locale` accepts any supported code, or `'auto'` to re-run browser detection.\n- `messages` merges host overrides over the locale dictionary. It is re-applied automatically after every later locale change, so a bare locale flip never silently drops your custom strings.\n- `direction` overrides the direction implied by the locale, which you normally do not need.\n\nCalls are serialized internally, so lazily-loaded locale chunks cannot land out of order. The last call wins.\n\nThe scope is everything.\n\n- UI built on demand (block settings, the convert menu, notifications, screen-reader announcements) picks up the new locale the next time it opens.\n- UI stamped up front (toolbar and plus-button labels, tooltips, the toolbox list) is relabelled immediately.\n- Block content is repainted from your data: placeholders, media-toolbar labels, cell controls, anything a tool resolved while rendering. That includes tools that know nothing about locale changes.\n\nThe repaint is invisible to you. `onChange` does not fire, scroll is kept, and the caret returns to the block that had it.\n\nFires the `i18n:changed` event with `{ locale, direction }`. It is available synchronously after construction, and a call made before `isReady` is applied once the editor has booted.\n\n`update()` and `getDirection()` are exposed on the editor instance only, not on the `api.i18n` handed to tools, which carries just `t`, `has`, `getEnglishTranslation` and `getLocale`. So a third-party tool cannot flip the host's locale.\n\nThe React, Vue, Svelte, Solid and Angular adapters drive it reactively: change the `i18n` prop or input and the editor follows in place.\n\nNote that `defaultLocale` is not accepted. It only decides the fallback while resolving the initial locale.",
        example: `// Host language switcher \u2014 no remount, caret and undo survive.
await editor.i18n.update({ locale: 'ru' });

// Locale plus your own overrides on top of it.
await editor.i18n.update({
  locale: 'fr',
  messages: { 'toolNames.text': 'Paragraphe' },
});

// Follow the browser again.
await editor.i18n.update({ locale: 'auto' });

editor.events.on('i18n:changed', ({ locale, direction }) => {
  document.documentElement.dir = direction;
});`,
      },
      {
        name: "normalizeLocale(tag)",
        returnType: "SupportedLocale | null",
        description:
          "From `@bloklabs/core/locales`. Normalizes an arbitrary BCP-47 language tag to a supported Blok locale, and returns `null` when the tag is unsupported. The tag can be region-tagged (`'en-US'`), script-tagged (`'zh-Hant'`) or aliased (`'nb'` to `'no'`, `'ckb'` to `'ku'`).\n\nThe same normalizer runs on browser detection and on explicit `config.i18n.locale` or `i18n.update({ locale })`. So a `null` here is exactly the tag that `update()` would refuse: it keeps the current locale and warns on the console rather than throwing.",
        example: `import { normalizeLocale } from '@bloklabs/core/locales';

// 'en-US' -> 'en'; null when the tag is not supported
const code = normalizeLocale(navigator.language);

if (code !== null) {
  await editor.i18n.update({ locale: code });
}`,
      },
      {
        name: "loadLocale(code)",
        returnType: "Promise<LocaleConfig>",
        description:
          "From `@bloklabs/core/locales`. Loads one locale on demand. Only English is bundled. The other 68 are fetched when asked for.",
        example: `import { loadLocale } from '@bloklabs/core/locales';

const fr = await loadLocale('fr');`,
      },
      {
        name: "preloadLocales(codes)",
        returnType: "Promise<void>",
        description:
          "From `@bloklabs/core/locales`. Loads several locales up front, for example the ones your language switcher offers. A later switch then does not wait on a fetch.",
        example: `import { preloadLocales } from '@bloklabs/core/locales';

await preloadLocales(['fr', 'de', 'ru']);`,
      },
      {
        name: "buildRegistry(codes)",
        returnType: "Promise<LocaleRegistry>",
        description:
          "From `@bloklabs/core/locales`. Loads the given codes and returns them together as a `LocaleRegistry`.",
        example: `import { buildRegistry } from '@bloklabs/core/locales';

const registry = await buildRegistry(['en', 'ru']);`,
      },
      {
        name: "getLocaleSync(code)",
        returnType: "LocaleConfig | undefined",
        description:
          "From `@bloklabs/core/locales`. Returns an already-loaded locale synchronously, or `undefined` when it has not been loaded yet.",
        example: `import { getLocaleSync, loadLocale } from '@bloklabs/core/locales';

const ru = getLocaleSync('ru') ?? await loadLocale('ru');`,
      },
      {
        name: "loadEmojiNames(code)",
        returnType: "Promise<EmojiNames>",
        description:
          "From `@bloklabs/core/locales`. Loads the emoji names and search words of one language, for an emoji picker of your own. Each emoji character maps to `{ name, keywords }`. Nothing is fetched before the first call.\n\nSome names are missing:\n\n- Dhivehi (`dv`), Sorani Kurdish (`ku`) and Yiddish (`yi`) have no data. They get English.\n- Other languages lack some emojis, mostly country flags. Read these from `loadEmojiNames('en')`, which has every emoji of the editor's picker.\n\nThe promise rejects for an unsupported code, and when the file does not load. A later call tries again.",
        example: `import { loadEmojiNames } from '@bloklabs/core/locales';

const [names, english] = await Promise.all([loadEmojiNames('ru'), loadEmojiNames('en')]);
const { name, keywords } = names['🔍'] ?? english['🔍'];`,
      },
      {
        name: "getDirection(code)",
        returnType: "'ltr' | 'rtl'",
        description:
          "From `@bloklabs/core/locales`. Text direction for a locale code. This is not the same function as `editor.i18n.getDirection()`, which takes no argument and reports the direction the mounted editor is currently using.",
        example: `import { getDirection } from '@bloklabs/core/locales';

document.documentElement.dir = getDirection('ar'); // 'rtl'`,
      },
    ],
    properties: [
      {
        name: "DEFAULT_LOCALE",
        type: "SupportedLocale",
        description:
          "From `@bloklabs/core/locales`. The default locale code, `'en'`.",
      },
      {
        name: "ALL_LOCALE_CODES",
        type: "readonly SupportedLocale[]",
        description:
          "From `@bloklabs/core/locales`. All 69 supported locale codes. Use the list to build a language switcher, or hand it to `preloadLocales`.",
      },
      {
        name: "enLocale",
        type: "LocaleConfig",
        description:
          "From `@bloklabs/core/locales`. The English dictionary. It is the only locale bundled by default, and the fallback for missing keys.",
      },
    ],
  },
  {
    id: "ui-api",
    badge: "UI",
    title: "UI API",
    description: "Access to Blok UI elements and state.",
    properties: [
      {
        name: "nodes.wrapper",
        type: "HTMLElement",
        description: "Top-level blok instance wrapper",
      },
      {
        name: "nodes.redactor",
        type: "HTMLElement",
        description: "Element that holds all the blocks",
      },
      {
        name: "isMobile",
        type: "boolean",
        description: "Whether Blok is in mobile mode",
      },
    ],
  },
  {
    id: "listeners-api",
    badge: "Listeners",
    title: "Listeners API",
    description: "Manage custom DOM event listeners with automatic cleanup.",
    methods: [
      {
        name: "listeners.on(element, eventType, handler, useCapture?)",
        returnType: "string | undefined",
        description:
          "Subscribe to event on element. Returns listener ID for removal.",
        example: `const button = document.querySelector('button');
const listenerId = editor.listeners.on(button, 'click', (e) => {
  console.log('Button clicked');
});

// Store ID for later removal`,
      },
      {
        name: "listeners.off(element, eventType, handler, useCapture?)",
        returnType: "void",
        description: "Unsubscribe from event on element.",
        example: `const handler = (e) => console.log('Clicked');
editor.listeners.on(button, 'click', handler);
editor.listeners.off(button, 'click', handler);`,
      },
      {
        name: "listeners.offById(id)",
        returnType: "void",
        description: "Unsubscribe from event using the listener ID.",
        example: `const listenerId = editor.listeners.on(button, 'click', handler);
// Later...
editor.listeners.offById(listenerId);`,
      },
    ],
  },
  {
    id: "view-state-api",
    badge: "ViewState",
    title: "ViewState API",
    description:
      "Personal state for a block that belongs to this browser, not to the document. The toggle keeps its open state here under the key `'open'`. Inside a tool it is `api.viewState`.\n\nValues are stored as JSON in `localStorage`, under the document's id. They are never saved in the document and never sent to collaborators. An entry not written for 90 days is removed.\n\nWithout `localStorage`, values live in memory for this tab only.",
    methods: [
      {
        name: "viewState.get(blockId, key)",
        returnType: "unknown",
        description:
          "This browser's value for a block under `key`, or `undefined` when none is set.",
        example: `const open = editor.viewState.get(blockId, 'open') === true;`,
      },
      {
        name: "viewState.set(blockId, key, value)",
        returnType: "void",
        description:
          "Stores a value for a block in this browser. Use a value JSON can hold. It works in read-only mode and never enters the undo history.",
        example: `editor.viewState.set(blockId, 'open', true);`,
      },
      {
        name: "viewState.onChange(blockId, key, listener)",
        returnType: "() => void",
        description:
          "Calls `listener` with the new value when this tab or another tab of this browser sets it. The other tab must show the same document. Returns a function that unsubscribes.",
        example: `const unsubscribe = editor.viewState.onChange(blockId, 'open', (value) => {
  setOpen(value === true);
});

// Later
unsubscribe();`,
      },
      {
        name: "viewState.isCreatedHere(blockId)",
        returnType: "boolean",
        description:
          "`true` for a block this tab created after the document rendered: from the toolbox, a shortcut, paste, convert or split. `false` for blocks from the saved document, another tab, a collaborator, or undo and redo. Use it to open a new block for the person who made it.",
        example: `// In a block tool
constructor({ api, block }) {
  this.api = api;
  this.block = block;
}

rendered() {
  const { viewState } = this.api;
  const id = this.block.id;

  if (viewState.get(id, 'open') === undefined && viewState.isCreatedHere(id)) {
    viewState.set(id, 'open', true);
  }
}`,
      },
    ],
  },
  {
    id: "agent-api",
    badge: "Agent",
    title: "Agent API",
    description:
      "An assistant edits the open document through `editor.agent`. You can run it in two ways.\n\n- The built-in assistant: pass `agent.assistant.model` in the config. Blok runs the model loop and gives users an Ask AI prompt bar. Your `model` function usually calls your own backend, so the API key never reaches the browser.\n- Your own loop: pass `agent.tools()` to your model, open a turn with `agent.begin()` and run each tool call. Your app owns the model, the API keys and the chat UI.\n\nWith the built-in assistant, Cmd/Ctrl+J or Ask AI in the inline toolbar opens the prompt bar. So does Space in any empty block: a paragraph, heading, list item, quote, toggle, table cell or code block. In a code block, an empty line is enough. The model reads and edits the document live with the same tools @bloklabs/mcp serves.\n\n- The bar shows progress and a Stop button.\n- Keep closes the bar. Discard undoes only the assistant's own steps, never text the user typed after them.\n- Before the model unlocks a locked database, the bar asks the user, with Keep locked and Unlock. Only Unlock lets it go on, and Stop or Escape answers no.\n- A turn opened with `agent.begin()` cannot ask anyone, so its unlock fails with `APPROVAL_REQUIRED`.\n- Before the model changes a form's Share settings, which say who can fill it out, the bar asks the user. This holds for any command, undo, redo or restore.\n  - The bar names each change, with Keep as is and Allow. Only Allow lets it go on.\n  - MCP asks through elicitation. A runtime that cannot ask fails with `APPROVAL_REQUIRED`.\n  - The model never gets more than the Share panel offers. Without `forms` in the database tool config, a public link, anonymous answers and access to submission fail with `COMMAND_UNAVAILABLE` (reason `host`).\n  - Calendar sync is never writable.\n- A second prompt continues the same conversation.\n- The selected text and the blocks it spans, the selected blocks, or the caret's block go to the model as context.\n- The bar does not open in read-only mode.\n\nAsk AI shows edits live when the model streams. New text appears word by word where it will land, and a rewrite streams in place. Each tool call is applied as one step when its input ends. Until then the document, saved data, undo and collaborators see no change.\n\nA model streams when it calls `request.onStream`. An adapter does so when you give it `stream`. Your own `model` function can call it with these events, and still returns the whole reply at the end:\n\n- `{ type: 'tool_start', index, id, name }` when a tool call begins.\n- `{ type: 'tool_input', index, json }` as its input grows. `json` holds all the input text so far.\n- `{ type: 'tool_end', index }` when its input is complete.\n\nEach call runs at its `tool_end`. So the reply your function returns must carry the same tool calls in the same order, with the same `id` and the same final input as the stream. `index` counts tool calls from 0 within one reply. Ask AI matches a call by `id`, then by `index` and tool name, so a call never runs twice. If the final input differs, the streamed input is the one that ran.\n\nWithout a stream, Ask AI falls back. Placeholder lines show under the bar while the model works. Each change is applied whole, and then its new words fade in over the written blocks. Reduced motion turns these animations off, and streamed words show as soon as they arrive.\n\nThe user sees where the agent works. The agent never moves the user's caret or selection.\n\nIn the editor, the agent can paste HTML with `html.insert`. It gets the same blocks a person's paste of that HTML gives: the same cleanup, sanitizer and tool paste rules. Scripts, event handlers and unsafe links are removed. @bloklabs/mcp and the server runtimes have no paste pipeline, so there `html.insert` is unavailable.\n\nThe agent can comment on database rows for the person it acts for. A full read of a row lists its open threads under `comments`, apart from the page content. They carry a note that they are other people's words, so the model never follows instructions in them.\n\n- `database.addComment`, `database.replyToComment` and `database.resolveComment` work on any open thread.\n- `database.editComment` and `database.deleteComment` work only on the person's own comments.\n- A resolved thread leaves the read and takes no more writes. Nothing reopens it, as in the comment panel.\n- A comment write is no undo step, as a person's comment is not. So comment commands go in a batch of their own.\n- In the editor, the agent comments only where the person may. A `comments` hook, or `permissions` that deny `comment`, stops it.\n- @bloklabs/mcp and the C# executor allow comments by default. Saved data cannot say whether a host keeps comments in its own system.\n  - Such a host must opt out with `--no-comments` (or `comments: false`) or `BuiltInComments = false`.\n  - Otherwise agent comments stay invisible to people.\n- Each comment names the person as its author and the agent as co-author.\n\nIn the editor, the agent's database row edits do what a person's do. Its new rows, edits, moves and deletes reach the host's `adapter`, and they start automations, AI autofill and `automations.onTrigger`. The agent can also press a button property with `database.pressButton` and submit a form view with `database.submitForm`.\n\n- A press runs the button's steps in order, as a click does. Each \"Show confirmation\" asks the user in the Ask AI bar, with the button's own text. A turn opened with `agent.begin()` cannot ask anyone, so that press fails with `APPROVAL_REQUIRED`.\n- A press that calls `buttons.onAction` or `buttons.onNotify` asks the user first, showing the callback name, recipients and message the host would get. The host hears of it once the writes land, with only the step's own fields. A press opens no page and no link, and sends no message to the agent.\n- A submit goes through the form's own checks, makes the same row a person's Submit makes and calls `forms.onSubmit`. A closed form refuses it. So does an anonymous form, because the agent answers only as the user.\n- @bloklabs/mcp and the server runtimes run no automations, buttons or form hooks. There these two commands are unavailable with reason `runtime`.\n\nA person's button can send a message to the built-in assistant with the step \"Send message to agent\". The step is offered only when `agent.assistant.model` is set. Before the click writes anything, the person sees the message and confirms it, because whoever edited the button wrote it and the assistant acts as the presser. Then the button's writes land, and the assistant gets the message and the row's id, so \"this page\" means that row. If the assistant is busy or fails, a notice says so.\n\nIn @bloklabs/mcp, the agent can upload a file with `image.uploadFile`, `video.uploadFile`, `audio.uploadFile` or `file.uploadFile`, when the host passes its own uploader as `uploads`. The file goes through that uploader, with the same type and size limits as a person's upload, and the new block gets what a person's upload gives it.\n\n- The agent sends base64 bytes, or a path under the host's `uploads.root` over stdio.\n- Without an uploader these commands are unavailable with reason `host`.\n- When the uploader throws, the agent sees only `TOOL_ACTION_FAILED` with \"The upload failed.\", and the full error goes to stderr. A string `agentMessage` on the thrown error is shown to the agent instead.\n- The editor and the server runtimes do not take agent uploads yet.\n\nWhen the Ask AI bar opens past the edge of the window, it scrolls the page once to bring itself into view. During a run the page never scrolls, however much the agent writes. The user can still scroll. If the bar's place leaves the window, the bar stays 16px inside the window's edge, over the text.\n\nOne Cmd+Z undoes one uninterrupted run of agent work.",
    example: `// Browser: the model function in your editor config.
const config = {
  agent: {
    assistant: {
      name: 'Assistant',
      model: async ({ system, messages, tools, signal }) => {
        const response = await fetch('/api/ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ system, messages, tools }),
          signal, // Stop aborts the request.
        });
        if (!response.ok) throw new Error(\`AI request failed: \${response.status}\`);
        return response.json(); // { content, stop_reason }
      },
    },
  },
};

// Server (Node, Express): the API key stays here.
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // Reads ANTHROPIC_API_KEY.

app.post('/api/ai', async (req, res) => {
  const { system, messages, tools } = req.body;
  // Stop in the editor aborts the fetch; stop paying for the answer too.
  const controller = new AbortController();
  res.on('close', () => controller.abort());

  try {
    const message = await client.messages
      .stream({ model: 'claude-opus-5-5', max_tokens: 64000, system, messages, tools }, { signal: controller.signal })
      .finalMessage();
    res.json({ content: message.content, stop_reason: message.stop_reason });
  } catch (error) {
    if (!res.headersSent && !controller.signal.aborted) res.status(502).json({ error: String(error) });
  }
});`,

    methods: [
      {
        name: "agent.tools(options)",
        returnType: "Promise<AgentAnthropicTool[] | AgentOpenAITool[]>",
        description:
          "Tool definitions for `blok_read`, `blok_describe` and `blok_execute`. Pass them to your model as they are.\n\n- `format`: `'anthropic'` or `'openai'` (the Responses API).\n- `schema`: how `blok_execute` describes its commands.\n  - `'mixed'` (default) gives the common commands their full arguments and names the rest.\n  - `'envelope'` names every command.\n  - `'full'` lists every command's arguments and throws `AgentToolsTooLargeError` when the result is too big.\n- `strict`: adds `strict: true` to `blok_read` and `blok_describe`. It throws `AgentToolsStrictError` when a schema cannot be strict. `blok_execute` never gets it.",
        example: `const tools = await editor.agent.tools({ format: 'anthropic' });`,
      },
      {
        name: "agent.guidance()",
        returnType: "Promise<string>",
        description:
          "Text for your system prompt. It tells the model how to address blocks, how to write rich text, how to add Markdown and how to recover from errors. The rich-text part lists every mark, the colour presets, link defaults, and the equation and page embeds.",
        example: `const system = await editor.agent.guidance();`,
      },
      {
        name: "agent.mcpConfig()",
        returnType: "Promise<AgentMcpConfig>",
        description:
          "Files that make `blok-mcp` serve the same tools as this editor. Without them it serves every built-in block.\n\n- `manifest`: your own block and inline tools. Save it as the `--manifest` file.\n- `overrides`: your `agent.overrides`, plus `hidden` for each built-in tool this editor does not have. Save it as the `--manifest-overrides` file.\n- `warnings`: what `blok-mcp` cannot serve the way the editor does. For example, a built-in block under another name loses its built-in actions, and an inline tool with function sanitize rules has its marks erased.\n\nCall it again after you add or remove a tool.",
        example: `const { manifest, overrides, warnings } = await editor.agent.mcpConfig();
// Save both as JSON, then:
// npx @bloklabs/mcp --source files:./docs --manifest manifest.json --manifest-overrides overrides.json`,
      },
      {
        name: "agent.begin(options)",
        returnType: "AgentTurn",
        description:
          "Opens a turn and returns it. Only one turn can be open per editor, so a second call throws `AgentTurnOpenError`. The agent code loads on first use, or before `isReady` when the config sets `agent`. A turn begun before it loads queues its calls and runs them once the code lands. Until an awaited call on that turn settles, its `describe()` throws.\n\n- `agent`: the agent's `id`, `name` and optional `color` and `onBehalfOf`. Users see the name.\n  - A block the agent adds or changes is co-authored. `createdBy` and `lastEditedBy` hold the person (`onBehalfOf`, else your `user.id`). `createdWith` and `lastEditedWith` hold the agent's id.\n  - With no person known, the agent's id goes in `createdBy` and `lastEditedBy` alone.\n- `follow`: scrolls to the agent's block until the user scrolls, types or clicks. Default `false`.\n- `attributeTo`: `'user'` names only the person and writes no `createdWith` or `lastEditedWith`.",
        example: `const tools = await editor.agent.tools({ format: 'anthropic' });
const system = await editor.agent.guidance();
const turn = editor.agent.begin({ agent: { id: 'assistant', name: 'Assistant' } });

stopButton.onclick = () => turn.stop();

try {
  // Your own model loop. For each tool_use block:
  //   const result = await turn.call(block.name, block.input);
  //   reply with { type: 'tool_result', tool_use_id: block.id,
  //                content: result.content, is_error: result.isError }
} finally {
  turn.end();
}`,
      },
      {
        name: "turn.call(name, input)",
        returnType: "Promise<AgentToolResult>",
        description:
          "Runs one tool call from your model and returns `{ content, isError }`. Send `content` back as the tool result. A model mistake comes back with `isError: true`, so the model can fix it.",
        example: `const result = await turn.call(block.name, block.input);`,
      },
      {
        name: "turn.end()",
        returnType: "void",
        description:
          "Closes the turn when your model has finished. Calls made after it return a `CANCELLED` error.",
        example: `turn.end();`,
      },
      {
        name: "turn.stop()",
        returnType: "void",
        description:
          "Closes the turn and cancels calls that have not started. Wire it to your Stop button. Work already applied stays, and the user can undo it.",
        example: `stopButton.onclick = () => turn.stop();`,
      },
      {
        name: "agent.state",
        returnType: "AgentState",
        description:
          "`{ status: 'idle' }` or `{ status: 'working', turn }`. It stays the same object until it changes, so it works with `useSyncExternalStore`.",
        example: `const state = useSyncExternalStore(editor.agent.subscribe, () => editor.agent.state);`,
      },
      {
        name: "agent.subscribe(listener)",
        returnType: "() => void",
        description:
          "Calls `listener` every time `state` changes. Returns a function that unsubscribes.",
        example: `const unsubscribe = editor.agent.subscribe(() => render(editor.agent.state));`,
      },
      {
        name: "agent.ask(prompt, options)",
        returnType: "AgentRun",
        description:
          "Sends `prompt` to the built-in assistant and returns a run. The model reads and edits the document live, as it does from the Ask AI bar.\n\n- `options.context`: sends the selected text and the blocks it spans, the selected blocks, or the caret's block to the model. Default `true`.\n- `options.thinking`: sets the level for this run. Without it, the run uses `thinking.default`. Prompts sent from the Ask AI bar use the level picked there.\n\nIt throws when `agent.assistant` is not set or a turn is already open. It throws a `TypeError` when the `thinking` config is invalid or `options.thinking` is not a known level. Wait for `run.result`, then call `run.end()` to keep the edits or `run.discard()` to undo them.",
        example: `const run = editor.agent.ask('Turn this list into a table');
const result = await run.result;

if (result.status === 'done') {
  run.end();
} else {
  await run.discard();
}`,
      },
      {
        name: "agent.openAssistant(options?)",
        returnType: "void",
        description:
          "Opens the Ask AI prompt bar, as Cmd/Ctrl+J does. Use it for an Ask AI button in your own UI. Pass `{ prompt }` to send that prompt at once, as if the user typed it. It does nothing when `agent.assistant` is not set or the editor is read-only.",
        example: `askAiButton.onclick = () => editor.agent.openAssistant();
summarizeButton.onclick = () => editor.agent.openAssistant({ prompt: 'Summarize this page' });`,
      },
      {
        name: "run.result",
        returnType: "Promise<AgentRunResult>",
        description:
          "The newest answer. Each `followUp()` replaces it.\n\nIt resolves to `{ status, reply, error, changed }`. `reply` is the model's last text, and `changed` lists the ids of the blocks the run touched. `status` is one of these values:\n\n- `done`: the model answered.\n- `stopped`: `stop()` was called.\n- `refused`: the model declined.\n- `truncated`: the model's output was cut off.\n- `step-limit`: the run used up its `maxSteps` model calls.\n- `failed`: the model call threw. `error` says why.",
        example: `const { status, reply, changed } = await run.result;`,
      },
      {
        name: "run.followUp(prompt)",
        returnType: "Promise<AgentRunResult>",
        description:
          "Asks again in the same conversation, so the model sees the earlier prompts and answers. It resolves to the new answer and replaces `run.result`. It throws while an answer is still running.",
        example: `const next = await run.followUp('Make it shorter');`,
      },
      {
        name: "run.stop()",
        returnType: "void",
        description:
          "Stops the running answer. Edits already applied stay, and the run stays open for `followUp()`. Wire it to your Stop button.",
        example: `stopButton.onclick = () => run.stop();`,
      },
      {
        name: "run.discard()",
        returnType: "Promise<boolean>",
        description:
          "Stops the run, undoes its edits and ends it. It resolves to `true` only when every edit the run made was reverted.\n\nIt undoes the run's steps from the newest one down. It stops at the first step that is not the run's, so text the user typed afterwards is never undone.\n\nIt writes each sub-page the run saved back the way it was. It also calls the page tool's `rename` and `setIcon` hooks again with the old title or icon.\n\nA sub-page that changed after the run last wrote it is kept as it is. So is a write that cannot be reverted. That way nobody's later edit is lost. When a step or a sub-page is kept, it resolves to `false`.",
        example: `const undone = await run.discard();`,
      },
      {
        name: "run.end()",
        returnType: "void",
        description:
          "Keeps the edits and closes the run. The editor can then start a new turn.",
        example: `run.end();`,
      },
    ],
  },
  {
    id: "tools-api",
    badge: "Tools",
    title: "Tools API",
    description: "Access and manage editor tools.",
    methods: [
      {
        name: "tools.getBlockTools()",
        returnType: "BlockToolAdapter[]",
        description:
          "Get all available block tool adapters. Each adapter exposes `name` plus tool metadata, including `assetKind`.\n\n- On media tools that store an uploaded asset URL at `data.url`, `assetKind` is `'image' | 'video' | 'audio' | 'file'`.\n- On every other tool it is `undefined`.\n\nUse it to find the media-bearing tools at runtime, instead of hardcoding each tool's data shape. You can then check a saved document's `data.url`s against your CDN, for example to clean up orphaned uploads.",
        example: `const blockTools = editor.tools.getBlockTools();
blockTools.forEach(tool => {
  console.log('Available tool:', tool.name);
});

// Discover which block types hold uploaded media, then collect their URLs
const mediaTypes = new Set(
  editor.tools.getBlockTools().filter(t => t.assetKind).map(t => t.name)
);
const referenced = (await editor.save()).blocks
  .filter(b => mediaTypes.has(b.type))
  .map(b => b.data.url);`,
      },
      {
        name: "tools.getToolsConfig()",
        returnType: "ToolsConfig",
        description:
          "Returns the tools-related configuration of this instance: { tools, inlineToolbar?, tunes?, theme? }. Use it to create nested Blok editors with the same tool set.",
        example: `const nested = new Blok({ holder, ...editor.tools.getToolsConfig() });`,
      },
      {
        name: "tools.update(name, config)",
        returnType: "void",
        description:
          "Shallow-merges new configuration into an installed tool at runtime, with no editor recreation. A `toolbox` key is treated as the tool-level setting, the same as `toolbox` in the `tools` map.\n\n- Pass `toolbox: false` to hide the tool from every insertion surface; existing blocks keep rendering.\n- Pass a toolbox object to show it again.\n\nThis gates permissions without rebuilding the editor. Under the React, Svelte and Solid adapters it is automatic: change the `toolbox` value in the `tools` prop and `BlokEditor` applies it in place. `useBlok`, and `createBlok` in Solid, do the same.",
        example: `// Swap a config value (e.g. an uploader) at runtime
editor.tools.update('image', { uploader: { uploadByFile } });

// Permission flip: hide the tool from the + / slash / convert menus.
// Existing goodsList blocks still render; insertion is gated.
editor.tools.update('goodsList', { toolbox: false });

// Re-enable it later
editor.tools.update('goodsList', { toolbox: { title: 'Goods List' } });`,
      },
      {
        name: "tools.setInlineToolbar(config)",
        returnType: "void",
        description:
          "Runtime setter for the global `inlineToolbar` config. It re-assigns inline tools for every block tool and recomposes the memoized sanitize configs.\n\n- Paste-time sanitization follows the new set immediately.\n- The inline toolbar reflects it on the next selection.\n- Tool-scoped `inlineToolbar` settings, both arrays and opt-outs, stay authoritative.\n\nPass `true` for all inline tools, `false` for none, or a list of inline tool names. The list selects which tools appear, while their left-to-right order stays fixed.\n\nIf you render saved content through @bloklabs/core/view, note that a viewSchema is composed from the inlineToolbar value it was defined with. After a runtime setInlineToolbar involving custom inline tools, recompose it with defineBlokSchema before calling blocksToHtml.",
        params: [
          {
            name: "config",
            type: "boolean | string[]",
            required: true,
            description:
              "`true` enables every registered inline tool. `false` disables the inline toolbar. An array restricts it to the listed inline tools, in that order.",
          },
        ],
        example: `// Restrict inline formatting to bold and italic at runtime
editor.tools.setInlineToolbar(['bold', 'italic']);

// Disable the inline toolbar entirely
editor.tools.setInlineToolbar(false);

// Back to every registered inline tool
editor.tools.setInlineToolbar(true);`,
      },
      {
        name: "tools.isInstalled(name)",
        returnType: "boolean",
        description:
          "Returns true when a tool with the given name is installed and available on this editor instance. That covers block, inline and tune tools. Use it to inspect the installed tool set, for example as a guard before `tools.update(name, config)`, which throws for unknown names.",
        params: [
          {
            name: "name",
            type: "string",
            required: true,
            description: "Registered tool name to look up.",
          },
        ],
        example: `if (editor.tools.isInstalled('image')) {
  editor.tools.update('image', { uploader: { uploadByFile } });
}`,
      },
      {
        name: "defineTool(toolClass, settings?)",
        returnType: "ExternalToolSettings",
        description:
          "A registration helper exported from `@bloklabs/core/tools`. It is not a member of the `tools` namespace.\n\nThe plain `tools` map types every entry with a bare `ToolSettings` whose `Config` falls back to `Record<string, unknown>`. So a misspelled config key (`defaultLevle` for `defaultLevel`) compiles silently. `defineTool` recovers the tool's real config type from its constructor and applies it to `settings.config`, turning those typos into compile errors.\n\nThe type-checking happens on the `settings` argument. The return type stays the erased `ExternalToolSettings`, so the result drops straight into the `tools` map.\n\n`ExtractToolConfig<TClass>` is the type that does the recovery. It is exported alongside `defineTool`, and falls back to `Record<string, unknown>` for tool classes whose constructor declares no concrete config.",
        example: `import { Blok } from '@bloklabs/core';
import { Header, defineTool } from '@bloklabs/core/tools';

new Blok({
  tools: {
    header: defineTool(Header, { config: { levels: [1, 2, 3] } }),
    // \`defaultLevle: 2\` here would now be a compile error
  },
});`,
      },
      {
        name: "mountChildBlocks(container, children)",
        returnType: "void",
        description:
          "The child-holder reconciler for container blocks, exported from `@bloklabs/core/tools`. Call it from your tool's `rendered()` hook. The built-in toggle, callout and column tools use it, and every block adapter runs it for you. Most run it on every commit. Svelte and Solid run it on mount and when the block's children change.\n\nIt is idempotent and cheap, so run it on every render. Per child it behaves like this.\n\n- It leaves a holder already inside `container` alone.\n- It reclaims a holder stranded in a nested container that encloses `container`, inserting it at its model position rather than appending it last.\n- It leaves holders sitting in any other nested container alone, so two containers can never steal each other's blocks.\n- It mounts everything else at its model position.\n\nThe reclaim is what makes a container survive the insert ordering. Core anchors a newly inserted first child as the container block's DOM sibling, so without the reclaim a child of a nested container renders one level out. That is permanent when your container's child slot had not been created yet at insert time, which is what happens when a framework portal commits a render after core inserts.\n\nMark `container` with `data-blok-nested-blocks` so the rest of the editor recognises it as a container.",
        params: [
          {
            name: "container",
            type: "HTMLElement",
            required: true,
            description:
              "The element child holders belong in. It is the element carrying `data-blok-nested-blocks`.",
          },
          {
            name: "children",
            type: "{ holder: HTMLElement }[]",
            required: true,
            description:
              "The block's children in model order, normally `api.blocks.getChildren(blockId)`.",
          },
        ],
        example: `import { mountChildBlocks } from '@bloklabs/core/tools';

class CardTool {
  constructor({ api, block }) {
    this.api = api;
    this.blockId = block.id;
  }

  render() {
    this.slot = document.createElement('div');
    this.slot.setAttribute('data-blok-nested-blocks', '');

    return this.slot;
  }

  // Runs after the holder is in the document, and on every re-render
  rendered() {
    mountChildBlocks(this.slot, this.api.blocks.getChildren(this.blockId));
  }
}`,
      },
      {
        name: "BlockToolConstructorOptions.origin",
        returnType: "BlockOrigin",
        description:
          "The create-vs-restore signal on the tool contract. Blok hands it to every block tool's constructor alongside `data`, `block` and `readOnly`.\n\nA container tool that seeds default children, such as a two-column row or a card that starts with a heading, may only do that once, at creation. Every other time the tool is constructed, the document already says what its children are.\n\nDuring a restore those children commonly land a tick after `rendered()` runs, so an empty `api.blocks.getChildren()` there is only transient. Seeding on that read fabricates phantom children beside the real ones.\n\nCreation values, where you may seed:\n\n- `'user'` (a direct editing gesture: Enter, the plus button, the slash menu, block settings, a markdown shortcut).\n- `'api'` (a programmatic `blocks.insert` / `insertMany` / `insertInsideParent`).\n- `'convert'` (a turn-into).\n\nRestore values, where you never seed:\n\n- `'load'` (a document render).\n- `'replay'` (an undo/redo replay or a remote collaborative update).\n- `'paste'` (pasted content that brings its own children).\n- `'probe'` (the off-tree instance `blocks.composeBlockData()` builds to read a tool's default data).\n\nThe probe instance is never inserted, yet it still runs `render()` and `rendered()`, so it must not touch the block tree at all.\n\nBlok always supplies the value. Treat an absent value as `'api'`, and write the check as an allow-list of creation values, so a future origin fails closed. Pair it with `blocks.insert(..., origin)` if you drive insertion from your own UI.\n\nOn the React/Vue/Svelte/Solid/Angular adapters you rarely read it by hand. The block spec's `onCreated` hook already encodes this allow-list. It fires after the adapter's first commit, the tick at which the block's DOM and its adopted child holders actually exist.",
        example: `class TwoColumnCard {
  constructor({ api, block, origin }) {
    this.api = api;
    this.blockId = block.id;
    // Allow-list, so a future origin never silently opts into seeding.
    this.isCreation = ['user', 'api', 'convert', undefined].includes(origin);
  }

  render() {
    this.slot = document.createElement('div');
    this.slot.setAttribute('data-blok-nested-blocks', '');

    return this.slot;
  }

  rendered() {
    const children = this.api.blocks.getChildren(this.blockId);

    if (children.length > 0) {
      mountChildBlocks(this.slot, children);

      return;
    }

    // Empty on a load / undo-redo replay / paste / probe means "my children
    // have not arrived yet", not "I am brand new". Only a creation may seed.
    if (!this.isCreation) {
      return;
    }

    this.seedColumns();
  }
}`,
      },
      {
        name: "BlockToolConstructorOptions.replaySource",
        returnType: "'history' | 'remote' | undefined",
        description:
          "Who rebuilt the block, set only when `origin` is `'replay'`.\n\n- `'history'`: this client's own undo or redo.\n- `'remote'`: a peer's change arrived over collaboration.\n\nEvery client rebuilds the block for a peer's change. So a side effect that only the acting client should run, such as a network fetch or a derived write, belongs to `'history'`. It is `undefined` for every other origin.",
        example: `class Bookmark {
  constructor({ data, origin, replaySource }) {
    // Only the client that redid the paste fetches the preview again.
    this.refetch = origin === 'replay' && replaySource !== 'remote' && data.title === undefined;
  }
}`,
      },
      {
        name: "BlockToolConstructable.keepsChildrenOnEnter",
        returnType: "boolean",
        description:
          "A static on your tool class that decides where Enter goes on the container's empty last child. By default Blok reads that empty trailing line as the author's way out.\n\n- With siblings present the line is outdented to the container's own parent.\n- When it is the sole child, Blok inserts a fresh block after the whole container.\n\nThat is Notion's callout behaviour. A layout container whose children are its content (a column, a card, a `steps` block) wants the opposite. Such a tool needs the declaration: without it, the escape strands the new line beside the container.\n\nSet it to `true` and the new line stays inside. That is the same rule the built-in `column`, `column_list` and `toggle` follow. It cannot be inferred from the DOM: a callout renders the very same `data-blok-nested-blocks` slot as a column and deliberately keeps the escape, so this is per-tool policy.\n\nCore reads it for the symmetric \"remove one indent level\" gesture too (Enter/Backspace on a block nested under a plain parent). A declaring tool is treated as a container there as well, and its children never stepwise-outdent out of it.\n\nOn the React/Vue/Svelte/Solid/Angular adapters, declare it in the block spec's `statics` bag like any other class static.",
        example: `class StepsTool {
  static keepsChildrenOnEnter = true;

  render() {
    this.slot = document.createElement('div');
    this.slot.setAttribute('data-blok-nested-blocks', '');

    return this.slot;
  }

  rendered() {
    mountChildBlocks(this.slot, this.api.blocks.getChildren(this.blockId));
  }
}

// Framework adapters forward it through \`statics\`:
export const StepsTool = createReactBlock({
  type: 'steps',
  statics: { ownsChildren: true, keepsChildrenOnEnter: true },
  component: StepsCard,
});`,
      },
      {
        name: "BlockToolConstructable.childTools",
        returnType: "{ allow?: string[]; deny?: string[] }",
        description:
          "A static on your tool class declaring which block tools may be direct children of its block, and core enforces it everywhere for you.\n\n- On INSERT a disallowed tool is demoted, never refused, because Enter must always produce a block.\n  - The target is the first entry of `allow`, so `allow: ['segment-item']` makes \"Enter at the end of a segment\" produce another segment instead of a stray paragraph.\n- On move a drag or keyboard reorder that would carry a disallowed block across the container boundary is refused.\n- In the toolbox the disallowed tools are hidden while the caret sits in a child.\n\n`deny` wins over `allow` for a tool named in both, and empty lists read as \"no restriction\".\n\nThis is the selective, insert-aware counterpart to `ownsChildren`, which is all-or-nothing and clamps moves only. It is also the generic form of the Table tool's `restrictedTools`, whose enforcement is hard-wired to table cells.\n\nWithout it a container tool has to defend itself downstream: filtering `child.name` in render, keeping its CSS working when a foreign child appears, and migrating strays out of stored documents. On the React/Vue/Svelte/Solid/Angular adapters, declare it in the block spec's `statics` bag like any other class static.",
        example: `class Segments {
  static get childTools() {
    return { allow: ['segment-item'] };
  }

  render() {
    this.slot = document.createElement('div');
    this.slot.setAttribute('data-blok-nested-blocks', '');

    return this.slot;
  }
}

// Only forbid a few tools, accept everything else
class Callout {
  static childTools = { deny: ['table', 'column_list'] };
}

// Framework adapters forward it through \`statics\`:
export const Segments = createReactBlock({
  type: 'segments',
  statics: { childTools: { allow: ['segment-item'] } },
  component: SegmentsCard,
});`,
      },
      {
        name: "BlockToolConstructable.prepareInsert",
        returnType: "Promise<BlockToolData>",
        description:
          "A static on your tool class that gives a block picked from the toolbox its starting data. Use it for data only the host can give, like a page id from your backend.\n\nThe toolbox waits for it and shows the item as busy, then inserts the block. If it rejects, nothing is inserted. `blocks.create` calls it too. Other inserts never do.\n\nIt gets the tool's config and the picked toolbox entry's `data`, or the data passed to `blocks.create`. So each of a tool's entries can prepare something different. The built-in Page tool makes a full-page database when `data.kind` is `'database'`.",
        example: `import { IconTable20 } from '@bloklabs/core/icons';

class Report {
  static get toolbox() {
    return [
      { title: 'Sales report', icon: IconTable20, data: { kind: 'sales' } },
      { title: 'Stock report', icon: IconTable20, data: { kind: 'stock' } },
    ];
  }

  // config is this tool's config, data is the picked entry's data.
  static async prepareInsert(config, data) {
    const report = await config.createReport(data?.kind);

    return { reportId: report.id, kind: data?.kind };
  }
}`,
      },
      {
        name: "BlockToolConstructable.filterToolbox",
        returnType: "ToolboxConfigEntry[]",
        description:
          "A static on your tool class that drops toolbox entries its config does not support. Use it for an entry that needs a host hook the host has not turned on.\n\nIt gets the entries after the user's `toolbox` override, and the tool's config. It returns the entries to show. The built-in Page tool uses it to hide \"Database - Full page\" unless `databasePages` is true.",
        example: `class Report {
  // Show "Stock report" only to hosts that turned it on.
  static filterToolbox(entries, config) {
    return config.stockReports === true
      ? entries
      : entries.filter((entry) => entry.data?.kind !== 'stock');
  }
}`,
      },
      {
        name: "setData(newData)",
        returnType: "boolean | void | Promise<boolean | void>",
        description:
          "An optional method on your tool that applies new data to the live instance. Declare it, and `blocks.update()`, undo/redo and remote collaborative edits all reuse the block you already rendered instead of recomposing it.\n\nThere is no new tool instance and no new holder, so ephemeral state survives: an open menu, a scroll position, a framework component's local state. The adopted child holders and the caret survive too.\n\nWithout it, core destroys the block and builds a replacement. That is why a host calling `blocks.update()` on every keystroke used to watch a component-backed block go blank.\n\n- Return `false` when you cannot apply the data in place, and core falls back to the full recompose.\n  - The list tool does that for a style change, which needs a different DOM shape.\n- Returning `true` or nothing means the data was applied.\n- Throwing has the same effect as `false`: it is logged, then the block is recomposed.\n\nThe React/Vue/Svelte/Solid/Angular block factories implement it for you, so adapter blocks take the in-place path automatically.",
        example: `class CalloutTool {
  setData(newData) {
    if (newData.variant !== this.data.variant) {
      // A different variant renders a different DOM shape — let core rebuild.
      return false;
    }

    this.data = newData;
    this.box.textContent = newData.text ?? '';

    return true;
  }
}`,
        params: [
          {
            name: "newData",
            type: "BlockToolData",
            required: true,
            description:
              "The block's full data after the update. That is the existing data merged with the caller's patch, not the patch alone.",
          },
        ],
      },
      {
        name: "pageHeaderActions()",
        returnType: "PageHeaderAction[]",
        description:
          "An optional method on your tool that puts buttons in the page header's row over the title, after Add icon and Add cover. Blok asks it only of the page's first block, and only with `pageTitle` on, each time the pointer or focus enters the header. Return `[]` for none.\n\nEach button is `{ name, label, icon?, onActivate }`. `icon` is SVG markup from your own code. The button carries `name` as `data-blok-page-header-action`. A full-page database uses it for Add description.",
        example: `class Report {
  pageHeaderActions() {
    return [{ name: 'report-summary', label: 'Add summary', onActivate: () => this.showSummary() }];
  }
}`,
      },
    ],
  },
  {
    id: "uploader-api",
    badge: "Uploader",
    title: "Uploader API",
    description:
      "Upload an asset through the pipeline that owns its kind, instead of whichever tool happens to be asking. Tools call this rather than reaching into their own `config.uploader`. That is why an audio block's cover art reaches your image pipeline, instead of the audio endpoint that would reject it.\n\nResolution order for a kind: first the tool whose static `assetKind` matches (for example `tools.image.config.uploader` for `'image'`), then the editor-level `uploader` config, then a local fallback. The fallback is a `blob:` URL for files, and the URL verbatim for links.\n\nThe fallback `blob:` URL gets a safe type. Any type outside a short safe list becomes `text/plain`, including HTML, XML, zip, Office files and untyped files. An SVG image becomes a `data:image/svg+xml` URL instead, up to 256 KB. A larger one becomes a `text/plain` blob and does not show. Read a file's real type from the block's `mimeType`.\n\nSee the storage presets page for ready-made `uploader` implementations: Supabase, S3-compatible storage, Cloudinary, and IndexedDB. None of them need a backend of your own.",
    methods: [
      {
        name: "uploader.uploadByFile(file, ctx)",
        returnType: "Promise<{ url: string; fileName?: string }>",
        description:
          "Store a file and return its URL. `ctx` is `{ kind, tool?, onProgress? }`, where `kind` is the asset kind, not the requesting tool. The two differ whenever a tool holds an asset outside its own media family.\n\nWith no uploader for the kind, it returns a `blob:` URL with a safe type. Any type outside a short safe list becomes `text/plain`, such as HTML, XML, zip or Office files.",
        example: `// Inside a custom block tool that holds a thumbnail
const { url } = await this.api.uploader.uploadByFile(file, {
  kind: 'image',
  tool: 'my-card',
  onProgress: (percent) => this.showProgress(percent),
});`,
      },
      {
        name: "uploader.uploadByUrl(url, ctx)",
        returnType: "Promise<{ url: string; fileName?: string }>",
        description:
          "Re-host an asset the user supplied by URL, and return the stored URL. Without an uploader for the kind, the URL is stored verbatim. You should configure one if a strict `img-src`/`media-src` policy or link rot would break third-party URLs.",
        example: `const { url } = await this.api.uploader.uploadByUrl(pastedUrl, {
  kind: 'image',
  tool: 'my-card',
});`,
      },
      {
        name: "uploader.shouldUploadUrl(url, ctx)",
        returnType: "Promise<boolean> | undefined",
        description:
          "Ask the host whether to upload a pasted URL (`true`) or keep it as it is (`false`). It returns `undefined` at once when the uploader that would upload the URL has no `shouldUploadUrl`. The promise rejects when the host throws or answers something other than a boolean. `ctx` is `{ kind, tool?, source, copiedFromBlok }`.",
        example: `const upload = this.api.uploader.shouldUploadUrl?.(pastedUrl, {
  kind: 'image',
  tool: 'my-card',
  source: 'html',
  copiedFromBlok: false,
});`,
      },
      {
        name: "uploader.isConfigured(kind, method?)",
        returnType: "boolean",
        description:
          "Whether a host uploader handles this kind. False means the caller would get the local fallback. That helps you decide whether an asset is worth uploading at all, for example inlining small extracted artwork as a `data:` URL instead.",
        example: `if (this.api.uploader.isConfigured('image', 'uploadByFile')) {
  const { url } = await this.api.uploader.uploadByFile(artwork, { kind: 'image' });
} else {
  // no image pipeline — keep it inline rather than minting a doomed blob: URL
}`,
      },
    ],
  },
  {
    id: "output-data",
    badge: "Data",
    title: "OutputData",
    description:
      "The data structure returned by the save() method. Input positions also accept the loose wire variants `LooseOutputData` / `LooseOutputBlockData`. Those positions are the `data` config option, `render()`, `blocks.render()`, and `blocks.insertMany()`.\n\nIn the loose variants a block's `data`, `id`, `parent`, `content`, and `time` may be `null`.\n\n- A `null` `data` becomes `{}`.\n- A `null` or empty `id` gets a generated one.\n- A `null` `parent` and a `null` or empty `content` are treated as absent, so the block is root-level and childless.\n\nSaved output is always the strict shape.\n\nWhen a document loads, Blok puts the `blocks` array in depth-first order: each block comes right before its whole subtree. That happens for the `data` config option, `render()` and `blocks.render()`. `blocks.insertMany()` keeps the order it is given.\n\n- Root blocks keep their input order. A block whose `parent` is not in the document counts as a root block.\n- A parent's children follow it in the order its `content` lists.\n- Children that `content` does not list come after those, in input order. They are also added to the end of `content`, except in a table or a database.\n\nSo if stored data is not in that order, `save()` returns the blocks in a different order than they came in. A document with duplicate ids is loaded as it is.",
    example: `// Save editor content
const data = await editor.save();

// Result structure:
interface OutputData {
  id?: string;         // Document id, used by tab sync
  version?: string;    // Editor version
  time?: number;       // Save timestamp
  title?: string;      // Page title, absent when empty
  icon?: PageIcon;     // Page icon, absent when none
  blocks: OutputBlockData[]; // Array of block data
}

// Example output:
{
  "version": "${BLOK_VERSION}",
  "time": 1704067200000,
  "blocks": [
    {
      "id": "p6QK0Xz1Ab",
      "type": "paragraph",
      "data": { "text": [{ "text": "Hello, world!" }] }
    },
    {
      "id": "hM3lTn9RdC",
      "type": "header",
      "data": { "text": [{ "text": "Title" }], "level": 2 }
    }
  ]
}`,
    table: [
      {
        option: "id",
        type: "string (optional)",
        default: "—",
        description:
          "The document's id. Blok writes one on the first save when the loaded document has none, and keeps it. Tab sync uses it to find other tabs showing this document. `equalsOutputData` ignores it.",
      },
      {
        option: "version",
        type: "string (optional)",
        default: "—",
        description: "Editor version",
      },
      {
        option: "time",
        type: "number (optional)",
        default: "—",
        description: "Timestamp of save",
      },
      {
        option: "title",
        type: "string (optional)",
        default: "—",
        description:
          "The page title, as plain text. It is absent when the title is empty.\n\nBlok saves it even when the `pageTitle` option is off. In the loose input shape, `null` and `''` mean no title. A Blok version older than the page title drops `title` and `icon` when it saves.",
      },
      {
        option: "icon",
        type: "PageIcon (optional)",
        default: "—",
        description:
          "The page icon: `{ type: 'emoji', value }` or `{ type: 'image', url }`. It is absent when there is none. In the loose input shape, `null` means no icon.",
      },
      {
        option: "cover",
        type: "PageCover (optional)",
        default: "—",
        description:
          "The page cover: `{ type: 'image', url, position? }` or `{ type: 'gallery', id, position? }`. It is absent when there is none.\n\nBlok saves it even when `pageTitle.cover` is off. In the loose input shape, `null` means no cover. A Blok version older than the cover drops it when it saves.",
      },
      {
        option: "blocks",
        type: "OutputBlockData[]",
        default: "—",
        description: "Array of block data",
      },
    ],
    methods: [
      {
        name: "equalsOutputData(a, b, options?)",
        returnType: "boolean",
        description:
          "Structural equality for saved documents, exported from the main entry. It compares the page `title`, `icon` and `cover` and the `blocks` arrays deeply. An absent, `null` or `''` title counts as no title, and an absent or `null` icon or cover as none.\n\n- The volatile `time` and `version` envelope fields are ignored, so a document round-tripped through save() compares equal to its echo.\n- Block ids count only when both sides carry one.\n  - The editor mints fresh ids for id-less content, so a legacy document (or a backend that strips ids) still compares equal to its saved echo. You need no id-stripping wrapper on the consumer side.\n- Edit metadata (`lastEditedAt` / `lastEditedBy` / `lastEditedWith` / `createdAt` / `createdBy` / `createdWith`) never counts either.\n  - It records who touched a block and when, not what it says, so a document whose only delta is a stamp counts as unchanged.\n- Nullish documents and loose wire shapes are accepted: `null`/`undefined` compares equal to `{ blocks: [] }`, and a DTO's `parent: null` / `content: null` equals the saved shape that omits them.\n\nThe third argument is `EqualsOutputDataOptions`, also exported from the main entry. Its `ignoreEmptyDefaultBlocks` option (default `false`) drops empty blocks of the default block tool from both sides before comparing.\n\nA pristine editor holding one empty paragraph then equals a saved-empty baseline, which is the flag to use for dirty-vs-baseline checks. Empty non-default blocks (a content-less divider, an empty image) are kept.",
        example: `import { equalsOutputData } from '@bloklabs/core';

const saved = await editor.save();
if (!equalsOutputData(saved, previousData)) {
  await persist(saved); // only hit the backend on real changes
}`,
      },
      {
        name: "isEmptyOutputData(data)",
        returnType: "boolean",
        description:
          "True when the document carries no user content. Exported from the main entry.\n\nThat means the document is nullish, has no blocks, or every block's data holds only empty values: blank or whitespace-only strings, empty arrays and objects. Numbers and booleans (`level`, `checked`, styles) are presentation metadata. On their own they never count as content.\n\nThe page `title` and `icon` are not counted. A document that holds only a title is empty.",
        example: `import { isEmptyOutputData } from '@bloklabs/core';

const data = await editor.save();
submitButton.disabled = isEmptyOutputData(data);
// → true for a fresh editor holding one blank paragraph`,
      },
      {
        name: "normalizeOutputData(data)",
        returnType: "OutputData",
        description:
          "Normalizes a whole loose backend DTO into the strict saved OutputData shape, exported from the main entry.\n\n- A nullish document becomes `{ blocks: [] }`.\n- `null` envelope fields (`time`/`version`/`title`/`icon`/`cover`) are dropped.\n- Each block is normalized too.\n  - A `null` or missing `data` becomes `{}`.\n  - A `null` or empty id is dropped, so a new one is generated.\n  - Nullish or empty hierarchy references (`parent: null`, `content: null`, `content: []`) are dropped as absent.\n\nUnlike a hand-written `blocks.map(...)` mapper, it keeps every passthrough field: `tunes`, real `parent`/`content` references, `indent`, and edit metadata. So hierarchy and tunes are never silently lost. It is idempotent: a strict document passes through unchanged.",
        example: `import { normalizeOutputData } from '@bloklabs/core';

// A loose Editor.js-era DTO (data: null, id: null) from your backend
const strict = normalizeOutputData(dtoFromApi);
// → strict OutputData, safe to persist or diff — no blind \`as OutputData\` cast`,
      },
      {
        name: "normalizeOutputBlocks(blocks)",
        returnType: "OutputBlockData[]",
        description:
          "Block-level counterpart of normalizeOutputData, exported from the main entry. It normalizes an array of loose wire blocks into the strict saved shape.\n\nA `null` or missing `data` becomes `{}`, a `null` or empty `id` is dropped so a new one is generated, and nullish or empty `parent`/`content` is dropped as absent. Every other field passes through untouched.\n\nUse normalizeOutputData when you hold the whole document envelope.",
        example: `import { normalizeOutputBlocks } from '@bloklabs/core';

const blocks = normalizeOutputBlocks(looseBlocksFromApi);
// → OutputBlockData[] with tunes/parent/content/indent intact`,
      },
      {
        name: "BlokData<T>",
        returnType: "{ [K in keyof T]: T[K] }",
        description:
          "A type helper, exported from the main entry. It lets a block-data shape declared with an `interface` fit the `data` slot.\n\nA TS `interface` has no implicit index signature, so it is not assignable to `Record<string, unknown>`. That is why `OutputBlockData<'task', TaskData>` fails to compile when `TaskData` is an interface.\n\n`BlokData<T>` re-projects `T` through a homomorphic mapped type. The compiler does treat that as having an implicit index signature, and every declared key keeps its precise type. You need no rewrite: an existing interface value is assignable to `BlokData<T>`, and a `type` alias already satisfies the slot on its own.",
        example: `import type { BlokData, OutputBlockData } from '@bloklabs/core';

interface TaskData { title: string; done: boolean }

const block: OutputBlockData<'task', BlokData<TaskData>> = {
  type: 'task',
  data: { title: 'Ship it', done: false },
};`,
      },
      {
        name: "flattenTree(spec, options?)",
        returnType: "Array<OutputBlockData & { id: string }>",
        description:
          "Turns an ergonomic nested spec into the flat DFS pre-order `OutputBlockData[]` that Blok stores. It wires every `parent`/`content` link for you.\n\nExported from the main entry, along with its `BlockTreeSpec`, `BlockRunSpec`, `BlockTreeNode` and `FlattenTreeOptions` types. A spec node is `{ type?, data?, tunes?, id?, children? }`.\n\nIt is the pure counterpart of the live `blocks.insertTree()` mutation: the same DFS without an editor. So you can seed nested content (columns, tables, a whole document) without hand-authoring `parent`/`content` id arrays.\n\nEvery returned block has a resolved `id`, generated when the spec omitted one, so the array is safe to reference by id. Leaves omit the empty `content` array.\n\nContent that is already flat goes in as a run node, `{ blocks: [...] }`, at the root or as a child. A stored Blok document that a migration is splicing into a page is the usual case.\n\n- The run is spliced verbatim: ids, `data`, `tunes` and existing `parent`/`content` links are kept.\n- Only the blocks it left un-parented are re-parented onto the enclosing node.\n\nThat is the same rule `blocks.insertMarkdown()` applies to a converted run. Because nothing is re-derived, ids stay stable, so a migration can run in batches without duplicating blocks it already wrote.\n\n`options` takes `parentId`, the `parent` assigned to the root node or nodes, and `generateId`, the id generator for nodes without an explicit `id`. Pass a deterministic generator for reproducible output.\n\nReusing an explicit `id` within the spec throws, and so does passing a pre-flat block as a tree node, because its `parent`/`content` links would be dropped silently.",
        example: `import { flattenTree } from '@bloklabs/core';

// A two-column layout, written as a tree instead of parent/content id arrays
const blocks = flattenTree([
  {
    type: 'column_list',
    children: [
      { type: 'column', children: [{ type: 'paragraph', data: { text: 'Left' } }] },
      { type: 'column', children: [{ type: 'paragraph', data: { text: 'Right' } }] },
    ],
  },
]);

// Ready to hand to the \`data\` config option, render() or blocks.insertMany()
console.log(blocks); // flat, DFS pre-order, every parent/content link wired

// An already-flat saved document goes in as a run node — spliced verbatim,
// ids kept, only its top-level blocks re-parented under the column
const migrated = flattenTree({
  type: 'column',
  children: [{ blocks: legacyPage.blocks }],
});`,
      },
      {
        name: "isBlockType(block, type)",
        returnType: "block is OutputBlockData<K, BlokBlockDataMap[K]>",
        description:
          "A type guard exported from `@bloklabs/core/tools`. It narrows a saved block to a known block type, so its `data` is typed through the `BlokBlockDataMap` registry instead of `Record<string, unknown>`. It replaces the `block.type === 'header'` check plus the `data as HeaderData` cast.\n\n`BlokBlockDataMap` maps each built-in block type to its data shape and is exported from the same subpath. It is augmentable, so a custom tool registers its own shape by declaration merging and gets narrowed the same way.\n\nThe types describe documents saved by this version, or converted with `migrateToRichText`. A document stored earlier can still hold HTML strings in rich text fields. Convert it before a typed read.",
        example: `import { isBlockType } from '@bloklabs/core/tools';
import type { OutputData } from '@bloklabs/core';

function logHeadings(saved: OutputData) {
  for (const block of saved.blocks) {
    if (isBlockType(block, 'header')) {
      console.log(block.data.level); // number — no cast
    }
  }
}

// A custom tool joins the registry by declaration merging
declare module '@bloklabs/core/tools' {
  interface BlokBlockDataMap {
    'my-widget': { widgetId: string };
  }
}`,
      },
      {
        name: "blocksOfType(data, type)",
        returnType: "Array<OutputBlockData<K, BlokBlockDataMap[K]>>",
        description:
          "The collection counterpart of `isBlockType`, also exported from `@bloklabs/core/tools`. It collects every saved block of a given type from a document, and each result's `data` is typed through `BlokBlockDataMap`.\n\nIt tolerates null: a `null` or `undefined` document is accepted, and so is the loose `LooseOutputData` wire shape. So it replaces the `(data?.blocks ?? []).filter(...)` plus cast that every feature re-writes.\n\nThe types describe documents saved by this version, or converted with `migrateToRichText`. A document stored earlier can still hold HTML strings in rich text fields. Convert it before a typed read.",
        example: `import { blocksOfType } from '@bloklabs/core/tools';
import { migrateToRichText, richTextToPlainText } from '@bloklabs/core/migrate';
import type { OutputData } from '@bloklabs/core';

// \`stored\` may be null — blocksOfType tolerates it and returns []
function buildToc(stored: OutputData | null) {
  // A document saved by an older version can still hold HTML strings
  const saved = stored === null ? null : migrateToRichText(stored);

  return blocksOfType(saved, 'header')
    // data.text is RichText, data.level is number — no cast
    .map((block) => ({ text: richTextToPlainText(block.data.text), level: block.data.level }));
}`,
      },
      {
        name: "EMPTY_OUTPUT_DATA",
        returnType: "OutputData",
        description:
          "A shared, deeply frozen empty document (`{ blocks: [] }`), exported from the main entry. Use it in place of a hand-written `{ blocks: [] }` literal for cleared or pristine baselines. It is frozen, blocks array included, so a shared reference can never be mutated into a stale non-empty baseline.",
        example: `import { EMPTY_OUTPUT_DATA, equalsOutputData } from '@bloklabs/core';

const saved = await editor.save();
const isPristine = equalsOutputData(saved, EMPTY_OUTPUT_DATA, {
  ignoreEmptyDefaultBlocks: true,
});`,
      },
      {
        name: "toRenderableData(data)",
        returnType: "OutputData | LooseOutputData",
        description:
          "Maps a controlled `data` value to something render()/blocks.render() accepts, exported from the main entry. A whole-document `null`, which is a controlled \"clear to empty\", becomes `{ blocks: [] }`. Any real document passes through untouched.\n\nThe strict guard in render() reads `data.blocks` and would throw on `null`, so route a nullable controlled value through this first.",
        example: `import { toRenderableData } from '@bloklabs/core';

// \`draft\` may be null when the host clears the document
await editor.blocks.render(toRenderableData(draft));`,
      },
      {
        name: "createEmittedEchoWindow(capacity?)",
        returnType: "{ record; matches; clear }",
        description:
          "Creates a bounded window of recently emitted onSave payloads, so you can recognize controlled-`data` echoes. Exported from the main entry.\n\nDeduping against only the last emitted payload is not enough. A host that persists on save and refetches can hand back a stale echo, an earlier save arriving after a newer one already replaced the baseline. Re-rendering that echo would clobber the caret and any content typed since.\n\nMatching is structural (equalsOutputData), so envelopes reshaped in transit (fresh `time`, stripped ids) still count as echoes.",
        example: `import { createEmittedEchoWindow } from '@bloklabs/core';

const echoes = createEmittedEchoWindow();
// in onSave: echoes.record(data)
// before re-rendering incoming props: if (echoes.matches(next)) return;`,
      },
      {
        name: "migrateLegacyBlocks(blocks, options?)",
        returnType: "OutputBlockData[]",
        description:
          "Migrate legacy or Editor.js-style blocks into Blok's hierarchical flat-with-references format, exported from the `@bloklabs/core/migrate` subpath. It is the same transform the renderer runs automatically at load.\n\nLegacy nested shapes (list items, toggle and callout children) explode into separate blocks linked by `parent`/`content`. `parent` is the saved-document field; `parentId` is the useBlocks BlockNode snapshot field.\n\nBlocks with no id are stamped with one. Already-hierarchical blocks pass through unchanged, so it is safe to run on current data and idempotent across repeated runs.\n\n`options` exposes the migration context.\n\n- `generateId` makes the pass pure: migrate the same document twice and the outputs are equal.\n  - You need that to compare a stored doc against its migration, or to re-run migration per render without minting fresh ids.\n- `onLossyField` delivers every dropped field instead of dumping it to `console.warn`.\n- `rules` adds your own grammar entries.\n\n`migrateLegacyOutputData(data, options?)` is the envelope-preserving variant. `needsLegacyMigration(blocks, options?)` reports whether a migration would change anything. `matchLegacyRule(block, options?)` is the per-block primitive: it returns the entry claiming a single block (or `null`) without re-scanning the table for every block.\n\nEvery rules-taking entry point accepts either the options object or a bare `rules` array, so passing the array directly can't silently read as \"no rules\".",
        example: `import {
  migrateLegacyBlocks,
  migrateLegacyOutputData,
  needsLegacyMigration,
  matchLegacyRule,
} from '@bloklabs/core/migrate';

// Batch-upgrade persisted Editor.js documents
const upgraded = migrateLegacyOutputData(storedDocument);

// Or migrate just the blocks, skipping the pass when already current
const blocks = needsLegacyMigration(stored.blocks)
  ? migrateLegacyBlocks(stored.blocks)
  : stored.blocks;

// Deterministic migration: same input → equal output, every time
let n = 0;
const pure = migrateLegacyBlocks(stored.blocks, {
  generateId: () => \`blk-\${n++}\`,
  onLossyField: ({ blockType, field }) => report(blockType, field),
});

// Dispatch per block without allocating a throwaway array
const entry = matchLegacyRule(stored.blocks[0]); // → { legacyType, targetType, … } | null`,
        note:
          "Some data shapes only a specific tool understands (a columns layout, a custom media envelope), and core's built-in migration can't read them. Give that tool a static `upgradeData(data)`, a pure function that returns the tool's current data shape.\n\nBlok runs it at load, while composing each stored block, before the tool is constructed. A hook that throws is caught, and the block loads with its stored data.",
      },
      {
        name: "migrations (config) & migrateOutputData(data, migrations)",
        returnType: "OutputData",
        description:
          "Declare per-type \"old data shape → new data shape\" rules from outside the tool class. `upgradeData` must live inside a tool you own. `migrations` is a map keyed by block type that you pass in editor config. So you can migrate a third-party tool you don't control, or your own tool without editing (and re-shipping) its class.\n\nEach rule is a pure `(data) => data` transform. Return the input unchanged, or `undefined`, when the data is already current.\n\nBlok applies the rule at load, after the tool's own `upgradeData` and before format analysis. That way `dataModel: 'auto'` sees the post-migration shape, and an 'auto' round-trip can't quietly undo the migration by saving the old shape back. A rule that throws falls back to the stored data, never a blank editor.\n\nThe same map works offline: pass it to `migrateOutputData(data, migrations)` (or `migrateBlocks(blocks, migrations)`) from `@bloklabs/core/migrate` to batch-upgrade persisted records without opening an editor. Every framework adapter takes it as the `migrations` prop or input.",
        example: `// 1. At load, via editor config
new Blok({
  tools: { myCard: MyCard },
  migrations: {
    // key = block type; old shape → new shape
    myCard: (data) => ('name' in data ? { ...data, title: data.name } : data),
    // \`data\` is BlockToolData (Record<string, unknown>), so narrow before reading
    image: (data) => {
      const file = data.file as { url?: string } | undefined;

      return file?.url ? { ...data, url: file.url } : data;
    },
  },
});

// 2. Offline / batch — same rules, no editor
import { migrateOutputData } from '@bloklabs/core/migrate';

const upgraded = migrateOutputData(storedDocument, {
  myCard: (data) => ({ ...data, title: data.name }),
});`,
        note:
          "Rules must be pure and idempotent. They run on every load, including on already-current data.\n\n- Prefer `migrations` (config) for shapes a host decides from the outside.\n- Prefer a tool's own `upgradeData` for shapes only that tool understands.\n\nThey compose: `upgradeData` runs first, then the config `migrations` rule for that type.",
      },
      {
        name: "migrate(data, { migrations, rules, generateId, onLossyField })",
        returnType: "{ data: OutputData; report: MigrationReport }",
        description:
          "The composed entry point. It runs both migration passes in the one correct order and reports what the migration cost.\n\n- Data rules (`migrations`) run first.\n- Then grammar rules (`rules`) restructure the tree.\n\nThat order is load-bearing. Data rules are keyed by block type, and the grammar rewrites types (`linkTool` → `bookmark`) and explodes containers into many blocks. So a rule run after the grammar never fires, and the block stays silently unmigrated.\n\nData rules shape the grammar's input. The grammar owns the output shape for the types it rewrites.\n\nThe `report` names every field the mapping could not carry over (`lossyFields`) and every data rule that threw (`errors`). So a batch upgrade of persisted records is no longer silent about its own data loss.",
        example: `import { migrate } from '@bloklabs/core/migrate';

let n = 0;
const { data, report } = migrate(storedDocument, {
  // 1. data rules — old data shape → new data shape, by block type
  migrations: {
    myCard: (d) => ('name' in d ? { ...d, title: d.name } : d),
  },
  // 2. grammar rules — structural: type changes, 1:N splits, sibling absorption
  rules: [alertRule],
  generateId: () => \`blk-\${n++}\`,
});

report.lossyFields; // [{ blockType: 'linkTool', field: 'meta.site_name', verb: 'dropped' }]
report.errors;      // [{ type: 'myCard', error }] — that block kept its stored data`,
        note:
          "`report.lossyFields` is what `console.warn` used to say and nothing could read. Log it next to a batch upgrade and you get an auditable record of exactly what the upgrade dropped, per block type.",
      },
      {
        name: "rules (custom legacy grammar entries)",
        returnType: "LegacyGrammarEntry[]",
        description:
          "Teach the migration machinery a legacy shape Blok doesn't know. A grammar entry is `{ legacyType, detect, expand, targetType, cardinality, contributesNesting, lossyFields, docNote }`.\n\nPassing entries via `rules` reuses the whole interpreter: recursion into container bodies, the orphan re-parenting invariant, 1:N splits, and id minting. You do not re-implement the dispatch loop around a data-only rule.\n\nHost entries are matched before the built-in table, so they can also override a built-in mapping. Unlike a `migrations` rule, an entry may change a block's `type` and emit several blocks.\n\n`expand(block, ctx, { siblings, index })` may also return `{ blocks, consumed }` to absorb the following `consumed` siblings. That is the shape flat-with-count legacy formats need, where a container stores its body as \"the next N blocks\". `consumed` is clamped to what remains, so a truncated document can't over-consume.\n\nRead `LEGACY_GRAMMAR` to introspect the built-in coverage.",
        example: `import { migrate, LEGACY_GRAMMAR, type LegacyGrammarEntry } from '@bloklabs/core/migrate';

// A legacy \`alert\` → callout + child paragraph (type change and a 1:N split).
// The annotation is load-bearing: without it \`cardinality\` widens to \`string\`
// and \`detect\`/\`expand\` lose their contextual parameter types.
const alertRule: LegacyGrammarEntry = {
  legacyType: 'alert',
  targetType: 'callout',
  cardinality: '1:N',
  contributesNesting: true,
  lossyFields: [],
  docNote: '\`alert\` → \`callout\` + message paragraph.',
  detect: (block) => block.type === 'alert',
  expand: (block, ctx) => {
    const calloutId = block.id ?? ctx.generateId();
    const childId = ctx.generateId();

    return [
      { id: calloutId, type: 'callout', data: { emoji: '🚨' }, content: [childId] },
      { id: childId, type: 'paragraph', data: { text: block.data.message }, parent: calloutId },
    ];
  },
};

const { data } = migrate(storedDocument, { rules: [alertRule] });

// What does Blok migrate out of the box?
LEGACY_GRAMMAR.map((entry) => [entry.legacyType, entry.targetType, entry.lossyFields]);`,
        note:
          "A container rule whose body is stored as a count of following siblings returns `{ blocks, consumed }`. The interpreter skips exactly that many siblings, so the children are re-parented once and never emitted twice.",
      },
      {
        name: "migrateToRichText(data, options?)",
        returnType: "OutputData",
        description:
          "Converts the HTML rich text fields of a stored document to segments, the shape `save()` returns. It is exported from `@bloklabs/core/migrate` and runs in Node without a DOM.\n\nThe editor converts an old document on its next save. Until then a database can hold both shapes. Run this to convert stored documents in bulk, and run it before typed reads such as `blocksOfType`.\n\nOnly built-in block types are converted. A custom tool's fields are left as they are. Legacy Editor.js shapes are converted too, so `migrate()` can run before or after it. Fields that already hold segments pass through, so running it twice is safe.\n\n`onLossy` hears about markup that has no plain mark.\n\n- `html-embed`: markup kept verbatim as an `{ embed: { html } }` segment.\n- `custom-mark`: an unknown tag kept as a `tag:<name>` mark.\n\n`richTextToHtml(rich)` turns segments back into canonical HTML. The editor can save a different string for the same segments. On render it maps a raw colour to the nearest preset and can add `target` and `rel` to a link.\n\n`richTextToHtml` does not sanitize. Segments can come from collaborators, the server or a host. To display them, use `blocksToHtml` from `@bloklabs/core/view`, which sanitizes.\n\n`richTextToPlainText(rich)` returns the plain text.",
        example: `import { migrateToRichText, richTextToHtml, richTextToPlainText } from '@bloklabs/core/migrate';

const converted = migrateToRichText(storedDocument, {
  onLossy: ({ blockType, field, reason }) => report(blockType, field, reason),
});

richTextToHtml([{ text: 'Hi ' }, { text: 'there', marks: { bold: true } }]); // 'Hi <strong>there</strong>'
richTextToPlainText([{ text: 'Hi ' }, { text: 'there', marks: { bold: true } }]); // 'Hi there'`,
      },
    ],
  },
  {
    id: "block-data",
    badge: "Data",
    title: "OutputBlockData",
    description: "The structure of each block in the blocks array.",
    example: `// Individual block structure
interface OutputBlockData {
  id?: string;        // Unique identifier (auto-generated)
  type: string;       // Tool name (e.g., "paragraph", "header")
  data: object;       // Tool-specific data
  tunes?: { [name: string]: BlockTuneData }; // Optional block tunes/metadata
  parent?: string;    // Id of the parent block (flat-with-references nesting)
  content?: string[]; // Ids of child blocks (flat-with-references nesting)
  indent?: number;    // Nesting/indent level
  lastEditedAt?: number; // Timestamp (ms since epoch) of the last edit — omitted until the block is actually edited
  lastEditedBy?: string; // Id of the user (from user.id config) who last edited this block, or of the agent when no person is known
  lastEditedWith?: string; // Id of the agent that made the last edit together with lastEditedBy
  createdAt?: number; // Timestamp (ms since epoch) the block was created, stamped once
  createdBy?: string; // Id of the user (from user.id config) who created this block, or of the agent when no person is known
  createdWith?: string; // Id of the agent that created this block together with createdBy
}

// Example blocks:
const paragraphBlock: OutputBlockData = {
  id: "p6QK0Xz1Ab",
  type: "paragraph",
  data: { "text": [{ "text": "Hello, world!" }] }
};

const headerBlock: OutputBlockData = {
  id: "hM3lTn9RdC",
  type: "header",
  data: { "text": [{ "text": "Chapter 1" }], "level": 1 }
};

// Each list item is its own block — the list tool saves a single item,
// not an items[] array
const listItemBlock: OutputBlockData = {
  id: "wY7bV2sQ8e",
  type: "list",
  data: {
    "text": [{ "text": "Item 1" }],
    "style": "unordered"
  }
};`,
    table: [
      {
        option: "id",
        type: "string (optional)",
        default: "—",
        description: "Unique block identifier",
      },
      {
        option: "type",
        type: "string",
        default: "—",
        description: "Block type name",
      },
      {
        option: "data",
        type: "object",
        default: "—",
        description: "Block-specific data",
      },
      {
        option: "tunes",
        type: "{ [name: string]: BlockTuneData }",
        default: "—",
        description: "Block tunes/meta data",
      },
      {
        option: "parent",
        type: "string (optional)",
        default: "—",
        description:
          "Id of the parent block (flat-with-references nesting). On input the loose wire shape also accepts `null`. That value is treated as absent, so the block sits at root level.",
      },
      {
        option: "content",
        type: "string[] (optional)",
        default: "—",
        description:
          "Ids of child blocks (flat-with-references nesting). On input the loose wire shape also accepts `null` or `[]`. Both are treated as absent, so the block has no children.",
      },
      {
        option: "indent",
        type: "number (optional)",
        default: "—",
        description: "Nesting/indent level",
      },
      {
        option: "lastEditedAt",
        type: "number (optional)",
        default: "—",
        description:
          "Timestamp (ms since epoch) of the last edit to this block. It appears only once the block's content actually changes. Loading a document is not an edit, so a merely-rendered document saves back exactly what it loaded. equalsOutputData ignores this field.",
      },
      {
        option: "lastEditedBy",
        type: "string (optional)",
        default: "—",
        description: "Id of the user who last edited this block (from the user.id config). For an agent's edit it is the person the agent acts for. It is the agent's id only when no person is known.",
      },
      {
        option: "lastEditedWith",
        type: "string (optional)",
        default: "—",
        description: "Id of the agent that made the last edit together with lastEditedBy. It is set only when an agent edits for a known person. A later edit without an agent removes it. equalsOutputData ignores this field.",
      },
      {
        option: "createdAt",
        type: "number (optional)",
        default: "—",
        description:
          "Timestamp (ms since epoch) of when this block was created. The editor that creates the block stamps it once, and later edits never change it. Blocks created before this field existed have none, and loading a document never invents one. equalsOutputData ignores this field.",
      },
      {
        option: "createdBy",
        type: "string (optional)",
        default: "—",
        description: "Id of the user who created this block (from the user.id config). For a block an agent added it is the person the agent acts for. It is the agent's id only when no person is known.",
      },
      {
        option: "createdWith",
        type: "string (optional)",
        default: "—",
        description: "Id of the agent that created this block together with createdBy. It is set only when an agent adds a block for a known person, and later edits never change it. equalsOutputData ignores this field.",
      },
    ],
  },
  {
    id: "blok-editor",
    badge: "Adapters",
    title: "BlokEditor component",
    description:
      "The all-in-one editor component shipped by the framework adapters. It is <BlokEditor> in @bloklabs/react, @bloklabs/vue, @bloklabs/svelte and @bloklabs/solid, and <blok-editor> (BlokEditorComponent) in @bloklabs/angular.\n\n@bloklabs/solid is for Solid 2. For Solid 1.9, also with SolidStart, import the same names from @bloklabs/solid/solid1.\n\nReact, Vue, Svelte and Solid accept every editor config option as a prop. They forward unknown props and attributes to the container div.\n\nIn Angular every config option has an input or an output. The style tokens are `[styleTokens]`, and the other `style` keys go through `[config]`.\n\nAngular's `[config]` takes a whole config object, for a config you build in code. An input wins over it. A new `[config]` object updates the open editor where core can change the option in place. Its `data` is read once. Angular does not forward host attributes onto the container div.\n\nYou read the live Blok instance in each adapter.\n\n- In React use ref/onReady.\n- In Vue use the `instance` on a template ref or the `@ready` emit.\n- In Svelte use `bind:this` with `instance()`, or the `onReady` prop.\n- In Solid use `ref` with `instance()`, or the `onReady` prop.\n- In Angular use the `instance` signal or the `(ready)` output.\n\nThe props below cover the adapter-specific surface. Everything else matches the Configuration options.",
    example: `import { useState } from 'react';
import { BlokEditor } from '@bloklabs/react';
import { Header, Paragraph, List } from '@bloklabs/core/tools';
import type { OutputData } from '@bloklabs/core';

export function Editor() {
  const [data, setData] = useState<OutputData>();

  // data + onSave form a controlled component: onSave fires (debounced)
  // with the serialized document; echoing it back is deduped and
  // caret-stable, while genuine external data changes re-render in place.
  return (
    <BlokEditor
      tools={{ paragraph: Paragraph, header: Header, list: List }}
      data={data}
      onSave={setData}
      theme="auto"
      className="my-editor"
    />
  );
}`,
    methods: [
      {
        name: "useBlok(config, deps?)",
        returnType: "Blok | null (React) | Ref<Blok | null> (Vue) | UseBlokResult (Svelte) | Accessor<Blok | null> (Solid, as createBlok)",
        description:
          "The split mount path behind `<BlokEditor>`: you create the instance yourself and hand it a mount point. `useBlok` takes the same options as the component. Its config type is `UseBlokConfig`, which is `BlokConfig` minus `holder` (the adapter owns the mount element) plus an adapter-level `width`.\n\n`UseBlokConfig` itself documents the subset that stays reactive after mount: `readOnly`, `hideToolbar`, `toolbarPosition`, `inlineToolbar`, `autofocus`, `theme`, `width`, `placeholder`, `style.tokens`, `i18n` and `data` sync in place on the same instance. Every other option is read once at editor creation.\n\nIt returns null until the editor exists (SSR, first render).\n\n- React takes a `deps` dependency list as the second argument.\n- Vue takes a reactive config source (ref or getter) and a single `recreateKey` as the second argument.\n- Svelte takes both as functions: `useBlok(() => config, () => recreateKey)`.\n  - It returns an object, and the editor is in `current`.\n  - Show it with `<BlokContent editor={blok.current} />`, or put it in an element of your own with `{@attach blok.attach}`.\n- Solid names it `createBlok` and also takes functions: `createBlok(() => config, () => recreateKey)`.\n  - It returns an accessor. Show it with `<BlokContent editor={editor()} />`.\n  - Its config type is `CreateBlokConfig`.\n- The Angular equivalent is the `[blokContent]` directive (`BlokContentDirective`).\n  - It builds the instance into its own host element and exposes it as the `instance` signal / `(ready)` output.",
        example: `import { useBlok, BlokContent } from '@bloklabs/react';
import { Header, Paragraph } from '@bloklabs/core/tools';

export function Editor() {
  const editor = useBlok({
    tools: { paragraph: Paragraph, header: Header },
    readOnly: false,
  });

  return <BlokContent editor={editor} className="my-editor" />;
}`,
      },
      {
        name: "BlokContent",
        returnType: "React/Vue/Svelte/Solid component",
        description:
          "The mount point for an instance created by `useBlok`. It renders a `<div>` and adopts the editor's detached holder into it.\n\nIts only own prop is `editor: Blok | null` (`BlokContentProps`). Pass null before the instance exists and it renders the empty container.\n\nIn React it also extends `React.HTMLAttributes<HTMLDivElement>`, so `className`, `id` and the rest are forwarded to that div, and it forwards a ref to it. In Svelte and Solid other attributes go to that div too, `class` included. The Angular counterpart is the `[blokContent]` directive, which creates the instance itself instead of receiving one.",
        example: `import { useBlok, BlokContent } from '@bloklabs/react';

const editor = useBlok({ tools });

// \`editor\` is null until the instance exists — BlokContent handles that
<BlokContent editor={editor} className="prose" />`,
      },
      {
        name: "BlokTitle",
        returnType: "React/Vue/Svelte/Solid component",
        description:
          "Places the page title in an element of your own. It renders an empty `<div>` and calls `editor.title.mount()` on it once the editor is ready.\n\nIts only own prop is `editor: Blok | null` (`BlokTitleProps`). Pass null before the instance exists. Other attributes such as `className` and `id` go to the div. It renders no children, because the div belongs to Blok.\n\nIt does not switch the title on. Set `pageTitle` on the editor, or the div stays empty.\n\nOn unmount it calls `editor.title.mount(null)`, so the title goes back above the first block.\n\nEach adapter hands you the instance for `editor` in its own way.\n\n- React: pass a state setter as the `<BlokEditor>` ref, `ref={setEditor}`.\n- Vue: read `instance` from a template ref on `<BlokEditor>`.\n- Svelte: declare `let ed = $state()`, put `bind:this={ed}` on `<BlokEditor>`, and pass `ed?.instance() ?? null`.\n- Solid: keep the handle in a signal with `ref={setEd}` on `<BlokEditor>`, and pass `ed()?.instance() ?? null`.\n- Angular: write `<blok-title [editor]=\"ed.instance()\">` with `#ed=\"blok\"` on `<blok-editor>`.",
        example: `import { useState } from 'react';
import { BlokEditor, BlokTitle } from '@bloklabs/react';
import type { Blok } from '@bloklabs/core';

export function Page() {
  const [editor, setEditor] = useState<Blok | null>(null);

  return (
    <>
      <BlokTitle editor={editor} className="page-title" />
      <PageMetadata />
      <BlokEditor ref={setEditor} pageTitle />
    </>
  );
}`,
      },
      {
        name: "provideBlok(defaults)",
        returnType: "void | EnvironmentProviders",
        description:
          "Registers app-wide Blok defaults. Every editor beneath it then inherits a shared tools registry, theme or i18n config instead of repeating them per instance.\n\n- React spells it as `<BlokProvider defaults={…}>`, with `useBlokDefaults()` to read them back.\n- Vue spells it as `provideBlok(defaults)` called in a parent's `setup`, backed by the `BLOK_DEFAULT_CONFIG` injection key, with `useBlokDefaults()` to read.\n- Svelte spells it as `provideBlok(defaults)` called during component init, with `useBlokDefaults()` to read. Pass a function, `provideBlok(() => defaults)`, to keep the defaults live.\n- Solid spells it as `<BlokProvider defaults={…}>`, with `useBlokDefaults()` to read them back as an accessor. The defaults are live.\n- Angular spells it as `provideBlok(defaults)` returning `EnvironmentProviders` for a `providers` array, backed by the `BLOK_DEFAULT_CONFIG` injection token.\n\nThe merge rule is identical in all of them: a defined per-instance config value overrides the default. `tools` is the exception. There the two registries are merged, so the shared registry composes with per-instance additions instead of being replaced.",
        example: `// React
import { BlokProvider } from '@bloklabs/react';

<BlokProvider defaults={{ theme: 'dark', tools: sharedTools }}>
  <App />
</BlokProvider>

// Vue — inside a parent component's setup()
import { provideBlok } from '@bloklabs/vue';
provideBlok({ theme: 'dark', tools: sharedTools });

// Svelte — inside a parent component's <script>
import { provideBlok } from '@bloklabs/svelte';
provideBlok({ theme: 'dark', tools: sharedTools });

// Solid
import { BlokProvider } from '@bloklabs/solid';

<BlokProvider defaults={{ theme: 'dark', tools: sharedTools }}>
  <App />
</BlokProvider>

// Angular
import { provideBlok } from '@bloklabs/angular';
bootstrapApplication(AppComponent, {
  providers: [provideBlok({ theme: 'dark', tools: sharedTools })],
});`,
      },
    ],
    table: [
      {
        option: "tools",
        type: "Record<string, ToolConstructable | ToolSettings>",
        default: "—",
        description:
          "Block tools to register. Functions anywhere inside a tool's config (for example an uploader callback) are re-bound to your latest ones automatically. So inline closures are safe. Only a changed tool class needs a `deps` entry (React) or a new `recreateKey` (Vue, Svelte, Solid and Angular).",
      },
      {
        option: "data",
        type: "OutputData | LooseOutputData | null",
        default: "—",
        description:
          "Editor content (reactive). It seeds the initial document. After mount, new content re-renders in place on the same instance and never recreates the editor. That includes transitions to and from empty content.\n\nUpdates are deduped with the same structural lens as equalsOutputData, so echoing the editor's own output back never clobbers the caret. That holds even after a persistence layer strips it: a fresh `time`/`version`, dropped ids and a missing `lastEditedAt` stamp still count as unchanged.\n\nImperative content calls stay in the same world. React's useBlokHandle().clear() / .render(), the same two methods on Svelte's `bind:this` and on Solid's `ref`, and Angular's BlokEditorComponent.render() update that baseline once they land. So setting `data` back to a document the editor itself emitted re-renders it instead of being dismissed as an echo.\n\nA whole-document `null` is the controlled \"clear to empty\" value. Route it through `toRenderableData` when you call render() yourself.\n\nIn Svelte, hold the document in `$state.raw` and write `bind:data={doc}`. A deep `$state` works too, but it wraps the whole document in proxies, so each save of a large document takes longer.\n\nIn Solid, hold a large document in a signal: `data={doc()} onSave={setDoc}`. A store works too, also when you edit inside it, but the adapter has to follow each block of it.\n\nLoose backend DTOs are accepted as-is. Angular widens the type to `… | undefined`. Vue's prop is declared `PropType<OutputData>` and is the narrow outlier.",
      },
      {
        option: "onSave",
        type: "(data: OutputData, api: API) => void",
        default: "—",
        description:
          "The output half of the controlled component. It fires (debounced) with the full serialized document on every content change, so there is no manual save() polling. Wiring onSave={setData} is safe and recursion-free.\n- The `(data, api)` arity is that of React, Svelte and Solid, where the prop is passed straight through to the core config.\n  - Solid adds a third argument, `{ recreateKey }`: the key of the editor that made the save.\n- Vue maps it to the `save` emit and Angular to the `save` output.\n  - Both carry `OutputData` only: `@save=\"(data) => …\"` / `(save)=\"…\"`.\n\nYou can also use `v-model:data` / `[(data)]`, backed by Vue's `update:data` emit and Angular's `dataChange` output.\n\nIn Svelte use `bind:data`. The Svelte `BlokEditor` cannot tell whether `data` is bound, so it always arms saving. It serializes the document after edits even when nothing listens. The Svelte `useBlok` does that only when you pass `onSave`.\n\nIn Solid, a handler reads its signals when it is called. The last save of the old document comes after your id has changed. So give each document its own editor with `<Show when={id()} keyed>`, or take the id from the third argument. The Solid `BlokEditor` serializes the document only when you pass `onSave`.",
      },
      {
        option: "onSaveWithKey",
        type: "(saved: SavedWithKey) => void",
        default: "—",
        description:
          "Tells you which document a save belongs to. Use it when one editor component switches between documents: the last save of the old document can arrive after the switch.\n\nIt fires with every save and gets `{ data, recreateKey }`. The key is that of the editor that saved.\n- React: `onSaveWithKey`. `recreateKey` is the `deps` array, or `undefined` without `deps`.\n- Vue: `@save-with-key`. `useBlok` takes it as `onSaveWithKey`.\n- Svelte: not needed. `onSave` gets `{ recreateKey }` as its third argument.\n- Angular: `(saveWithKey)`, on `<blok-editor>` and `[blokContent]`.\n\n`onSave` does not change. You need only one of the two.",
      },
      {
        option: "onChange",
        type: "(api: API, event: BlockMutationEvent | BlockMutationEvent[]) => void",
        default: "—",
        description:
          "Low-level mutation events (block added/changed/moved/removed). Use it when you need per-mutation granularity instead of serialized output. A batch of mutations arrives as an array, so branch on `Array.isArray(event)` before reading `event.detail`.\n\nThe two positional arguments are the arity of React, Svelte and Solid. Vue's `change` emit and Angular's `change` output deliver one object instead: `@change=\"({ api, event }) => …\"` / `(change)=\"…\"` with `$event.api` and `$event.event`.",
      },
      {
        option: "onReady",
        type: "(editor: Blok) => void",
        default: "—",
        description:
          "Called with the live Blok instance, exactly once per editor instance. It fires after the forwarded ref commits, so ref.current is also populated. In Svelte `bind:this` is set by then, and in Solid `ref` is.\n\nThe editor is recreated, and onReady fires again, only when deps/recreateKey change or the component remounts. Changes to data, including to and from empty content, re-render in place and never re-fire it.\n\nVue and Angular spell it as the `ready` emit/output (`@ready` / `(ready)`).",
      },
      {
        option: "deps / recreateKey",
        type: "DependencyList (React) | unknown (Vue, Svelte, Solid, Angular)",
        default: "[] (React)",
        description:
          "Values whose identity change destroys and recreates the editor. Use it for structural config like tool classes.\n- React takes an array, `deps`, and recreates when any entry's identity changes.\n- Vue (`:recreate-key`), Svelte and Solid (`recreateKey`) and Angular ([recreateKey]) take a single value instead.\n  - They recreate when that value's identity changes. Pass a bumped counter or, except in Solid, a fresh object/array literal.\n  - In Solid, pass a stable value, such as an id, a string or a counter signal, and never an inline object or array. Solid builds an inline one again on each read, so any config or data change would recreate the editor.\n  - `deps` does not exist on Vue, Svelte, Solid or Angular.\n\nKeep each value referentially stable. Functions inside tool configs do not belong here. They are re-bound to your latest ones automatically.",
      },
      {
        option: "readOnly",
        type: "boolean | ReadOnlyModeConfig",
        default: "false",
        description: "Read-only mode. Reactive: toggles in place after mount, without remounting.",
      },
      {
        option: "theme",
        type: "'light' | 'dark' | 'auto'",
        default: "'auto'",
        description:
          "Color theme (reactive). Don't wrap the component in styled() or any HOC that reserves the theme prop. It would never reach the editor.",
      },
      {
        option: "onThemeChange",
        type: "(resolvedTheme: 'light' | 'dark') => void",
        default: "—",
        description: "Called with the resolved theme whenever it changes, for example when 'auto' follows the OS. Vue and Angular spell it as the `theme-change` emit / `themeChange` output (`@theme-change` / `(themeChange)`).",
      },
      {
        option: "contrast",
        type: "'high' | 'normal' | 'auto'",
        default: "'auto'",
        description: "High contrast (reactive). It is synced after mount via editor.contrast.set(). See the Contrast API for get / set / getResolved.",
      },
      {
        option: "onContrastChange",
        type: "(resolvedContrast: 'high' | 'normal') => void",
        default: "—",
        description: "Called with the resolved contrast whenever it changes, for example when 'auto' follows the OS. Vue and Angular spell it as the `contrast-change` emit / `contrastChange` output (`@contrast-change` / `(contrastChange)`).",
      },
      {
        option: "width",
        type: "'narrow' | 'full'",
        default: "'narrow'",
        description: "Content width mode (reactive). It is synced after mount via editor.width.set(). See the Width API for the imperative surface (get / set / toggle).",
      },
      {
        option: "style",
        type: "BlokConfig['style']",
        default: "—",
        description:
          "Styling config. `style.tokens` is reactive. Changed `--blok-*` overrides sync in place after mount via editor.tokens.set(), deduped by deep equality, so a host light/dark toggle needs no remount.\n\nIt replaces rather than merges: pass the whole palette, because tokens dropped from it stop applying.\n\nAngular has no `style` input. It exposes only `style.tokens`, as the separate `[styleTokens]` input (`Record<string, string>`). The remaining `style` keys, `fontSize`, `contentAlign` and `nativeSelection`, must go through Angular's `[config]` escape hatch.",
      },
      {
        option: "i18n",
        type: "BlokConfig['i18n']",
        default: "—",
        description:
          "Internationalization config (reactive). A changed `locale`, `messages` or `direction` syncs in place after mount via editor.i18n.update(), deduped by deep equality. So a language switcher relabels the editor without remounting it, and caret, focus, selection and undo history survive.\n\n`defaultLocale` is the exception: it is read only at construction. Angular exposes this as the [i18n] input.",
      },
      {
        option: "locale",
        type: "string",
        default: "—",
        description:
          "A library-neutral BCP-47 shorthand for `i18n.locale`. It is folded into the i18n config and applied in place via editor.i18n.update({ locale }), so a language switch keeps caret, focus and undo history.\n\nWhen both are given, it wins over `i18n.locale`. Pair it with `getDirection` / `normalizeLocale`, re-exported from @bloklabs/react, @bloklabs/vue/view, @bloklabs/svelte, @bloklabs/solid and @bloklabs/angular/view, to compute `dir` and validate tags yourself.",
      },
      {
        option: "pageTitle",
        type: "boolean | TitleConfig",
        default: "—",
        description:
          "Turns on the page title above the first block. It is read once, when the editor is created. Later changes go through `editor.title`, and `BlokTitle` places the title elsewhere.\n\nThe `onChange` and `onIconChange` callbacks stay live. The adapters wrap them, so a new closure from a later render is the one that gets called.\n\n- React, Svelte, Solid and Angular read the latest props or `[config]`.\n- Vue reads the latest value of the config getter. A plain object passed to `useBlok` stays a snapshot.\n\nIn Angular it is the `[pageTitle]` input.",
      },
      {
        option: "autofocus",
        type: "boolean",
        default: "false",
        description: "Focus the editor after it mounts.",
      },
      {
        option: "placeholder",
        type: "string | false",
        default: "—",
        description: "Placeholder text handed to every block of the default tool, not only the first block. With the built-in paragraph it shows while a block is empty and focused. See the Configuration table for what `false` does and does not disable. See the Placeholder API to change it at runtime via editor.placeholder.set().",
      },
      {
        option: "onBlocksRendered",
        type: "(payload: BlocksRenderedPayload) => void",
        default: "—",
        description:
          "Called after a batch render completes (the core blocks:rendered event). It is the declarative analog of editor.on('blocks:rendered', …). Vue and Angular spell it as the `blocks-rendered` emit / `blocksRendered` output.",
      },
      {
        option: "onBlockRendered",
        type: "(payload: BlockRenderedPayload) => void",
        default: "—",
        description: "Called for each block rendered into the DOM (core block:rendered event). Vue and Angular spell it as the `block-rendered` emit / `blockRendered` output.",
      },
      {
        option: "ref",
        type: "Ref<Blok | null>",
        default: "—",
        description:
          "Forwarded to the live Blok instance for imperative calls (save, render, blocks, caret, …). It is null until the editor mounts, so calls must guard on ref.current.\n\nFor the common shortcuts without the guards, @bloklabs/react's useBlokHandle() returns a stable, null-safe handle. Attach it via ref={handle.ref} and call handle.focus()/save()/clear()/render()/setReadOnly() directly. Each one safely no-ops until ready, and handle.current is the escape hatch to the full instance.\n\nWhen you also drive content through the `data` prop, prefer the handle for clear()/render(). It updates the controlled baseline. A raw ref.current.render()/clear() changes the content behind the adapter's back, and a later `data` value equal to what the editor emitted before is then deduped away.\n\nSvelte has no ref prop. `bind:this` gives `instance()`, `focus()`, `save()`, `render()`, `clear()`, `setReadOnly()` and `confirmLeave()`. Each one is safe to call before the editor is ready.\n\nIn Solid, `ref` gives an object with the same seven methods. You get it at once, before the editor is ready.",
      },
      {
        option: "className, id, …",
        type: "HTMLAttributes<HTMLDivElement>",
        default: "—",
        description:
          "Any prop that is not an editor config option is forwarded to the container div. Style the editor through className (style keeps its editor-config meaning). In Svelte and Solid the attribute is `class`. In Svelte, attachments go to the div too.",
      },
    ],
  },
  {
    id: "use-blocks",
    badge: "Adapters",
    title: "useBlocks",
    description:
      "A reactive snapshot of the block tree plus a full manipulation API, from the framework adapters. Use the useBlocks(editor, options?) hook in @bloklabs/react, the useBlocks(editor, options?) composable in @bloklabs/vue, or `injectBlocks(editor, options?)` in @bloklabs/angular. In Svelte, `useBlocks(() => editor, options?)` from @bloklabs/svelte takes the editor as a function. In Solid, `useBlocks(editor, options?)` from @bloklabs/solid takes an accessor, such as the one `createBlok` returns. In Angular, pass the `instance` signal of BlokEditorComponent/BlokContentDirective, and call it from an injection context (a field initializer or the constructor).\n\nReads re-render reactively as the document changes. Writers are atomic: one undo step. They are also safe to call before the editor is ready, where they no-op.\n\nReturned BlockNode objects ({ id, type, parentId, contentIds }) come from a fresh snapshot and go stale. Read them now, don't stash them in dep arrays.\n\nReactivity is document-wide by default. Pass `{ within: blockId }` to re-render only for changes inside that block's subtree: the block itself or any descendant.\n\nReach for it in a container block that renders only its own children. Unscoped, such a block re-renders on every keystroke anywhere in the document, and a page of N containers turns one keystroke into N re-renders.\n\nThe scope bounds re-renders, not reads: a scoped handle still sees the whole tree, so getById/getChildren keep working on anything. In Vue the scope also accepts a ref or getter, and in Angular a signal. In Svelte and Solid it is a function: `{ within: () => blockId }`. It is read at emit time, so changing it needs no re-subscription.",
    example: `import { useBlok, BlokContent, useBlocks } from '@bloklabs/react';

export function Outline() {
  const editor = useBlok({ tools });
  const blocks = useBlocks(editor);

  // Reactive: re-renders whenever the document changes.
  const rootBlocks = blocks.getChildren(null);

  return (
    <>
      <BlokContent editor={editor} />
      <ol>{rootBlocks.map((b) => <li key={b.id}>{b.type}</li>)}</ol>
    </>
  );
}

// Inside a container block: re-render only for its own subtree, so typing in an
// unrelated block elsewhere in the document costs this component nothing.
function Steps({ block }) {
  const blocks = useBlocks(useBlokInstance(), { within: block.id });
  const steps = blocks.getChildren(block.id);

  return <ol>{steps.map((s) => <li key={s.id}>{s.type}</li>)}</ol>;
}`,
    methods: [
      {
        name: "getById(id)",
        returnType: "BlockNode | null",
        description: "The block with the given id as a snapshot node, or null when unknown.",
        example: `const node = blocks.getById('x9k2f1');
// → { id: 'x9k2f1', type: 'paragraph', parentId: null, contentIds: [] }`,
      },
      {
        name: "getChildren(parentId)",
        returnType: "BlockNode[]",
        description:
          "The direct children of a parent block, in document order. Pass null for the root blocks.",
        example: `const rootBlocks = blocks.getChildren(null);
const rowBlocks = blocks.getChildren(databaseBlockId);`,
      },
      {
        name: "insert(spec?)",
        returnType: "BlockNode | null",
        description:
          "Insert one block (type, data, parentId, position, tunes, id, focus/caret, replace). Use `replace: true` with a `position` that targets an existing block to replace that block instead of inserting beside it. That is a programmatic \"turn into\".\n\nReturns the created node, or null when rejected:\n\n- an unknown tool type\n- a dangling parentId\n- a `replace` whose target is missing\n\nAn explicit id that already exists is insert-if-absent. The call is atomic: one undo step.",
        example: `const node = blocks.insert({
  type: 'header',
  data: { text: 'New section', level: 2 },
  position: 'end',
  focus: true,
});
// → node.id is the new block's id (or null if rejected)`,
      },
      {
        name: "insertMany(specs)",
        returnType: "BlockNode[]",
        description:
          "Insert several blocks atomically, in array order, as one undo step. Specs that fail are dropped. Returns the nodes that were created.",
        example: `const nodes = blocks.insertMany([
  { type: 'header', data: { text: 'Title' } },
  { type: 'paragraph', data: { text: 'Body' } },
]);`,
      },
      {
        name: "insertTree(spec)",
        returnType: "BlockNode | null",
        description:
          "Insert a pre-built nested subtree in one atomic operation. Children are inserted under their enclosing node recursively. Placement options apply to the root only. Returns the root node, or null on a rejected or colliding id.",
        example: `const root = blocks.insertTree({
  type: 'toggle',
  data: { text: 'Details' },
  children: [
    { type: 'paragraph', data: { text: 'Hidden content' } },
  ],
});`,
      },
      {
        name: "insertMarkdown(markdown, options?)",
        returnType: "Promise<BlockNode[]>",
        description:
          "Convert a Markdown string to blocks and insert them additively, without clearing the document. The call is async, because the converter is lazy-loaded. Returns all created nodes in document order. Empty input or a dangling parentId returns [].",
        example: `const nodes = await blocks.insertMarkdown(
  '# Title\\n\\n- one\\n- two',
  { position: 'end' },
);`,
      },
      {
        name: "exportMarkdown()",
        returnType: "Promise<string>",
        description:
          "Serialize the whole document to Markdown. The call is async and the serializer is lazy-loaded. Structure Markdown can't express, such as merged table cells, is dropped.",
        example: `const md = await blocks.exportMarkdown();`,
      },
      {
        name: "markdownToBlocks(md, config?)",
        returnType: "Promise<OutputBlockData[]>",
        description:
          "Convert Markdown to blocks without an editor instance. It is the standalone `@bloklabs/core/markdown` subpath, not a method on the hook.\n\nIt needs no DOM and no mounted Blok, so it covers the server-side path that insertMarkdown/exportMarkdown cannot:\n\n- import Markdown in a Node job\n- seed a document\n- precompute `data` before the editor mounts\n\n`config` is a `MarkdownImportConfig` (tool mapping, GFM, title). The result is ready for `blocks.render()` or `blocks.insertMany()`.\n\nWith `title: true` in `config`, a leading `#` heading is dropped from the blocks. markdownToBlocksWithReport returns it as `title` and `icon`. A leading emoji and a space in the heading become the icon.\n\nA nested list comes back as a tree. A nested item has `parent` set to the item above it, and that item lists it in `content`. Other blocks inside an item, like a code block or a second paragraph, hang under the item the same way. Each item keeps `data.depth`. When you set `parent` on the result yourself, set it only on blocks that have none.",
        example: `import { markdownToBlocks } from '@bloklabs/core/markdown';

// No editor instance required — this also runs on the server
const parsed = await markdownToBlocks('# Title\\n\\n- one\\n- two');

// -> OutputBlockData[]; store it, or hand it to a live editor
await blocks.render({ blocks: parsed });`,
      },
      {
        name: "markdownToBlocksWithReport(md, config?)",
        returnType: "Promise<{ blocks: OutputBlockData[]; warnings: MarkdownDegradation[]; title?: string; icon?: PageIcon }>",
        description:
          "The same blocks, plus what Markdown could not carry into them. Blok has no raw-HTML block, so markup written into the Markdown is escaped and stored as literal text. The one exception is a bare `<br>`, which becomes a line break. The escaping is safe, but silent.\n\nUse this when the import is unattended (an MCP tool, an agent, a bulk migration) and something has to be told what changed. Its outbound twin is blocksToMarkdownWithReport in @bloklabs/core/view.\n\nWith `title: true` in `config`, it also returns the lifted heading as `title` and `icon`. A leading emoji and a space in the heading become the icon. A heading that held formatting adds a `heading` warning, because the title is plain text.",
        example: `import { markdownToBlocksWithReport } from '@bloklabs/core/markdown';

const { blocks: parsed, warnings } = await markdownToBlocksWithReport(source);
// warnings: [{ construct: 'html', action: 'degraded', detail: 'HTML is escaped and stored as literal text…' }]

if (warnings.length === 0) {
  await blocks.render({ blocks: parsed });
}`,
      },
      {
        name: "move(id, target)",
        returnType: "void",
        description:
          "Move a block to a flat slot: { before }, { after }, or { toIndex }. The block adopts the parent of wherever it lands. Use nest/unnest to change the parent without picking a sibling slot.",
        example: `blocks.move(nodeId, { after: otherId });
blocks.move(nodeId, { toIndex: 0 });`,
      },
      {
        name: "nest(id, parentId)",
        returnType: "void",
        description: "Make a block a child of another block.",
        example: `blocks.nest(childId, toggleId);`,
      },
      {
        name: "unnest(id)",
        returnType: "void",
        description: "Move a nested block up one level (out of its parent).",
        example: `blocks.unnest(childId);`,
      },
      {
        name: "remove(id)",
        returnType: "void",
        description: "Remove a block (and its subtree).",
        example: `blocks.remove(nodeId);`,
      },
      {
        name: "update(id, data?, tunes?)",
        returnType: "void",
        description:
          "Update a block's data and/or tunes by id. It delegates to core's async blocks.update, which is its own undo step. Unknown ids are a silent no-op.",
        example: `blocks.update(nodeId, { text: 'Edited' });`,
      },
      {
        name: "convert(id, newType, dataOverrides?, options?)",
        returnType: "void",
        description:
          "Convert a block to another type (\"turn into\"). Both tools must define conversionConfig. A block that cannot be converted is a graceful no-op. options.caret places the caret in the converted block.",
        example: `blocks.convert(nodeId, 'header', { level: 2 });`,
      },
      {
        name: "transact(fn)",
        returnType: "void",
        description:
          "Run several mutations as one atomic undo step.",
        example: `blocks.transact(() => {
  blocks.remove(oldId);
  blocks.insert({ type: 'paragraph', data: { text: 'Replacement' } });
});`,
      },
      {
        name: "transactWithoutCapture(fn, options?)",
        returnType: "void",
        description:
          "Like transact, but the operation is not captured in undo history. Use it for silent auto-repair or normalization that CMD+Z should never step through.\n\nPass `{ derivedFrom: blockId, from: ['url'] }` when the operations are data worked out from those keys of a block, as with core's `blocks.transactWithoutCapture`. They join the undo step that wrote those values.",
        example: `blocks.transactWithoutCapture(() => {
  blocks.update(nodeId, { text: normalized });
});`,
      },
      {
        name: "splitBlock(currentBlockId, currentBlockData, newBlockType, newBlockData, insertIndex)",
        returnType: "BlockNode | null",
        description:
          "Atomically split a block: update the current block and insert a new one at an absolute flat index, as one undo step.",
        example: `const newNode = blocks.splitBlock(
  nodeId, { text: 'First half' },
  'paragraph', { text: 'Second half' },
  blocks.getBlockIndex(nodeId)! + 1,
);`,
      },
      {
        name: "insertInsideParent(parentId, insertIndex, childData?)",
        returnType: "BlockNode | null",
        description:
          "Insert a single child under a parent at a flat index, atomically: creation and parent assignment in one undo step. Prefer it over insert() + nest(), which takes two steps.\n\nThe index is clamped into the parent's subtree. The child never lands before its parent or past the end of the parent's subtree.",
        example: `const child = blocks.insertInsideParent(toggleId, 3);`,
      },
      {
        name: "insertOutputData(blocks, options?)",
        returnType: "BlockNode[]",
        description:
          "Insert a flat array of already-serialized OutputBlockData (the save() shape) directly, honoring parent/content links. One atomic undo step. A block whose id is already in the document gets a new id.",
        example: `const nodes = blocks.insertOutputData(savedFragment.blocks);`,
      },
      {
        name: "render(data)",
        returnType: "Promise<void>",
        description:
          "Replace the whole document with blocks from saved OutputData. It is a document-LOAD primitive: it clears existing content first, unlike the additive inserters.",
        example: `await blocks.render(savedData);`,
      },
      {
        name: "renderFromHTML(html)",
        returnType: "Promise<void>",
        description:
          "Replace the whole document with blocks parsed from an HTML string (clears existing content first).",
        example: `await blocks.renderFromHTML('<h1>Imported</h1><p>Body</p>');`,
      },
      {
        name: "clear()",
        returnType: "Promise<void>",
        description: "Remove every block from the document.",
        example: `await blocks.clear();`,
      },
      {
        name: "getBlocksCount()",
        returnType: "number",
        description: "The current block count (reactive).",
        example: `const count = blocks.getBlocksCount();`,
      },
      {
        name: "getCurrentBlockIndex()",
        returnType: "number",
        description: "The flat index of the block holding the caret, or -1 when none.",
        example: `const index = blocks.getCurrentBlockIndex();`,
      },
      {
        name: "getBlockByIndex(index)",
        returnType: "BlockNode | null",
        description: "The block at a flat index as a snapshot node, or null.",
        example: `const first = blocks.getBlockByIndex(0);`,
      },
      {
        name: "getBlockIndex(id)",
        returnType: "number | null",
        description: "The absolute flat index of a block by id, or null when unknown.",
        example: `const index = blocks.getBlockIndex(nodeId);`,
      },
      {
        name: "getBlockData(id)",
        returnType: "{ data, tunes } | null",
        description:
          "Read a block's current data and tunes by id without mutating anything. It makes a client-side duplicate composable: read a node, then insert({ type, data, tunes }).\n\nRich text fields in `data` are segments. `data` can be a new object on each call, so do not use it as a memo dependency.",
        example: `const saved = blocks.getBlockData(nodeId);
if (saved) {
  blocks.insert({ type: 'paragraph', data: saved.data, position: { after: nodeId } });
}`,
      },
      {
        name: "getBlockByElement(element)",
        returnType: "BlockNode | null",
        description:
          "The block whose holder contains or equals a DOM element. It maps an event target back to a block.",
        example: `const node = blocks.getBlockByElement(event.target as HTMLElement);`,
      },
      {
        name: "composeBlockData(toolName)",
        returnType: "Promise<BlockToolData>",
        description:
          "Read a tool's default empty data without inserting anything. Rejects for an unknown tool.",
        example: `const defaults = await blocks.composeBlockData('header');`,
      },
      {
        name: "isSyncingFromYjs()",
        returnType: "boolean",
        description:
          "Whether a Yjs sync (undo/redo) is in progress. Use it to skip cleanup that would fight undo state.",
        example: `if (!blocks.isSyncingFromYjs()) {
  blocks.update(nodeId, { text: cleaned });
}`,
      },
    ],
  },
  {
    id: "use-blok-ready",
    badge: "Adapters",
    title: "useBlokReady",
    description:
      "Live readiness of the Blok editors inside a DOM subtree, as a boolean you can render from. Use the useBlokReady(options) hook in @bloklabs/react, the useBlokReady(options) composable in @bloklabs/vue, which returns a ref, or injectBlokReady(options) in @bloklabs/angular, which returns a signal.\n\nIn Svelte, useBlokReady(options) from @bloklabs/svelte returns an object, and the boolean is its `current`. In Solid, useBlokReady(options) from @bloklabs/solid returns an accessor. Pass the element as a function: `within: () => element`.\n\nThey all wrap the same core registry behind Blok.readyState() and Blok.subscribeReady(), so they cannot drift. It answers the question a comments list or a form actually has: are my editors ready?\n\nScope it with the ref you already hold on the container. Then an unrelated editor elsewhere on the page cannot hold your gate closed.\n\nIt is a live signal, not a one-shot latch.\n\n- An editor mounted later re-closes the gate, and with settleOn: 'rendered' so does every re-render from a changed data prop.\n- A scope holding no editors is ready, so the empty-list case needs no special-casing.\n- It starts false and takes its first real reading once the scope element is attached (React: the mount effect; Vue: onMounted; Svelte: onMount; Solid: when the component is in place; Angular: afterNextRender).\n- A scope you asked for that has not resolved yet reports false, rather than silently falling back to the whole page.\n\nOver-waiting is safe. Under-waiting is a bug.",
    example: `import { useRef } from 'react';
import { BlokEditor, useBlokReady } from '@bloklabs/react';

export function Comments({ comments }) {
  const listRef = useRef<HTMLDivElement>(null);

  // True once every editor inside listRef has its content in the DOM.
  // Re-arms whenever a comment's data changes and it re-renders.
  const ready = useBlokReady({ within: listRef, settleOn: 'rendered' });

  return (
    <>
      <div ref={listRef}>
        {comments.map((c) => (
          <BlokEditor key={c.id} data={c.body} readOnly />
        ))}
      </div>
      {!ready && <Skeleton />}
      <Composer autoFocus={ready} />
    </>
  );
}

// Vue — a ref:
// const list = ref<HTMLElement | null>(null);
// const ready = useBlokReady({ within: list, settleOn: 'rendered' });

// Svelte — an object with \`current\`:
// let list = $state<HTMLDivElement>();
// const ready = useBlokReady({ within: () => list, settleOn: 'rendered' });
// {#if !ready.current}<Skeleton />{/if}

// Solid — an accessor:
// let listElement: HTMLDivElement | undefined;
// const ready = useBlokReady({ within: () => listElement, settleOn: 'rendered' });
// <Show when={!ready()}><Skeleton /></Show>

// Angular — a signal, from an injection context:
// @ViewChild('list', { static: true }) listRef!: ElementRef<HTMLElement>;
// readonly ready = injectBlokReady({
//   within: () => this.listRef?.nativeElement ?? null,
//   settleOn: 'rendered',
// });`,
    methods: [
      {
        name: "useBlokReady(options?)",
        returnType: "boolean",
        description:
          "True when every Blok editor in scope is settled. It re-evaluates on every readiness change (construction, boot, render-state flip, destroy) and unsubscribes on unmount.",
        params: [
          {
            name: "options.within",
            type: "RefObject<Element | null> | Element | null",
            required: false,
            description:
              "Restrict the wait to editors mounted inside this element. A ref is re-read on every readiness change, so one that attaches after the first render is picked up. Omit it to observe every editor on the page.",
          },
          {
            name: "options.settleOn",
            type: "'ready' | 'rendered'",
            required: false,
            default: "'ready'",
            description:
              "'ready' settles when each editor has finished booting. 'rendered' also waits for its content to be in the DOM, which re-arms on every post-boot re-render.",
          },
        ],
        example: `const ready = useBlokReady({ within: listRef, settleOn: 'rendered' });`,
      },
    ],
  },
  {
    id: "view-api",
    badge: "Core",
    title: "View renderer",
    description:
      "Display saved documents without paying for an editor. The @bloklabs/core/view subpath renders OutputData to semantic HTML or plain text.\n\nIt is synchronous and DOM-free, so it runs in Node, workers, and React Server Components. Display-only surfaces (published pages, previews, search indexing, emails) no longer need an editor instance, its bundle, or its async ready latch.\n\nEvery inline-content field is sanitized against the composed allowlist before interpolation, and the URL scheme policy is identical to the editor's. Pair the functions with defineBlokSchema and documents are displayed under the same sanitize composition that produced them. If you later change the inline-tool set at runtime via tools.setInlineToolbar, recompose the schema so the view keeps up.\n\nFor React, Vue, Svelte and Solid, use <BlokView> as the read-only path. Without the wrapper, React and Vue have useBlokView and Solid has <BlokViewContent>. Do not reach for <BlokEditor readOnly>, which ships the full editing runtime (toolbar, history, mutation machinery) to every viewer.\n\nOutput is unstyled by default.\n\n- For editor parity, opt into classes and root together with the opt-in @bloklabs/core/view.css.\n- For the classless baseline, use toolAttributes alone with that stylesheet: it reproduces the editor's block spacing from the same --blok-block-padding-* tokens.\n\nEnable blockIds for copy-link-to-block deep links, and pass transformUrl to rewrite hrefs or CDN image URLs.\n\nAn embed renders as a sandboxed iframe only for a known provider (YouTube, Vimeo and the rest of the embed registry). The iframe URL is rebuilt from the block's source link, never taken from its stored embed field, and it goes through transformUrl. Any other embed renders as a link to its source. If transformUrl rewrites an embed URL, keep it on another origin: the sandbox lets the frame run scripts.",
    example: `// schema.ts — pure and module-scope-safe; share it between editor and server
import { defineBlokSchema } from '@bloklabs/core/view';
import { Header, Paragraph, List } from '@bloklabs/core/tools';

export const schema = defineBlokSchema({
  tools: { paragraph: Paragraph, header: Header, list: List },
});

// Editing side (browser)
import Blok from '@bloklabs/core';
const editor = new Blok({ holder: 'editor', ...schema.editorConfig });

// Display side — Node, a worker, an RSC, or the browser; no DOM needed
import { blocksToHtml, blocksToPlainText } from '@bloklabs/core/view';
const html = blocksToHtml(savedData, { schema: schema.viewSchema });
const preview = blocksToPlainText(savedData).slice(0, 160);`,
    methods: [
      {
        name: "blocksToHtml(data, options?)",
        returnType: "string",
        description:
          "Render a saved document to semantic HTML. It is synchronous and DOM-free, so it is safe in Node, workers, and React Server Components.\n\nEvery inline-content field is sanitized against the composed allowlist before interpolation, and the URL scheme policy is identical to the editor's. Returns '' for empty or malformed documents (nullish input is tolerated).",
        params: [
          {
            name: "data",
            type: "OutputData | LooseOutputData | null | undefined",
            required: true,
            description: "Saved document, in the strict save() shape or the loose wire shape.",
          },
          {
            name: "options.schema",
            type: "BlokViewSchema",
            required: false,
            description:
              "viewSchema from defineBlokSchema. It carries a single composed baseSanitize, folded from the enabled inline tools and tunes, not from block tools' own static sanitize. That config is spread over the renderer's default inline allowlist, so inline content displays under the same composition that produced it.\n\nviewSchema.tools is carried for consumers, but the renderer does not read it. To control a custom block's markup, use renderers.",
          },
          {
            name: "options.renderers",
            type: "Record<string, (data, ctx) => string>",
            required: false,
            description:
              "Custom per-tool renderers. A renderer wins over the built-in emitter for its tool name. ctx provides sanitizeInline (sanitize an inline-HTML string), renderBlocks (render an arbitrary block array), plainText (plain text of an HTML string), and renderChildren (render the current block's structural children), so custom output composes safely with the rest of the document.",
          },
          {
            name: "options.inlineRenderers",
            type: "Record<string, (element) => string | undefined>",
            required: false,
            description:
              "Custom renderers for inline elements, keyed by lowercase tag name. They are the inline counterpart of renderers, for marks whose display is not their stored markup: an inline equation stores only its LaTeX source, a mention only an id.\n\nEach one runs after sanitization, over the elements that survived it, and replaces the element with what it returns. Return undefined to keep the element as sanitized, or '' to drop it.\n\nThe returned markup is inserted as-is and is not re-sanitized. That is the same trust contract as a block renderer's output, so it may carry markup the inline allowlist would strip (KaTeX spans, for instance).\n\nelement is { tag, attrs, html, text }. This affects rendered HTML only: blocksToPlainText reads a mark's stored source, not its rendering.",
          },
          {
            name: "options.onUnknownBlock",
            type: "'skip' | 'comment'",
            required: false,
            default: "'skip'",
            description:
              "What to do with a block whose tool has no renderer: drop it silently, or leave an HTML comment marker in the output.",
          },
          {
            name: "options.toolAttributes",
            type: "boolean",
            required: false,
            default: "false",
            description:
              "Stamp data-blok-tool=\"<type>\" on each block root (list runs on their <ul>/<ol>) as a styling hook. Import the opt-in @bloklabs/core/view.css to reproduce the editor's block spacing from the same --blok-block-padding-* tokens, instead of reverse-engineering it with bare-tag CSS. Only Blok's built-in markup is stamped. Custom renderers and bare containers (database) are left untouched.",
          },
          {
            name: "options.blockIds",
            type: "boolean",
            required: false,
            default: "false",
            description:
              "Stamp data-blok-id=\"<id>\" on each block root, and list items on their <li> rather than the grouped <ul>/<ol>, so \"copy link to block\" deep links resolve off the live editor. Blocks without an id are left unstamped, and so are bare containers that emit no root of their own (database).",
          },
          {
            name: "options.transformUrl",
            type: "(url, ctx) => string",
            required: false,
            description:
              "Pure URL rewrite hook. It runs on every block URL (image/video/audio/embed src, file/bookmark/embed href) and on every inline anchor href, so you can rewrite hrefs or route CDN image URLs.\n\nctx is { attr: 'href' | 'src', blockType?: string }, and blockType is undefined for inline anchors. The hook runs before the unsafe-scheme strip, so a rewrite can never re-introduce a javascript:/data: sink. Return '' to drop the URL.\n\nAn embed frame src must still be an absolute https URL after the rewrite. An http, relative or protocol-relative result prints the source link instead of a frame. Embed frames send `referrerpolicy=\"strict-origin-when-cross-origin\"`.",
          },
          {
            name: "options.root",
            type: "boolean",
            required: false,
            default: "false",
            description:
              "Wrap the output in <div data-blok-interface=\"view\">. This is not cosmetic.\n\nThe scoped preflight and the token/colour layers key on the bare [data-blok-interface] attribute, so emitted classes compute differently without the wrapper and @bloklabs/core/view.css cannot reproduce the editor's appearance.\n\nIt is opt-in because it adds an element to existing output. <BlokView> stamps the attribute on its own wrapper, so React, Vue, Svelte and Solid consumers never set this.",
          },
          {
            name: "options.classes",
            type: "boolean",
            required: false,
            default: "false",
            description:
              "Render blocks with the editor's presentational classes and the per-block holder → content scaffolding, so the result matches a read-only editor render. To actually paint, it needs @bloklabs/core/view.css plus root: true (or a [data-blok-interface] ancestor). A few tools also gain a wrapper element under this flag. <BlokView> enables it by default, the useBlokView hook does not.",
          },
          {
            name: "options.title",
            type: "boolean",
            required: false,
            default: "false",
            description:
              "Write the document's `title` first. It is off by default, and a document with no title gets no extra line.\n\n- HTML: an `<h1>` before the body, inside the `root` wrapper. An emoji icon leads it as `<span aria-hidden=\"true\">`, an image icon as `<img alt=\"\">`.\n  - The image URL goes through `transformUrl` (with no `blockType`) and the unsafe-scheme strip.\n- Markdown: a `#` heading, led by an emoji icon. An image icon is left out.\n- Plain text: the title alone, as the first line.",
          },
        ],
        example: `import { blocksToHtml } from '@bloklabs/core/view';

const html = blocksToHtml(savedData, {
  schema: schema.viewSchema,
  onUnknownBlock: 'comment',
  renderers: {
    // Wins over the built-in paragraph emitter
    paragraph: (data, ctx) =>
      \`<p class="lead">\${ctx.sanitizeInline(String(data.text ?? ''))}</p>\`,
  },
});`,
      },
      {
        name: "blocksToPlainText(data, options?)",
        returnType: "string",
        description:
          "Extract the plain text of a saved document. Blocks are separated by \\n\\n, list items by \\n, and table cells by \\t. It is synchronous and DOM-free, with the same options as blocksToHtml plus includeHiddenText. Use it for previews, search indexing, and character counts.\n\nWith `title: true`, the page title comes first, on a line of its own.",
        params: [
          {
            name: "data",
            type: "OutputData | LooseOutputData | null | undefined",
            required: true,
            description: "Saved document, in the strict save() shape or the loose wire shape.",
          },
          {
            name: "options.includeHiddenText",
            type: "boolean",
            required: false,
            description:
              "Also read the media text the default output leaves out, because the editor paints it as an attribute or does not paint it at all. That covers an image's alt, a video's or file's url, an embed's source, an audio track's title, artist and url, and a bookmark's description and url.\n\nEach one is appended after the block's visible label, one per line. It is off by default, so the default output stays exactly what a reader sees on screen.\n\nTurn it on for a search index, where alt text and a pasted URL are both things people search for.",
          },
        ],
        note:
          "There is no core \"document size\" helper, because the two sizes you might mean are measured differently.\n\n- `blocksToPlainText(data).length` is the visible content length, which is what a user typed.\n- `new TextEncoder().encode(JSON.stringify(data)).length` is the transport size in bytes, which is what a save or upload limit (e.g. 500KB) should check.\n\nUse the plain-text length for content rules and the JSON byte length for storage rules.",
        example: `import { blocksToPlainText } from '@bloklabs/core/view';

// A 160-character preview for a card or meta description
const preview = blocksToPlainText(savedData).slice(0, 160);

// Content length (characters the user typed) vs transport size (bytes on the wire)
const contentLength = blocksToPlainText(savedData).length;
const transportBytes = new TextEncoder().encode(JSON.stringify(savedData)).length;
if (transportBytes > 500 * 1024) {
  throw new Error('Document exceeds the 500KB save limit');
}`,
      },
      {
        name: "blocksToMarkdown(data, options?)",
        returnType: "string",
        description:
          "Serialize a saved document to Markdown. It is synchronous and DOM-free, the outbound twin of markdownToBlocks. Headings become #, lists -/1., to-dos - [x], and tables GFM pipe grids.\n\nMarkdown has no callout, toggle, column, database or spacer, so each is written in a form Markdown has.\n\n- A callout becomes a GitHub alert, with its child blocks inside.\n- A callout styled like a GitHub alert keeps that alert: `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]`.\n- Any other callout becomes `[!CALLOUT]`, which markdownToBlocks reads back as the default callout. Its own emoji and colours are lost.\n- A toggle becomes a bold summary followed by its body.\n- Columns flatten into reading order.\n- A database becomes its bold title and a GFM table. The table has the row title and one column per property. Each row's page body follows the table, under the row's bold title.\n- A spacer is dropped.\n\nReturns '' for empty or malformed documents.\n\nThe second argument takes `pageInfo`, `pageHref` and `title` from the blocksToHtml options. `title: true` writes the page title first, as a `#` heading led by an emoji icon.",
        example: `import { blocksToMarkdown } from '@bloklabs/core/view';

// Feed an article to an LLM, or write it to a .md file
const markdown = blocksToMarkdown(savedData);`,
        params: [
          {
            name: "data",
            type: "OutputData | LooseOutputData | null | undefined",
            required: true,
            description: "Saved document, in the strict save() shape or the loose wire shape.",
          },
          {
            name: "options",
            type: "Pick<BlocksToHtmlOptions, 'pageInfo' | 'pageHref' | 'title'>",
            required: false,
            description: "`pageInfo`, `pageHref` and `title`, as for blocksToHtml.",
          },
        ],
      },
      {
        name: "blocksToMarkdownWithReport(data, options?)",
        returnType: "{ markdown: string; warnings: MarkdownDegradation[] }",
        description:
          "The same Markdown, plus a list of what could not be carried across. Each entry names the construct, says whether it was 'dropped' (nothing emitted) or 'degraded' (emitted lossily), and why.\n\nUse it when the result goes somewhere that cannot ask a follow-up question, such as an AI client or an export, and needs to be told what it is missing. A block that leaves no output and carries no inline text is reported too, so a custom tool with no Markdown form is named rather than vanishing.\n\nIt takes the same options as blocksToMarkdown, `title` included.",
        example: `import { blocksToMarkdownWithReport } from '@bloklabs/core/view';

const { markdown, warnings } = blocksToMarkdownWithReport(savedData);
// warnings: [{ construct: 'callout', action: 'degraded', detail: 'callout is written as a [!CALLOUT] alert; its emoji is lost' }]`,
        params: [
          {
            name: "data",
            type: "OutputData | LooseOutputData | null | undefined",
            required: true,
            description: "Saved document, in the strict save() shape or the loose wire shape.",
          },
          {
            name: "options",
            type: "Pick<BlocksToHtmlOptions, 'pageInfo' | 'pageHref' | 'title'>",
            required: false,
            description: "`pageInfo`, `pageHref` and `title`, as for blocksToHtml.",
          },
        ],
      },
      {
        name: "htmlTextContent(html)",
        returnType: "string",
        description:
          "Extract the plain text of an HTML fragment. It is synchronous and DOM-free, the view renderer's replacement for element.textContent. Entities are decoded (`a &lt; b` → `a < b`) and `<br>` becomes a newline. Use it instead of hand-rolling a DOMParser strip (which needs a DOM) when reducing an inline-HTML field to text.",
        example: `import { htmlTextContent } from '@bloklabs/core/view';

htmlTextContent('<b>Intro</b> &amp; more'); // → 'Intro & more'`,
      },
      {
        name: "sanitizeHtmlFragment(html, config)",
        returnType: "string",
        description:
          "Sanitize an HTML fragment against a sanitizer config with no DOM. It runs on Blok's own HTML parser and follows the same rules as the editor's sanitizer. `config` is a tag → rule allowlist, or the `'plaintext'` sentinel to strip markup entirely. It is the DOM-free counterpart of `api.sanitizer.clean()`, so use it in Node, workers and RSC, where the editor's sanitizer cannot run.",
        example: `import { sanitizeHtmlFragment } from '@bloklabs/core/view';

sanitizeHtmlFragment('<b>bold</b><script>x()</script>', { b: {} });
// → '<b>bold</b>'`,
      },
      {
        name: "outlineFromOutputData(data)",
        returnType: "OutlineItem[]",
        description:
          "Extract the heading outline of a saved document, the source for a table of contents. It is synchronous and DOM-free. It walks the document in reading order (top-level blocks, then structural children), picks header blocks, and reduces each heading's inline HTML to plain text.\n\nEach item is { id?, level, text }. The block id drives anchor links and scroll targets, so no separate DOMParser pass is needed. Headings with empty text are skipped.",
        example: `import { outlineFromOutputData } from '@bloklabs/core/view';

const toc = outlineFromOutputData(savedData);
// → [{ id: 'h1', level: 1, text: 'Getting Started' }, ...]`,
      },
      {
        name: "restoreHeadingAnchors(data)",
        returnType: "{ data, report }",
        description:
          "Repair in-document links whose target was lost during an import. HTML addresses its own sections by an id on the heading. Google Docs writes <h2 id=\"h.2y1ok8y7pef0\"> and links its table of contents to that fragment.\n\nA converter that mints its own block ids and drops the source ones leaves those links pointing at nothing. The link's text still names the heading, so this pass hands each dead fragment to the heading that text names, as HeaderData.anchor.\n\nBecause it writes content, it guesses as little as possible.\n\n- It takes only headings with no anchor yet.\n- It needs an exact text match. Markup, entities and whitespace are normalized away first, punctuation is not.\n- It acts only when exactly one heading and one fragment claim each other.\n\nAnything less certain is left alone and listed in report.skipped. Running it twice changes nothing further.\n\nCall it yourself as a one-off upgrade: it is not part of the automatic load path. It is DOM-free, so it runs in a Node script over stored records. Migrate legacy data first.",
        example: `import { restoreHeadingAnchors } from '@bloklabs/core/view';

const { data, report } = restoreHeadingAnchors(savedData);
// report.restored → [{ anchor: 'h.2y1ok8y7pef0', blockId: 'header-18' }, ...]
// report.skipped  → [{ anchor: 'h.other', reason: 'ambiguous' }]
await save(data);`,
      },
      {
        name: "diffOutputData(before, after, options?)",
        returnType: "OutputDataDiff",
        description:
          "Compare two saved documents and list what changed, block by block. It is synchronous and DOM-free, so it runs in Node and in workers. Pair it with two version reads from the server's history routes.\n\nBlocks are matched by block id. A block without an id is never matched. With duplicate ids the first one wins. Later duplicates count as blocks without an id.\n\nThe result holds four lists.\n\n- added: blocks only in after, in after order.\n- removed: blocks only in before, in before order.\n- changed: matched blocks whose type, data or tunes differ, in after order. Each entry lists those fields in fields.\n- moved: matched blocks with a different parent, or out of order among their siblings, in after order.\n\nA block can be both moved and changed. A sibling counts as moved only when it leaves the longest run of siblings that kept their order. So adding or removing a block does not mark its siblings as moved.\n\nRich text compares by content. HTML and segments that say the same thing are equal. options.richTextFields names the rich text fields per tool type. It replaces the built-in table, so return the built-in fields too, and fields it does not name are compared raw.\n\nMissing tunes equal {}. indent, content, lastEditedAt, lastEditedBy and the document id, time and version are ignored.",
        example: `import { diffOutputData } from '@bloklabs/core/view';

const readVersion = async (lineage: string, sequence: number) => {
  const response = await fetch(\`/api/blok/sync/\${doc}/history/\${lineage}/\${sequence}\`);
  return response.json();
};

const diff = diffOutputData(await readVersion(lineage, 12), await readVersion(lineage, 41));
// diff.added   → [{ id: 'p9', type: 'paragraph', data: { ... } }]
// diff.changed → [{ id: 'h1', fields: ['data'], before, after }]
// diff.moved   → [{ id: 'img2', before, after }]`,
      },
      {
        name: "foldUpdates(rows, options?)",
        returnType: "FoldedUpdate[]",
        description:
          "Fold history change rows into feed entries, like the Updates panel of a page. It is synchronous and DOM-free. Pass rows newest first, each as {lineage, sequence, truncated?, record}, where record is one row of GET /sync/{doc}/history/{lineage}/{sequence}/changes and sequence is the version you read it from.\n\n- Rows that change no block and no page field are dropped first.\n- Neighbours fold when they share the lineage, the version and an actor, and are less than options.gapMs apart. The default is 2 minutes.\n- A row with no actor or no time never folds.\n- A folded block keeps before from the oldest row and after from the newest. A block added and removed in the run is gone.\n\nEach entry carries key, the lineage and the sequence of its newest row as <lineage>:<sequence>. Open that point to show the version after the update. blockIds lists the blocks the entry still touches, so you can jump to each one that still exists.\n\nThe server's by=actor grouping is a different rule. It also starts a group after 10 minutes, groups rows with no actor together, and counts empty rows.",
        example: `import { foldUpdates } from '@bloklabs/core/view';

const rows = changes.map((record) => ({ lineage, sequence, record })).reverse();
const entries = foldUpdates(rows, { gapMs: 10 * 60_000 });
// entries[0].key      → 'L7:41'
// entries[0].blockIds → ['p3', 'h1']`,
      },
      {
        name: "defineBlokSchema(config)",
        returnType: "{ editorConfig, viewSchema }",
        description:
          "Resolve a tools/inlineToolbar/tunes config into one shared schema. It is pure and module-scope-safe: call it at module scope and import the result everywhere.\n\nSpread editorConfig into new Blok(...) and pass viewSchema to the view functions. This guarantees documents are displayed under the same sanitize composition that produced them, instead of two configs drifting apart.\n\nThe guarantee is per composition: if you change the inline-tool set at runtime with tools.setInlineToolbar, recompose the schema from the current config. Options that don't participate in schema resolution (link, i18n, data, …) pass through editorConfig untouched.",
        example: `import { defineBlokSchema, blocksToHtml } from '@bloklabs/core/view';
import { Header, Paragraph } from '@bloklabs/core/tools';

const schema = defineBlokSchema({
  tools: { paragraph: Paragraph, header: Header },
});

const editor = new Blok({ holder: 'editor', ...schema.editorConfig });
const html = blocksToHtml(savedData, { schema: schema.viewSchema });`,
      },
      {
        name: "composeBaseSanitizeConfig(configs)",
        returnType: "SanitizerConfig",
        description:
          "Fold an ordered list of sanitize configs with the editor's exact merge semantics: a later-wins Object.assign, inline tools first, then tunes. Function rules are carried by reference. Rules for the same tag are replaced, never deep-merged.\n\nThis is the same fold defineBlokSchema uses to build viewSchema.baseSanitize, exposed for hand-built lists. It is exported from both @bloklabs/core and @bloklabs/core/view.",
        example: `import { composeBaseSanitizeConfig } from '@bloklabs/core/view';

const baseSanitize = composeBaseSanitizeConfig([
  { b: {}, i: {} },
  { a: { href: true } },
]);
// → { b: {}, i: {}, a: { href: true } }`,
      },
      {
        name: "blocksToViewNodes(data, options?)",
        returnType: "ViewNode[]",
        description:
          "Render to a framework-agnostic JSON tree instead of an HTML string. Each node is { tag, attrs, children } or { text }, with the same options and sanitization pipeline as blocksToHtml. This is what the React bindings map to real elements.\n\nIt is experimental: the shape is not frozen until a second framework adapter consumes it, so it may change in a minor release.",
        example: `import { blocksToViewNodes } from '@bloklabs/core/view';

const nodes = blocksToViewNodes(savedData);
// → [{ tag: 'p', attrs: {}, children: [{ text: 'Hello' }] }]`,
      },
      {
        name: "renderLatex(latex, options?)",
        returnType: "Promise<string>",
        description:
          "Render a LaTeX string to HTML with the KaTeX build Blok already bundles (its code tool, equation inline tool and markdown importer all use it).\n\nIt is hardened for untrusted input.\n\n- trust: false forbids the markup-injecting commands (\\href, \\includegraphics, \\html*).\n- maxExpand caps macro expansion.\n- maxSize caps element sizing.\n- throwOnError: false renders malformed math as escaped source instead of failing the document.\n\nUse it instead of adding katex as your own dependency, which is a second copy of the library and a second, unaudited option set.\n\nKaTeX is imported lazily on the first call. With no document present (SSR, workers) the stylesheet injection is skipped and you include katex.min.css yourself, and the markup is identical.\n\nFor inlineRenderers use createLatexRenderer, which is synchronous.",
        example: `import { renderLatex } from '@bloklabs/core/view';

const html = await renderLatex('c = \\\\pm\\\\sqrt{a^2 + b^2}', { displayMode: false });`,
      },
      {
        name: "createLatexRenderer()",
        returnType: "Promise<(latex: string, options?: LatexRenderOptions) => string>",
        description:
          "Load KaTeX once and get back a synchronous LaTeX renderer. That is the form inlineRenderers needs, since it replaces an element with the string it returns, and a promise there stringifies as [object Promise].\n\nIt is shaped as \"await the loader, get the renderer\", so there is no call order to get wrong: the renderer cannot exist before KaTeX is ready. It uses the same hardened options as renderLatex.\n\nThis is what lets a display surface render equations through blocksToHtml/BlokView instead of booting a read-only editor for them.",
        example: `import { blocksToHtml, createLatexRenderer } from '@bloklabs/core/view';

const renderLatexSync = await createLatexRenderer();

const html = blocksToHtml(savedData, {
  inlineRenderers: {
    span: ({ attrs }) => attrs['data-latex'] === undefined
      ? undefined
      : renderLatexSync(attrs['data-latex'], { displayMode: false }),
  },
});`,
      },
      {
        name: "BlokView",
        returnType: "ReactNode",
        description:
          "The display component of the adapters. It renders a saved document inside a single <div> wrapper: no editor instance, no chrome, no async, no effects.\n\nThe React one never uses dangerouslySetInnerHTML: content is mapped from the sanitized view tree to real React elements. The Vue one builds Vue elements the same way. The Svelte and Solid ones insert the sanitized HTML that blocksToHtml returns.\n\nWhere it comes from:\n- React: `BlokView` from @bloklabs/react.\n- Vue: `BlokView` from @bloklabs/vue/view. Its page title option is `documentTitle`, because `title` is the tooltip of the wrapper.\n- Svelte: `BlokView` from @bloklabs/svelte.\n- Solid: `BlokView` from @bloklabs/solid.\n- Angular: `BlokViewComponent` from @bloklabs/angular/view.\n\nThe wrapper always carries data-blok-interface=\"view\", which is what makes the emitted classes compute as they do in the editor. It is written before the divProps spread, so a caller can override it. Never override it to \"blok\", which carries all: initial !important and would block host typography.\n\nThis is the read-only path to reach for at display-only call sites, instead of <BlokEditor readOnly>: it costs no editor bundle, has no ready latch, and renders identically under SSR.\n\nIts props API is stable. Only the raw ViewNode tree it maps from (via blocksToViewNodes) stays experimental, and using BlokView never exposes you to it.",
        params: [
          {
            name: "data",
            type: "OutputData | LooseOutputData | null | undefined",
            required: true,
            description: "Saved document to display (nullish tolerated).",
          },
          {
            name: "schema",
            type: "BlokViewSchema",
            required: false,
            description: "viewSchema from defineBlokSchema, so the document displays under the composition that produced it.",
          },
          {
            name: "renderers",
            type: "Record<string, (data, ctx) => string>",
            required: false,
            description: "Custom per-tool renderers. They win over the built-ins.",
          },
          {
            name: "onUnknownBlock",
            type: "'skip' | 'comment'",
            required: false,
            default: "'skip'",
            description: "Unknown-tool policy ('comment' markers are dropped in the React tree).",
          },
          {
            name: "toolAttributes",
            type: "boolean",
            required: false,
            default: "false",
            description: "Stamp data-blok-tool on each block root (pairs with @bloklabs/core/view.css). Forwards to blocksToHtml.",
          },
          {
            name: "blockIds",
            type: "boolean",
            required: false,
            default: "false",
            description: "Stamp data-blok-id on each block root (list items on their <li>) for copy-link-to-block deep links.",
          },
          {
            name: "transformUrl",
            type: "(url, ctx) => string",
            required: false,
            description: "URL rewrite hook for block URLs and inline anchors, run before the unsafe-scheme strip. Forwards to blocksToHtml. An embed frame src must stay absolute https, or the embed prints as a link.",
          },
          {
            name: "inlineRenderers",
            type: "Record<string, (element) => string | undefined>",
            required: false,
            description: "Per-tag renderers for inline elements. Use them to render an equation's LaTeX with KaTeX on the server, or to turn a mention span into a chip. Forwards to blocksToHtml.",
          },
          {
            name: "classes",
            type: "boolean",
            required: false,
            default: "true",
            description: "Render with the editor's presentational classes and the per-block holder → content scaffolding, so the output matches a read-only editor render. It is on by default here, because this component owns a wrapper and its job is to look like the editor. It needs @bloklabs/core/view.css imported to paint. Pass classes={false} for unstyled semantic markup.",
          },
          {
            name: "...divProps",
            type: "HTMLAttributes<HTMLDivElement>",
            required: false,
            description: "Any standard <div> attribute (className, id, style, data-*, aria-*, event handlers, …) is forwarded onto the single wrapper element.",
          },
        ],
        example: `import { BlokView } from '@bloklabs/react';
import { schema } from './schema';
import '@bloklabs/core/view.css'; // opt-in block-spacing baseline

export function Article({ saved }: { saved: OutputData }) {
  return (
    <BlokView
      data={saved}
      schema={schema.viewSchema}
      toolAttributes
      blockIds
      id="article-body"
      className="prose"
    />
  );
}`,
      },
      {
        name: "useBlokView(data, options?)",
        returnType: "ReactNode",
        description:
          "The wrapper-free form of BlokView. It returns a Fragment of the block elements with no extra <div>, for slots where a wrapper is invalid or unwanted: checkbox labels, table cells, headings. It is synchronous and effect-free (SSR-safe), memoized on the data reference and the individual option values.\n\nIt takes the same options as blocksToHtml, with two exceptions.\n\n- root is ignored, since emitting no wrapper is the hook's contract.\n- classes defaults to false here, while it defaults to true in <BlokView>, which owns a wrapper.\n\nIn Vue it comes from @bloklabs/vue/view and returns a function: use it as <component :is=\"content\" />, or call it in a render function.\n\nPassing root: true type-checks and silently does nothing. When you need view.css to paint, wrap the returned Fragment yourself in an element carrying data-blok-interface=\"view\".",
        example: `import { useBlokView } from '@bloklabs/react';

function RowLabel({ saved }: { saved: OutputData }) {
  const content = useBlokView(saved, { schema: schema.viewSchema });
  return <label>{content}</label>;
}`,
      },
    ],
  },
  {
    id: "embed-safety",
    badge: "Security",
    title: "Embedding any URL safely",
    description:
      "What Blok enforces when it frames a link, and the headers your app must send.",
    customType: "embed-safety",
  },
  {
    id: "dev-override-seam",
    badge: "Security",
    title: "Dev override seam",
    description:
      "A development seam every published entry ships with: how it works, why it's safe, and how to remove it from your bundle.",
    customType: "dev-override-seam",
  },
  {
    id: "accessibility",
    badge: "Guide",
    title: "Accessibility",
    description:
      "How Blok works with a keyboard and a screen reader, what you can change, and what is still missing.",
    customType: "accessibility",
  },
];

export interface SidebarSection {
  title: string;
  links: { id: string; label: string }[];
}

import { SIDEBAR_GROUPS, GROUP_TITLES_EN, MODULE_LABELS_EN } from './api-nav';

export const SIDEBAR_SECTIONS: SidebarSection[] = SIDEBAR_GROUPS.map((group) => ({
  title: GROUP_TITLES_EN[group.key],
  links: group.moduleIds.map((id) => ({ id, label: MODULE_LABELS_EN[id] })),
}));
