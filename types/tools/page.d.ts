import { ConversionConfig, SanitizerConfig } from '../configs';
import { BlockTool, BlockToolConstructorOptions } from './block-tool';
import { BlockToolData } from './block-tool-data';
import { OutputBlockData, OutputData } from '../data-formats/output-data';
import { PropertyDefinition, PropertyValue } from './database';
import { DatabaseCommentData } from './database-comment';
import { ToolboxConfig, ToolboxConfigEntry } from './tool-settings';

/** What `create` may answer: the id the host gave the page, or nothing to keep Blok's. */
export type PageCreateResult = void | { pageId: string };

/**
 * A page's icon: an emoji, or an image at a URL.
 */
export type PageIcon = { type: 'emoji'; value: string } | { type: 'image'; url: string };

/**
 * A page's cover, drawn above the title: an image at a URL, or one of Blok's
 * built-in gallery covers by id. `position` is the image's vertical position
 * in percent, a whole number from 0 (top) to 100 (bottom). Absent: 50.
 * An unknown gallery id draws a plain fill.
 */
export type PageCover =
  | { type: 'image'; url: string; position?: number }
  | { type: 'gallery'; id: string; position?: number };

/** Legacy input metadata, ignored by the page tool. */
export interface PageCache {
  title?: string;
  icon?: PageIcon;
}

/** Page pointer data. New saves contain only `pageId`. */
export interface PageData extends BlockToolData {
  /** Id of the page this block points at. Blok mints it for a new page. */
  pageId: string;
  /** Block text color preset name, e.g. `'red'`. Set from the block menu's Color. */
  textColor?: string;
  /** Block background color preset name. Set from the block menu's Color. */
  backgroundColor?: string;
  /**
   * `'database'`: the page holds a full-page database. The link shows the
   * table glyph while the page has no icon. Set by the "Database - Full page"
   * toolbox entry.
   */
  kind?: 'database';
  /**
   * Set when the page went to Trash. With the server option
   * `CollabRestoreTrashesPages`, a version restore sets it on a sub-page
   * created after the restored point, instead of deleting the block, so the
   * page's own document is kept. The block keeps its place, or goes to the
   * end of the document when the same restore removes its parent. The page
   * tool keeps the field but does not hide the block.
   */
  trashed?: PageTrashed;
  /** @deprecated Written only by pre-release builds; ignored on input and never saved. */
  cache?: PageCache;
}

/** When, by whom and from where a page went to Trash. */
export interface PageTrashed {
  /** Time it went to Trash, in ms since the epoch. */
  at: number;
  /** Id of the user who sent it there. `null` when the server had no user. */
  by: string | null;
  /** Id of the block it sat under. `null` at the top level of the document. */
  formerParentId: string | null;
  /** Its position among that parent's children, from 0. */
  formerIndex: number;
}

/** Authorized metadata from the host. Missing fields mean the page has none. */
export interface PageInfo {
  title?: string;
  icon?: PageIcon;
  /** `'none'`: this user may not see the page. The block shows “No access”. */
  access?: 'none';
  /**
   * Titles of the pages above this one, top first, e.g. `['Home', 'Plans']`.
   * The hover preview shows them as a path above the title. Never saved.
   */
  path?: string[];
  /**
   * Publication state. `'draft'` shows a small "Draft" badge after the title
   * (`data-blok-page-status="draft"` on the link). `'published'` or no value
   * shows nothing. A denied or missing page never shows it. Never saved.
   */
  status?: 'draft' | 'published';
  /**
   * `true` when the page has no content. Its default icon is then the bare
   * sheet; a page with content shows the sheet with two lines. Never saved.
   */
  empty?: boolean;
}

/** A page the host offers for an inline reference. */
export interface PageSearchResult {
  pageId: string;
  title?: string;
  icon?: PageIcon;
  access?: 'none';
  /**
   * Titles of the pages above this one, top first, e.g. `['Home', 'Plans']`.
   * The page picker shows them under the title. When `resolve` is set, its
   * `path` wins.
   */
  path?: string[];
  /**
   * `'draft'` shows the "Draft" badge on the picker row. When `resolve` is
   * set, its `status` wins.
   */
  status?: 'draft' | 'published';
  /**
   * True when the page has pages under it. The breadcrumb navigator shows a
   * "›" on the row and opens `children(pageId)` beside it on hover.
   */
  hasChildren?: boolean;
  /**
   * A database page's views. The breadcrumb navigator gives the row a "›" and
   * lists them under "Views"; a click calls `open` with that `viewId`.
   */
  views?: readonly PageView[];
}

/** One view of a database page. */
export interface PageView {
  viewId: string;
  /** The view's name, e.g. "Table". */
  name?: string;
  /** A database view type, e.g. `'table'`, `'board'`, `'calendar'`: picks the row's icon. */
  type?: string;
}

