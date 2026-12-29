import { ConversionConfig, PasteConfig, ToolSanitizerConfig } from '../configs';
import { BlockToolData } from './block-tool-data';
import { BaseTool, BaseToolConstructable, BaseToolConstructorOptions } from './tool';
import { ToolConfig } from './tool-config';
import type { BlockToolDescription, ToolActionImpl } from './tool-description';
import { API, BlockAPI, ToolboxConfig, ToolboxConfigEntry } from '../index';
import { PasteEvent } from './paste-events';
import { MoveEvent } from './hook-events';
import { MenuConfig } from './menu-config';

/**
 * What an Up or Down arrow asks a block that draws rows of its own (a
 * database): pick its first or last row, move the pick, report whether it
 * still holds the pick an arrow made, or drop it.
 */
export type NavigationStep = 'enter-first' | 'enter-last' | 'next' | 'previous' | 'holds' | 'leave';

/**
 * What a Tool's `pickInsert` gets from the toolbox.
 *
 * @see BlockToolConstructable.pickInsert
 */
export interface ToolboxPickContext {
  /** The editor's API, for translations and the like. */
  api: API;
  /** The block input "/" was typed in. Anchor a picker to it. */
  anchor: HTMLElement;
  /** Aborts when the editor goes away, or the user leaves `search`. Settle the promise then. */
  signal: AbortSignal;
  /**
   * Lets the user type a search in the block, as with "/". The "/query" is
   * removed and an otherwise empty block shows `placeholder`. Each change of
   * the typed text reaches `onQuery`. The typed text is removed on a pick and
   * stays as the block's text on a cancel. Keys still go to the block, so
   * listen for the ones your picker needs. Missing when the block has no text
   * field: show your own search field then.
   */
  search?: (placeholder: string, onQuery: (query: string) => void) => void;
}

/**
 * Which block tools may be direct children of a container block.
 *
 * `deny` wins over `allow` for a tool named in both. Empty (or omitted) lists
 * read as "no restriction", so a Tool computing these at runtime cannot
 * accidentally lock its container down.
 *
 * @see BlockToolConstructable.childTools
 */
export interface ChildToolRestrictions {
  /**
   * Only these tool names may be direct children. Anything else is demoted on
   * insert (to `allow[0]`) and refused on move. Omit for "anything but `deny`".
   */
  allow?: string[];
  /** These tool names may never be direct children. */
  deny?: string[];
}

/**
 * Describe Block Tool object
 * @see {@link docs/tools.md}
 */
/** A button a block puts in the page header's row over the title, after "Add icon" and "Add cover". */
export interface PageHeaderAction {
  /** Stable name; the button carries it as `data-blok-page-header-action`. */
  name: string;
  label: string;
  /** Trusted SVG markup from the tool's own code. */
  icon?: string;
  onActivate(): void;
}

export interface BlockTool extends BaseTool {
  /**
   * Sanitizer rules description
   */
  sanitize?: ToolSanitizerConfig;

  /**
   * Process Tool's element in DOM and return raw data
   * @param {HTMLElement} block - element created by {@link BlockTool#render} function
   * @return {BlockToolData}
   */
  save(block: HTMLElement): BlockToolData;

  /**
   * Create Block's settings block
   */
  renderSettings?(): HTMLElement | MenuConfig;

  /**
   * Validate Block's data
   * @param {BlockToolData} blockData
   * @return {boolean}
   */
  validate?(blockData: BlockToolData): boolean;

  /**
   * Method that specified how to merge two Blocks with same type.
   * Called by backspace at the beginning of the Block
   * @param {BlockToolData} blockData
   */
  merge?(blockData: BlockToolData): void;

  /**
   * On paste callback. Fired when pasted content can be substituted by a Tool
   * @param {PasteEvent} event
   */
  onPaste?(event: PasteEvent): void;

  /**
   * Cleanup resources used by your tool here
   * Called when the blok is destroyed
   */
  destroy?(): void;

  /**
   * Lifecycle hooks
   */

