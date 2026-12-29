import type { BlockToolData, OutputBlockData, OutputData } from '../../../types';
import type { PageRow, PageRowComment } from '../../../types/tools/page';

export type { PageRow, PageRowComment };

/** What `create` may answer: the id the host gave the page, or nothing to keep Blok's. */
export type PageCreateResult = void | { pageId: string };

/** What `create` gets. */
export interface PageCreateInit {
  pageId: string;
  /** The new page's starting content. */
  document?: OutputData;
  /** The new page's title, from the "@" menu's New page items. */
  title?: string;
  /** Where the page goes. Missing means the page this editor shows. */
  parentId?: string;
  /** Set when a database row becomes this page. */
  row?: PageRow;
}

/** A page's icon: an emoji, or an image at a URL. */
export type PageIcon = { type: 'emoji'; value: string } | { type: 'image'; url: string };

/** Legacy input metadata, ignored by the page tool. */
export interface PageCache {
  title?: string;
  icon?: PageIcon;
}

/**
 * Saved data of a page block. It points at a page; it does not hold it.
 * There is no top-level `title`: that key merges per character in collab.
 */
export interface PageData extends BlockToolData {
  pageId: string;
  /** Block text color preset, e.g. 'red'. Lives in the parent document, not the page. */
  textColor?: string;
  /** Block background color preset. */
  backgroundColor?: string;
  /** `'database'`: the page holds a full-page database, so the link shows the table glyph. */
  kind?: 'database';
  /** Set when the page went to Trash. A server restore with `CollabRestoreTrashesPages` writes it on a later sub-page instead of deleting the block. */
  trashed?: PageTrashed;
  /** @deprecated Written only by pre-release builds; ignored on input and never saved. */
  cache?: PageCache;
}

/** When, by whom and from where a page went to Trash. */
export interface PageTrashed {
  /** ms since the epoch. */
  at: number;
  /** `null` when the server had no user. */
  by: string | null;
  /** `null` at the top level. */
  formerParentId: string | null;
  formerIndex: number;
}

/**
 * What the host knows about a page right now. A missing field means the page
 * has none. `access: 'none'` means this user may not see it.
 */
export interface PageInfo {
  title?: string;
  icon?: PageIcon;
  access?: 'none';
  /** Titles of the pages above this one, top first. Shown in the hover preview. */
  path?: string[];
  /** `'draft'` shows a "Draft" badge on the block. */
  status?: 'draft' | 'published';
  /** True when the page has no content: its default icon is the bare sheet, without lines. */
  empty?: boolean;
}

/** A page the host offers for an inline reference. */
export interface PageSearchResult {
  pageId: string;
  title?: string;
  icon?: PageIcon;
  access?: 'none';
  /** Titles of the pages above this one, top first. Shown under the title in the picker. */
  path?: string[];
  /** `'draft'` shows a "Draft" badge in the picker. */
  status?: 'draft' | 'published';
  /** True when pages sit under it: the breadcrumb navigator gives the row a "›" and a submenu. */
  hasChildren?: boolean;
  /** A database page's views: the breadcrumb navigator lists them under "Views" instead of its pages. */
  views?: readonly PageView[];
}

/** One view of a database page. `type` is a database view type, such as `'table'` or `'board'`. */
export interface PageView {
  viewId: string;
  name?: string;
  type?: string;
}

/** Page tool config. Every hook is optional. */
export interface PageConfig {
  /** Offers "Database - Full page", "Turn into page", and a board card or table row dragged onto the page; with `loadDocument`, "Turn into inline database". Needs a `create` that stores `document`. */
  databasePages?: boolean;
  /** With `databasePages`: `false` keeps board cards and table rows in their database. A drag then shows no slot on the page. */
  cardsToPages?: boolean;
  /** `create` stores `row.comments`. Without it a row with comments is not dragged out, and "Move to" asks first. */
  keepsRowComments?: boolean;
  /** Offers "Page" in Turn into. Needs a `create` that stores `title` and `document`. */
  turnIntoPage?: boolean;
  /** Offers "New page" in the "@" menu. Needs a `create` that stores `title` and `parentId`. */
  createFromMention?: boolean;
  /** Searches visible pages for an inline reference. `''` asks for recent pages. */
  search?(query: string): Promise<readonly PageSearchResult[]>;
  /** The pages directly under a page; `null` asks for the top-level pages. Gives Move to its Workspace tree. */
  children?(pageId: string | null): Promise<readonly PageSearchResult[]>;
  /** The pages from the top down to the page this editor shows, that page last. The Breadcrumb block needs it. */
  trail?(): readonly PageSearchResult[] | Promise<readonly PageSearchResult[]>;
  /** The page's URL. Without it the link has no href. */
  href?(pageId: string): string;
  /** The reverse of `href`: the page an absolute URL points at, or `null`. */
  pageIdFromHref?(href: string): string | null | undefined;
  /** Opens the page on a plain click. Without it the link navigates to `href`. */
  /** `viewId`: the database view picked in the breadcrumb navigator. */
  open?(pageId: string, ctx: { event?: MouseEvent | KeyboardEvent; viewId?: string }): void;
  /** Authorized metadata. `null` means missing; `undefined` means unresolved. Paste keeps a pasted page id only when this grants it or the page is already in the document. */
  resolve?(pageId: string): PageInfo | null | undefined | Promise<PageInfo | null | undefined>;
  /** Makes the page a new page block points at. May answer with the host's own id. */
  create?(init: PageCreateInit): PageCreateResult | Promise<PageCreateResult>;
  /** Calls `onChange` for local-tab and remote metadata or access changes. */
  subscribe?(pageId: string, onChange: () => void): (() => void) | void;
  /** Saves a new title from the block menu's Rename. */
  rename?(pageId: string, title: string): void | Promise<void>;
  /** Gets a page `create` made from content here when no link to it could be put in. Throw it away. */
  discard?(pageId: string): void | Promise<void>;
  /** Saves a new icon from the block menu's Edit icon; `null` removes it. */
  setIcon?(pageId: string, icon: PageIcon | null): void | Promise<void>;
  /** Opens the page in a side panel, from the menu or Alt+click. */
  peek?(pageId: string, ctx: { event?: MouseEvent }): void;
  /** The page's opening blocks, for the hover preview. */
  preview?(pageId: string): OutputBlockData[] | null | undefined | Promise<OutputBlockData[] | null | undefined>;
  /** The page's own document, for the editor's agent. `null` when missing. */
  loadDocument?(pageId: string): OutputData | null | Promise<OutputData | null>;
  /** Asked before "Turn into inline database" reads a page and moves its database in, and before a block dropped on the page moves there. Only `true` allows it. */
  canMoveInto?(pageId: string): boolean | Promise<boolean>;
  /** Saves the page's document after an agent batch changed it, or after a block was dropped on the page. */
  saveDocument?(pageId: string, data: OutputData): void | Promise<void>;
}