/** What `PageConfig.create` gets. */
export interface PageCreateInit {
  /** The id Blok minted for the page. */
  pageId: string;
  /** The page's starting content. */
  document?: OutputData;
  /** The page's title: the "@" menu's typed text, the database's title from "Turn into page", or the block's text from Turn into. */
  title?: string;
  /** The page to put it under. Missing means the page this editor shows. */
  parentId?: string;
  /** Set when a database row becomes this page. */
  row?: PageRow;
}

/** One comment of a row, as Blok saves it. */
export interface PageRowComment {
  id: string;
  data: DatabaseCommentData;
}

/**
 * What a database row held beside its title and body, when it becomes a page.
 *
 * It comes from the user's browser. Check on your server that this user may
 * read the row and write the page. Take a comment's author and dates from your
 * own copy of the row, never from here: they can be forged.
 */
export interface PageRow {
  /**
   * One key for one move. Blok calls `create` once for each move. If you send
   * your request again after a lost connection, use this key so that it makes
   * no second page and no second set of comments.
   */
  moveId: string;
  databaseId: string;
  rowId: string;
  /** Every property of the database, in its order, with the row's stored value, or `null`. A computed one has no stored value. */
  properties: Array<PropertyDefinition & { value: PropertyValue }>;
  /**
   * The comment threads in the document, open and resolved. Comments that your
   * own `comments` hook keeps are not here: move them by `databaseId` and `rowId`.
   */
  comments: Array<PageRowComment & { replies: PageRowComment[] }>;
}

/**
 * Page Tool's configuration. The host owns pages; Blok only links to them.
 */