  /**
   * Called after block content added to the page
   */
  rendered?(): void;

  /**
   * Called each time block content is updated
   */
  updated?(): void;

  /**
   * Called after block removed from the page but before instance is deleted
   * @param removal - `deleted` is true when a local edit deleted the block or
   *   an ancestor that takes it along (delete, cut, replace). It is false for
   *   undo/redo, a peer's change, `clear()`, `render()` and teardown.
   */
  removed?(removal?: { deleted: boolean }): void;

  /**
   * Called after block was moved
   */
  moved?(event: MoveEvent): void;

  /**
   * Returns how far the content at the hovered element is inset from the block's
   * edges. Used by the toolbar to sit closer to nested content (e.g., nested list items).
   *
   * Both insets are PHYSICAL, whatever the text direction. The toolbar reads the
   * one on the side its controls sit: `right` when they are on the right of the
   * content (the default in an RTL editor), `left` otherwise.
   *
   * @param hoveredElement - The element that is currently being hovered
   * @returns `left`: inset from the physical left edge in px; `right` (optional):
   *   inset from the physical right edge in px. Undefined if no offset applies.
   */
  getContentOffset?(hoveredElement: Element): { left: number; right?: number } | undefined;

  /**
   * Returns the element that the toolbar should vertically center on.
   * Used by tools whose editable area is deeply nested below non-editable UI
   * (e.g., a header bar), where the default contenteditable-descendant search
   * would position the toolbar too far down inside the block.
   *
   * Return undefined to use the default positioning logic.
   */
  getToolbarAnchorElement?(): HTMLElement | undefined;

  /**
   * Called when the user presses Enter on this block while it is selected and
   * it is the first selected block (Escape from its text, an arrow, a click).
   * Open the block's own editor here: a formula editor, a link or upload input.
   *
   * Return true when it acted. Blok then clears the selection. Return false,
   * or omit the method, to keep the default: the caret goes to the end of the
   * block's text, or a new empty line is added after a block with no text.
   *
   * @param event - the Enter keydown
   */
  onNavigationEnter?(event: KeyboardEvent): boolean;

  /**
   * Called when the user presses Cmd+Enter (Ctrl+Enter on Windows and Linux)
   * with this block selected: open a page, start a viewer. To-dos and toggles
   * do not need it: core flips every selected to-do and toggle. Cmd+Shift+Enter
   * calls it too, for "open in a new tab".
   *
   * Return true when it acted. A tool without it gets `onNavigationEnter`
   * instead, as before this hook existed, except in read-only: that hook
   * opens an editor, so there Cmd+Enter does nothing for such a tool.
   *
   * @param event - the keydown
   */
  onNavigationActivate?(event: KeyboardEvent): boolean;

  /**
   * Called when the user presses Escape with the caret in a block inside this
   * one, nearest container first. Return true to take the key, as a table does
   * to select the cell; otherwise the block with the caret is selected.
   *
   * @param event - the Escape keydown
   */
  onNavigationEscape?(event: KeyboardEvent): boolean;

  /**
   * Called when the user presses Space with only this block selected. Open
   * the block's full-screen view here, as an image viewer does. Return true
   * when it opened; otherwise Space does nothing.
   */
  onNavigationFullScreen?(): boolean;

  /**
   * Lets Up and Down walk into rows the block draws itself, as a database's
   * rows. Blok selects no block while a row is picked: the tool shows the pick.
   *
   * - `enter-last`: Up from the block below. `enter-first`: Down with only
   *   this block selected. Pick that row and return true, or return false to
   *   be selected as a block, as without this method.
   * - `next`, `previous`: move the pick one row. Return false at the last or
   *   first row; Blok then drops the pick and selects the block after this
   *   one, or this block.
   * - `holds`: whether the pick an arrow made is still the tool's selection.
   *   Return false once a click, Escape or a delete ended it.
   * - `leave`: drop the pick.
   *
   * @param move - what the arrow asks
   */
  onNavigationStep?(move: NavigationStep): boolean;