export interface PageConfig {
  /**
   * Offers "Database - Full page" in the toolbox. Default false. Turn it on
   * only when `create` stores `document` as the new page's content and the
   * `database` tool is registered.
   *
   * It also offers "Turn into page" in an inline database's block menu: the
   * database, its rows and their bodies go to a new page made by `create`
   * (with `title` and `document`), and a link takes its place. With
   * `loadDocument`, a database page link offers "Turn into inline database",
   * the reverse. Both undo as one step here. The page's document is left as
   * it is, so undo can bring the link back.
   *
   * When only the database's title changed before `create` answered, `rename`
   * gets the newer title and the link goes in. After any other change, while
   * a cell is still being edited, or without `rename`, the database stays, the
   * user sees that it was not converted, and `discard` gets the page.
   *
   * A board card, or a table row by its grip, dragged out of a database on the
   * page, onto the page around it, becomes a page there the same way: `create` gets the row's title and
   * body as `document`, a link takes the drop slot, and the row leaves the
   * database in one undo step. A finger that drags a card has to rest clearly outside
   * the database first. `cardsToPages: false` turns only this off.
   *
   * A row with comments stays, unless `keepsRowComments` is on. So does one
   * that changed before `create` answered; `discard` then gets the page.
   * Listen to `database:rowNotMoved` to tell the user why. When only the title changed,
   * `rename` gets the newer one.
   *
   * With `createFromMention` and `search` too, a database row menu's "Move to"
   * also lists the pages `search` finds. Picking one sends the row's body to
   * `create` (with `title`, `document` and `parentId`: the picked page) and,
   * once that succeeded, removes the row as one undo step here. Undo leaves
   * the new page as it is.
   *
   * Both ways give `create` the row's properties and comments as `row`. The
   * page shows none of them by itself, so store what you want to keep.
   */
  databasePages?: boolean;
  /**
   * Set to `false` to keep board cards and table rows in their database while the rest of
   * `databasePages` stays on. Default true. It does nothing without
   * `databasePages`.
   */
  cardsToPages?: boolean;
  /**
   * A promise that `create` stores `row.comments` with the page, and moves the
   * comments your own `comments` hook keeps for the row. Default false. When it
   * cannot keep them once, `create` must throw: the row then stays.
   *
   * Without it, a row with comments cannot be dragged onto the page, and
   * "Move to" asks the user first.
   */
  keepsRowComments?: boolean;
  /**
   * Offers "Page" in Turn into, on one block with text. Default false. Turn it
   * on only when `create` stores `title` and `document`.
   *
   * The block's text, without formatting, is the title. The blocks inside it
   * are the content, with the same ids. The first line of a callout is its
   * title. A link takes the block's place as one undo step here; undo leaves
   * the new page as it is.
   *
   * When `create` throws, nothing changes. When only the text changed before
   * `create` answered, `rename` gets the newer text and the link goes in.
   * After any other change, or without `rename`, the block stays, the user
   * sees that it was not converted, and `discard` gets the page.
   */
  turnIntoPage?: boolean;
  /**
   * Offers a "New page" section in the "@" menu: a sub-page of the current
   * page, or a page under one the user picks. Default false. Turn it on only
   * when `create` stores `title` and `parentId`. The new page is mentioned,
   * not opened. With `databasePages`, a database row can also move to a page
   * (see `databasePages`).
   */
  createFromMention?: boolean;
  /**
   * Searches visible pages for an inline reference. The "@" menu asks with
   * `''` as soon as "@" is typed: answer with recent pages.
   *
   * The Link field uses it too when `href` is also set. It lists the pages
   * in a "Pages" section and links the selected text to `href(pageId)` as an
   * ordinary link. It asks with `''` on open, then with the typed text.
   */
  search?(query: string): Promise<readonly PageSearchResult[]>;
  /**
   * The pages directly under a page, for the database row menu's "Move to"
   * picker. `null` asks for the top-level pages. With it, the picker shows a
   * "Workspace" section: the top-level pages as a tree, each row opening its
   * children under it. Filter results by the current user, as for `search`.
   */
  children?(pageId: string | null): Promise<readonly PageSearchResult[]>;
  /**
   * The pages from the top down to the page this editor shows, that page
   * last. The Breadcrumb block draws them, and is offered only with this.
   * Called again when `subscribe` reports a change to one of them.
   */
  trail?(): readonly PageSearchResult[] | Promise<readonly PageSearchResult[]>;
  /**
   * The page's URL. Used for the link, middle click and Cmd/Ctrl click.
   * Without it the link has no href. Unsafe schemes (`javascript:` and the like) are dropped.
   */
  href?(pageId: string): string;
  /**
   * The reverse of `href`: the page a pasted URL points at, or `null` when it
   * is not a page link. Gets an absolute URL. With it, pasting a page link
   * offers "Mention", which inserts an inline reference to the page.
   */
  pageIdFromHref?(href: string): string | null | undefined;
  /**
   * Opens the page on a plain left click, or on Enter when the block is selected.
   * Without it the link navigates to `href`. Also called once after the user
   * inserts a new page from the toolbox and `create` succeeds.
   */
  open?(pageId: string, ctx: { event?: MouseEvent | KeyboardEvent; viewId?: string }): void;
  /**
   * Authorized metadata, asked on render and on each `subscribe` change.
   * `null` means missing; `undefined` means unresolved; `access: 'none'` means denied.
   * Old metadata is hidden while a new access check is pending. Metadata is never saved.
   * Paste asks it too: a pasted page id stays a mention or page link only when
   * the page is already in the document or `resolve` grants it. Otherwise it
   * pastes as text.
   */
  resolve?(pageId: string): PageInfo | null | undefined | Promise<PageInfo | null | undefined>;
  /**
   * Hears about metadata and access changes, including in the same tab.
   * Call `onChange` to recheck access. Return a function that stops it when
   * the block goes away or points at another page.
   */
  subscribe?(pageId: string, onChange: () => void): (() => void) | void;
  /**
   * Makes the page for a new page block. Called once per new page, with an id
   * Blok minted. Never called on load, undo, redo or a collaborator's change.
   *
   * From the toolbox, Blok waits for it and shows the item as busy, then
   * inserts the block. Return `{ pageId }` to use your backend's id instead of
   * Blok's. If it throws, no block is inserted; show the error yourself.
   *
   * From `blocks.insert('page')` without a `pageId`, the block is inserted
   * first, so it keeps Blok's id and a returned id is ignored with a warning.
   * Pass your own `pageId` to `insert` instead. While it runs, the block shows
   * a busy "creating" state (`data-blok-page-state="creating"`,
   * `aria-busy="true"`). If it throws, the block shows "Page not found" until
   * `resolve` finds the page.
   *
   * `document`, when present, is the page's starting content. Store it as the
   * page's document. The "Database - Full page" entry sends one database block
   * with `fullPage: true`; open the page to let it finish seeding.
   *
   * From the "@" menu (with `createFromMention`), `title` is the typed text
   * and `parentId` the page the user chose. No `parentId` means the page
   * this editor shows.
   *
   * From a database row's "Move to" (with `databasePages` and
   * `createFromMention`), `title` is the row's title, `document` its body and
   * `parentId` the page the user picked.
   */
  create?(init: PageCreateInit): PageCreateResult | Promise<PageCreateResult>;
  /**
   * Saves a new title. Called by the block menu's Rename and Cmd/Ctrl+Shift+R
   * on the selected block. Without it, Rename is not offered. Blok shows the
   * new title at once, then asks `resolve` again; a rejection brings back the
   * host's title.
   */
  rename?(pageId: string, title: string): void | Promise<void>;
  /**
   * Gets a page that `create` made from a block here (`turnIntoPage`), a
   * database ("Turn into page" with `databasePages`) or a board card, when no
   * link to it could be put in: the block was changed or deleted meanwhile. Nothing here points
   * at the page, and its content is still in this document, so delete it.
   * Not called when `create` throws, or on undo.
   */
  discard?(pageId: string): void | Promise<void>;
  /**
   * Saves a new icon picked in the block menu's Edit icon. `null` removes it.
   * Without it, Edit icon is not offered. Settles like `rename`.
   */
  setIcon?(pageId: string, icon: PageIcon | null): void | Promise<void>;
  /**
   * Opens the page in a side panel. Called by the block menu's
   * "Open in side peek" and by Alt+click on the block. Without it, the item
   * is not offered and Alt+click keeps the browser's meaning.
   */
  peek?(pageId: string, ctx: { event?: MouseEvent }): void;
  /**
   * The page's opening blocks, asked for when a hover on the block starts.
   * The hover preview shows the first few as small lines of text under the
   * title, like Notion. Without it the preview shows only icon, path and title.
   */
  preview?(pageId: string): OutputBlockData[] | null | undefined | Promise<OutputBlockData[] | null | undefined>;
  /**
   * The page's own document: its blocks, title and icon. With `saveDocument`,
   * the editor's agent (`editor.agent`, Ask AI) can read and edit a sub-page,
   * and `page.rename` / `page.setIcon` work without `rename` / `setIcon`,
   * and a block dragged onto the page block, a Link to page block or a
   * breadcrumb crumb moves to the end of that page's document, as in Notion.
   * Such a drop never writes the page `trail` ends with: this editor's page.
   * A Link to page takes the drop only when its config also has `trail`.
   * Return `null` when the page is missing.
   */
  loadDocument?(pageId: string): OutputData | null | Promise<OutputData | null>;
  /**
   * Asked before "Turn into inline database" reads the page's document and
   * moves its database, rows and row bodies into this document. Answer `true`
   * to allow it. Any other answer, or an error, changes nothing and skips
   * `loadDocument`. A link's page id is block data any collaborator can set,
   * so use it to refuse a page that people with access to this document must
   * not see. Without it, any page `loadDocument` returns a full-page database for
   * can move in.
   *
   * Also asked when a block is dropped onto the page block, a Link to page or a crumb, before
   * the page's document is read and written. Any answer but `true` moves nothing.
   */
  canMoveInto?(pageId: string): boolean | Promise<boolean>;
  /**
   * Saves the page's document after an agent changed it. Called once per
   * agent batch that changed something. A rejection fails that batch.
   * A block dropped onto the page is saved here too; it leaves this document
   * only after the save resolves. Undo saves the page without it before it
   * comes back here, and redo saves it in again; when that save fails, this
   * document stays as it is.
   */
  saveDocument?(pageId: string, data: OutputData): void | Promise<void>;
}