  /**
   * Called when read-only mode is toggled without re-rendering the block.
   * Implementations should update the DOM in place: toggle contentEditable,
   * bind/unbind event listeners, show/hide interactive elements, etc.
   *
   * Optional — tools without this method trigger a full save/clear/render
   * fallback when read-only mode is toggled.
   */
  setReadOnly?(state: boolean): void;

  /**
   * Buttons for the page header's row over the title. Asked only of the
   * page's first block, when `pageTitle` is on, each time the pointer or
   * focus enters the header. Return [] for none.
   */
  pageHeaderActions?(): PageHeaderAction[];

  /**
   * Asked when the user deletes the block: the block menu's Delete (after the
   * menu closes), or Backspace/Delete on a selection that holds it. One answer
   * covers the whole selection. Answer `false` to keep the block, still
   * selected. A throw or a rejection deletes it. Other deletes do not ask:
   * cut, the block menu's Delete on a selection of several blocks, the API
   * and redo. Typing over a selection that holds the block does nothing, and
   * a paste lands after it instead of replacing it.
   * @param blockIds - the top blocks the delete removes, this one among
   *   them, so one question can describe the whole selection
   */
  confirmDelete?(blockIds: string[]): boolean | Promise<boolean>;

  /**
   * Ids of blocks under this one that are its content, such as a database's
   * rows. When it returns any, the block menu's Duplicate offers "Duplicate
   * without content" (Cmd/Ctrl+Shift+D on the selected block), which copies
   * the block without them and without the blocks under them. Cmd/Ctrl+Shift+D
   * works on any block whose tool has this method, even when it returns none.
   */
  contentBlockIds?(): string[];

  /**
   * True when this block and every block under it must act read-only while
   * the editor stays editable, for example a database whose host denies
   * editing. The block menu then shows its read-only items, and the toolbar over
   * selected text only the inline tools with `isReadOnlySupported`. A selection
   * delete, drag, drop, Cmd+D, keyboard move, Tab, Backspace or Delete never
   * moves, removes or merges these blocks or puts a block under them. Undo
   * and redo steps that would write them wait until they open again. Agent
   * writes to them fail with `PRECONDITION_FAILED`. Direct `api.blocks` calls
   * still write.
   *
   * Asked on each gesture, so it may change at any time. A throw counts as true.
   */
  isReadOnly?(): boolean;

  /**
   * True when only this block's own data is frozen: its children stay open.
   * For example a database whose host denies editing its structure, while
   * its rows stay editable. Agent writes to this block's data or type fail
   * with `PRECONDITION_FAILED`; inserts under it still work. Direct
   * `api.blocks` calls still write. A throw counts as true.
   */
  isDataReadOnly?(): boolean;

  /**
   * True while the user has locked this block, like a locked database. Its
   * block menu then leaves out Duplicate, Move to and Delete; Copy link and
   * the tool's own items stay. Asked each time the menu opens, and again
   * after a menu switch runs: a change rebuilds the open menu. While it is
   * selected, Backspace, Delete, Cmd+D and Cmd+Shift+D do nothing, and a
   * drag from its handle offers no drop. A cut still removes it. A throw
   * counts as true.
   */
  isLocked?(): boolean;
}

/**
 * The kind of host-uploaded asset a media tool stores at `data.url`.
 *
 * A tool that declares a static `assetKind` advertises that every instance
 * keeps its canonical asset URL at `data.url`, letting consumers enumerate the
 * media-bearing tool set (via `api.tools.getBlockTools()`) and reconcile a saved
 * document against a CDN — e.g. to garbage-collect orphaned uploads — without
 * hardcoding each tool's data shape.
 */
export type AssetKind = 'image' | 'video' | 'audio' | 'file';

/**
 * Where a Block instance came from — the create-vs-restore signal on the Tool
 * contract.
 *
 * A container Tool that seeds default children (a `column_list` that starts with
 * two columns, a layout block that starts with a heading) can only do that once,
 * at creation. Every other time the Tool is constructed the document already
 * says what its children are — and during a restore those children commonly land
 * a tick AFTER `rendered()` runs, so an empty `api.blocks.getChildren()` there is
 * transient. Seeding on that empty read fabricates phantom children beside the
 * real ones.
 *
 * CREATION origins — the author just made this block, so seeding is correct:
 * - `user`    — a direct editing gesture: Enter, the plus button, the slash /
 *               plus toolbox, block settings, a markdown shortcut
 * - `api`     — a programmatic `blocks.insert` / `insertMany` / `insertInsideParent`
 * - `convert` — a turn-into that replaces an existing block with another Tool
 *
 * RESTORE origins — the block is being re-materialised, so whatever children the
 * document holds are authoritative and the Tool must never seed:
 * - `load`   — a document render (`blocks.render`, the editor's initial content)
 * - `replay` — an undo/redo replay or a remote collaborative update
 * - `paste`  — pasted content that brings its own children
 * - `probe`  — an OFF-TREE instance built only to read a Tool's default data
 *              (`blocks.composeBlockData`). It is never inserted into the
 *              document, yet it still runs `render()` and `rendered()`, so it
 *              must not touch the block tree at all. `destroy()` follows, and
 *              `removed()` does not.
 */
export type BlockOrigin = 'user' | 'api' | 'convert' | 'load' | 'replay' | 'paste' | 'probe';

/**
 * Describe constructor parameters
 */
export interface BlockToolConstructorOptions<D extends object = any, C extends object = any> extends BaseToolConstructorOptions<C> {
  data: BlockToolData<D>;
  block: BlockAPI;
  readOnly: boolean;

  /**
   * Why this Block instance is being constructed — see {@link BlockOrigin}.
   *
   * Blok always supplies it. It is optional only so a host can hand-build the
   * options object in a unit test; treat an absent value as `'api'`, the same
   * default Blok applies, so an un-updated caller is never mistaken for a user
   * gesture.
   */
  readonly origin?: BlockOrigin;

  /**
   * Set only with `origin: 'replay'`: who rebuilt the block. `'history'` is
   * this client's own undo or redo; `'remote'` is a peer's change arriving.
   * A side effect that only the acting client should run (a network fetch,
   * a derived write) belongs to `'history'`.
   */
  readonly replaySource?: 'history' | 'remote';
}

export interface BlockToolConstructable extends BaseToolConstructable {
  /**
   * Tool's Toolbox settings
   */
  toolbox?: ToolboxConfig;

  /**
   * Paste substitutions configuration
   */
  pasteConfig?: PasteConfig | false;

  /**
   * Rules that specified how this Tool can be converted into/from another Tool
   */
  conversionConfig?: ConversionConfig;

  /**
   * Is Tool supports read-only mode, this property should return true
   */
  isReadOnlySupported?: boolean;

  /**
   * Set to true when the Tool exclusively manages its own child blocks — its
   * `contentIds` are the Tool's own machinery (a table's cell blocks, a
   * column_list's columns), not blocks the user put there.
   *
   * Core then refuses to nest an outside block into it via a user gesture such
   * as Tab-indent, which would otherwise create a rogue child that the Tool
   * renders wherever its children go. Leave unset for Tools whose children are
   * plain user content (toggle, callout, a nestable paragraph).
   */
  ownsChildren?: boolean;

  /**
   * Which block tools may be DIRECT children of this Tool's block. Declare it
   * and core enforces the rule for you, at every entry point:
   *
   * - **Insert** — a disallowed tool is DEMOTED, never refused (an Enter
   *   keypress must always produce a block). The demotion target is the first
   *   entry of `allow`, so `allow: ['segment-item']` makes "Enter at the end of
   *   a segment" produce another segment instead of a stray paragraph. With only
   *   a `deny` list the target is the editor's `defaultBlock`.
   * - **Move** — a drag or keyboard reorder that would carry a disallowed block
   *   across the container boundary is refused.
   * - **Toolbox** — disallowed tools are hidden while the caret is in a child.
   *
   * `deny` wins over `allow` for a tool named in both; empty lists read as "no
   * restriction". Leaving this unset accepts any child.
   *
   * This is the selective, insert-aware counterpart to {@link ownsChildren},
   * which is all-or-nothing and clamps moves only. Without it a container Tool
   * has to defend itself downstream — filtering `child.name` in render, keeping
   * its CSS robust against a foreign child, migrating strays out of stored
   * documents.
   *
   * @example
   * class Segments {
   *   static get childTools() {
   *     return { allow: ['segment-item'] };
   *   }
   * }
   */
  childTools?: ChildToolRestrictions;