/**
 * Page Tool constructor options
 */
export type PageConstructorOptions = BlockToolConstructorOptions<PageData, PageConfig>;

/**
 * Page Tool for the Blok Editor.
 * A one-line link to another page, like Notion's sub-page block.
 */
export declare class Page implements BlockTool {
  /**
   * Tool's Toolbox settings
   */
  static toolbox?: ToolboxConfig;

  /**
   * Is Tool supports read-only mode
   */
  static isReadOnlySupported?: boolean;

  /** Page ID uses plain-text sanitization. */
  static sanitize?: SanitizerConfig;

  /** Exports a neutral label, never a title. */
  static conversionConfig?: ConversionConfig;

  /**
   * Always false: the page body lives in another document, so nothing nests under the block
   */
  static acceptsChildren?: boolean;

  /**
   * A link to the page with neutral text. A paste outside the page's own
   * document, and other apps, get it. In that document, paste, Duplicate and
   * Alt-drag make another block for the same page. Null without `href`.
   */
  static copyAsLink(data: PageData, config: PageConfig): { url: string; text: string } | null;

  /** A titled "Page" menu with Turn into first; Delete reads "Move to Trash". "Turn into inline database" leads it. */
  static blockMenu?: { titled: boolean; trash: boolean; lead: string[] };

  /** Hides "Database - Full page" unless `config.databasePages` is true. */
  static filterToolbox(entries: ToolboxConfigEntry[], config: PageConfig): ToolboxConfigEntry[];
  /**
   * Asks `config.create` for a new page, for the toolbox to insert.
   * `data.kind === 'database'` makes a full-page database.
   */
  static prepareInsert(config: PageConfig, data?: Partial<PageData>): Promise<PageData>;

  constructor(options: PageConstructorOptions);

  /**
   * Return Tool's view
   */
  render(): HTMLElement;

  /**
   * Starts creating a new page or resolving its metadata
   */
  rendered(): void;

  /**
   * Saves only the page ID
   */
  save(): PageData;

  /**
   * A page block needs a non-empty pageId
   */
  validate(data: PageData): boolean;

  /**
   * Toggle read-only mode
   */
  setReadOnly(state: boolean): void;

  /**
   * Called when the block is removed
   */
  removed(): void;
}