  /**
   * Set to false when this Tool's block never has children — for example a
   * page block, whose body lives in another document, so a child stored under
   * it would be dropped by every export.
   *
   * Core then refuses every way to nest a block in it: Tab is a no-op, an
   * insert or `moveTo` with it as the parent throws `BlockPlacementError`,
   * `setBlockParent` onto it does nothing, a reorder that would carry a block
   * in is refused, and a drop never nests under it.
   *
   * `childTools` cannot express this: an empty `allow` list means "no
   * restriction". Leave unset (or true) for any block that may hold children.
   */
  acceptsChildren?: boolean;

  /**
   * Set false when a click on the block's box never selects it (a table, a
   * database). By default a click on the box off the text line selects the
   * block, as in Notion. A click on the text, a link, a button, a field, a
   * focusable part (`tabindex` or an ARIA widget role) or a part marked
   * `data-blok-own-click` does its own thing and selects nothing.
   */
  clickSelects?: boolean;

  /**
   * The data fields that hold inline rich text, such as `['text']`. Blok
   * saves them as segment arrays and reads either shape on input. Fields not listed stay as the tool stores them, in both
   * directions. The sanitize config does not count: list every field here.
   */
  richTextFields?: string[];

  /**
   * Set to true when a copy of this Tool's block rebuilds its children from
   * its own data — a table's `content` names its cell blocks, and the copy
   * duplicates them when it renders.
   *
   * Duplicate and Alt-drag then copy only the block and leave its descendants
   * to the Tool, so they are not copied twice. Leave unset when the children
   * are not named in the data (toggle, column_list, database rows): declaring
   * it there loses them from every copy.
   */
  copiesOwnChildren?: boolean;

  /**
   * For a block that stands for something living elsewhere, like a page.
   * Copy carries this link for other apps, and a pasted copy becomes it. A
   * cut still moves the block, once. A page block is the exception: in the
   * document where its page is already live, paste, Duplicate and Alt-drag
   * make another block for the same page. Return null when there is nothing to link to.
   *
   * Core inserts the link as a default block (a paragraph holding
   * `<a href="url">text</a>`), and the block menu's "Copy link" copies `url`.
   * Return an absolute `url`: a copy may be pasted into another app.
   *
   * @param data - the block's saved data
   * @param config - the Tool's config
   */
  copyAsLink?(data: BlockToolData, config: ToolConfig): { url: string; text: string } | null;

  /**
   * The html a copy of this Tool's block writes to the clipboard for other
   * apps, and for a paste where only text/html survives. Without it, core
   * copies the rendered block, with every button and label in it.
   *
   * Return '' to write nothing, or null to copy the rendered block. Core
   * cleans the html with the copy sanitizer, so only text tags, links,
   * images, lists and tables survive. A `copyAsLink` link wins over it.
   *
   * @param data - the block's saved data
   * @param config - the Tool's config
   */
  clipboardHtml?(data: BlockToolData, config: ToolConfig): string | null;

  /**
   * The data Duplicate and Alt-drag insert for this Tool's block, instead of
   * a copy or the `copyAsLink` link. Return null to fall back. Copy and
   * paste never call it.
   *
   * @param data - the block's saved data
   * @param config - the Tool's config
   */
  duplicateData?(data: BlockToolData, config: ToolConfig): BlockToolData | null;

  /**
   * The data a block picked from the toolbox starts with, for data only the
   * host can give, like a page id from a backend. The toolbox waits for it
   * and shows the item as busy, then inserts the block. A rejection inserts
   * nothing. Other inserts never call it.
   *
   * @param config - the Tool's config
   * @param data - the picked toolbox entry's `data`, or the data passed to
   *   `blocks.create`. Lets one Tool's entries prepare different things.
   */
  prepareInsert?(config: ToolConfig, data?: BlockToolData): Promise<BlockToolData>;

  /**
   * Asks the user for the data a block picked from the toolbox needs, like
   * the page a link points to. The toolbox closes its menu and waits; the
   * answer is inserted where "/" was typed. A rejection inserts nothing and
   * puts the caret back. Only the toolbox calls it: `blocks.insert` and agents
   * pass their data as is.
   *
   * @param config - the Tool's config
   * @param context - where to show the question, and when to give up
   * @param data - the picked toolbox entry's `data`
   */
  pickInsert?(config: ToolConfig, context: ToolboxPickContext, data?: BlockToolData): Promise<BlockToolData>;

  /**
   * Drops toolbox entries this config does not support, e.g. an entry that
   * needs a host hook the host has not opted into. Gets the entries after the
   * user's `toolbox` override; returns the ones to show.
   *
   * @param entries - the Tool's toolbox entries
   * @param config - the Tool's config
   */
  filterToolbox?(entries: ToolboxConfigEntry[], config: ToolConfig): ToolboxConfigEntry[];

  /**
   * How this Tool's block menu is laid out. Every menu is headed by the
   * block's kind and starts with Turn into, then the Tool's own items.
   * `titled` is kept for older Tools and changes nothing.
   * `rows` names the Tool's own first-group items (by `name`), in order. The
   * rest of that group goes under "More options". Without `rows`, every item
   * is a first-group item. Past five first-group items, Turn into and Color
   * counted, the rest go under "More options" too.
   * `trash` reads Delete as "Move to Trash", for a block that stands for
   * something the host keeps, like a page.
   * `trashToast: false` leaves out the "Moved to Trash" toast a trash delete shows.
   * `lead` names the Tool's own items (by `name`) that come before Turn into.
   * `titleKey` is the i18n key of the menu's heading, for a Tool whose
   * toolbox entries do not name its blocks (they name creation choices).
   * `class` is added to the menu's popover, for the Tool's stylesheet.
   * `minWidth` (a CSS length) is a floor: the menu takes Blok's width for it
   * in the editor's language, or `minWidth` when that is wider.
   */
  blockMenu?: { titled?: boolean; trash?: boolean; trashToast?: boolean; lead?: string[]; rows?: string[]; titleKey?: string; class?: string; minWidth?: string };

  /**
   * Set to true when Enter on this container's empty LAST child must create the
   * new line INSIDE the container instead of leaving it.
   *
   * By default Blok treats an empty trailing line as the author's way out of a
   * container: with siblings present that line is outdented to the container's
   * own parent, and as a sole child a fresh block is inserted after the whole
   * container (Notion's callout behaviour). A layout container — a column, a
   * card, a `steps` block whose children ARE its steps — wants the opposite: the
   * new line belongs to it, and escaping strands content beside the container.
   *
   * This is per-tool POLICY and cannot be derived from the DOM: a callout
   * renders the very same `data-blok-nested-blocks` slot as a column, yet
   * deliberately lets Enter leave. Declare it and the same rule Blok's own
   * `column` / `column_list` / `toggle` follow applies to your Tool — no
   * editor-global `config.onEnter` workaround re-deriving containment.
   *
   * Core also reads it for the symmetric "remove one indent level" gesture
   * (Enter/Backspace on a block nested under a PLAIN parent): a Tool that keeps
   * its children is a container, never a plain structural parent, so its
   * children never stepwise-outdent out of it.
   */
  keepsChildrenOnEnter?: boolean;

  /**
   * Set to true when deleting this Tool's block must delete its whole subtree.
   *
   * By default Blok keeps a deleted container's body: its children move up one
   * level into the container's slot (a toggle, a callout). A container whose
   * children only make sense inside it — a column, a tab, a database and its
   * rows — declares this so its children are removed with it instead of
   * leaking out. A block that sits directly in a column always takes its
   * children, whatever it declares.
   */
  deletesChildren?: boolean;

  /**
   * Data fields that make one block of this Tool delete its subtree, as if the
   * Tool set `deletesChildren`. Every field must equal the block's data.
   *
   * Use it when only some blocks of a Tool own their children: the header sets
   * `{ isToggleable: true }`, so a toggle heading takes its children with it
   * and a plain heading lifts them (except in a column).
   */
  deletesChildrenWhen?: Record<string, unknown>;

  /**
   * Set to true when the block is a pure layout piece, like a column or a tab.
   *
   * A layout block never gets the hover toolbar (no drag handle, no block
   * menu) and is never a selection unit: only the blocks inside it are. Blocks
   * inside it take no depth indent, since the layout positions them.
   */
  isLayout?: boolean;

  /**
   * Set to true when the block is not page content, like a comment thread on
   * a database row. It still lives in the block tree and is saved.
   *
   * Core hides its holder and marks it `data-blok-annotation`. Keyboard moves,
   * select-all, copy, Duplicate, find and the table of contents skip it and
   * everything under it. The HTML view and the exports skip the built-in
   * annotation types.
   */
  isAnnotation?: boolean;

  /**
   * Declares that this Tool stores a host-uploaded asset URL at `data.url`.
   *
   * Set it on media tools (image, video, audio, file) so consumers can discover
   * the media-bearing tool set at runtime — `api.tools.getBlockTools().filter(t => t.assetKind)`
   * — and diff a saved document's `data.url`s against a CDN to clean up orphaned
   * uploads, instead of hardcoding each tool's data shape. Leave unset for tools
   * that hold no uploaded asset.
   */
  assetKind?: AssetKind;

  /**
   * CSS radius of the rounded frame this Tool draws at its outer edge, for
   * example `'var(--blok-radius-block)'`.
   *
   * Core writes it on the block's content wrapper as `--blok-radius-frame`, for
   * the Tool's own styles to read. A content wrapper does not inherit its
   * parent's value, so nested blocks keep their own.
   *
   * While the frame spans the column, mark the Tool's root with
   * `data-blok-frame-spans` (`DATA_ATTR.frameSpans`). The selection plate then
   * shares the frame's centre: its corner is this radius plus the gap between
   * plate and frame. Without the mark the plate's corner is 4px.
   *
   * @example
   * class Card {
   *   static get frameRadius() {
   *     return 'var(--blok-radius-block)';
   *   }
   * }
   */
  frameRadius?: string;

  /**
   * Per-tool data-migration hook (a STATIC method on the Tool class). Upgrades a
   * stored block's `data` from a legacy shape the Tool once wrote into the shape
   * it reads today.
   *
   * Blok runs it at load — while composing each stored block, before the Tool is
   * constructed — for the legacy shapes core's global migration cannot know
   * about (a columns layout, a custom media envelope). It must be a pure
   * function of `data`: return the upgraded data, or the input unchanged when it
   * is already current (so it stays safe to run on every load and idempotent
   * across repeated runs). A hook that throws is caught and the block loads with
   * its stored data instead of failing the whole document.
   * @param data - the stored block data (any shape the Tool has ever written)
   * @returns the data in the Tool's current shape
   */
  upgradeData?(data: BlockToolData): BlockToolData;

  /** Pure and synchronous; config may only narrow the schema. */
  describe?(config: ToolConfig): BlockToolDescription;

  /** Handlers keyed by declared action name. Host tools are browser-only in v1. */
  actionHandlers?: { readonly [actionName: string]: ToolActionImpl };

  /**
   * @constructor
   *
   * @param {BlockToolConstructorOptions} config - constructor parameters
   *
   * @return {BlockTool}
   */
  new(config: BlockToolConstructorOptions): BlockTool;
}
