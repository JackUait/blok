import type {
  API,
  BlockAPI,
  BlockOrigin,
  BlockRenderedPayload,
  BlocksRenderedPayload,
  BlockTool,
  BlockToolConstructable,
  BlockToolConstructorOptions,
  BlockToolData,
  BlockTuneData,
  Blok,
  BlokConfig,
  BreadcrumbsOptions,
  EditorWidth,
  InlineTool,
  InlineToolConstructable,
  InlineToolConstructorOptions,
  LooseOutputData,
  MarkSnapshot,
  MarkSpec,
  MenuConfig,
  MoveEvent,
  NavigationStep,
  OutputBlockData,
  OutputData,
  PageHeaderAction,
  PasteEvent,
  SanitizerConfig,
  ToolboxConfig,
  ToolboxConfigEntry,
} from '@bloklabs/core';
import type { MarkdownImportConfig } from '@bloklabs/core/markdown';
import type { BlocksToHtmlOptions } from '@bloklabs/core/view';
import type { Component } from 'svelte';
import type { Attachment } from 'svelte/attachments';
import type { HTMLAttributes } from 'svelte/elements';

export { getDirection, normalizeLocale } from '@bloklabs/core/locales';

/** What a save is of. */
export interface SaveInfo {
  /**
   * The `recreateKey` the saving editor was built with. The last save of a closed
   * editor can arrive after your own variables moved to the next document, so take
   * the document id from here.
   */
  readonly recreateKey: unknown;
}

/**
 * What `useBlok` and `BlokEditor` take: `BlokConfig` without `holder`, plus
 * `width`.
 *
 * These keys are live. A change is applied to the running editor:
 * - `readOnly`: both forms, `true` and `{ hideControls }`
 * - `hideToolbar`, `toolbarPosition`, `inlineToolbar`
 * - `theme`, `contrast`, `width`, `placeholder`
 * - `autofocus`: focuses the editor when it turns true
 * - `style.tokens`: pass the full set each time (`tokens.set` replaces it)
 * - `i18n`: `locale`, `messages` and `direction`. `defaultLocale` is read once.
 * - `data`: a changed document is drawn. What the editor gave to `onSave` is not
 *   drawn again. With `collaboration` on, `data` is ignored.
 * - `tools`: functions in a tool's `config`, the `config` of Svelte tools, and a
 *   tool's `toolbox`. Adding or removing a tool needs a new editor.
 * - every callback: the current one is called. `onChange`, `onSave`, `onEnter`,
 *   `onSubmit`, `onBeforeRender` and `onAfterRender` can also come and go.
 *   `resolveUser` and `notifier` must be there when the editor is built.
 *
 * Every other key is read once, when the editor is built.
 */
export interface UseBlokConfig extends Omit<BlokConfig, 'holder' | 'onSave'> {
  /** Called with the document after an edit. */
  onSave?(data: OutputData, api: API, info: SaveInfo): void;
  /** The content width. */
  width?: EditorWidth;
}

/** Div attributes without `children`: the div belongs to Blok. */
export type ContainerAttributes = Omit<HTMLAttributes<HTMLDivElement>, 'children'>;

/**
 * Every prop `BlokEditor` sends to the editor. Any other prop goes on the
 * container div. A host that splits props itself reads the list from here.
 */
export declare const USE_BLOK_CONFIG_KEYS: readonly (keyof UseBlokConfig)[];

export interface UseBlokResult {
  /** The editor, or null before it is ready and after it is destroyed. */
  readonly current: Blok | null;
  /** Puts the editor in an element of your own: `<div {@attach blok.attach}></div>`. */
  readonly attach: Attachment<HTMLElement>;
}

/**
 * Create an editor and keep it in step with a config. Call it during component
 * init, and show it with `BlokContent` or `attach`.
 *
 * @example
 * ```svelte
 * <script>
 *   const blok = useBlok(() => ({ tools, theme, data }), () => documentId);
 * </script>
 * <BlokContent editor={blok.current} />
 * ```
 * @param config - reads the config
 * @param recreateKey - reads a key; when it changes, a new editor replaces the old one
 */
export declare function useBlok(config: () => UseBlokConfig, recreateKey?: () => unknown): UseBlokResult;

export interface BlokContentProps extends ContainerAttributes {
  /** The editor, or null while it is not ready. */
  editor: Blok | null;
}

/** The div an editor from `useBlok` lives in. Other attributes go on the div. */
export declare const BlokContent: Component<BlokContentProps>;
export type BlokContent = ReturnType<typeof BlokContent>;

export type BlokTitleProps = BlokContentProps;

/**
 * Puts the page title of an editor in a div of your own. The editor needs
 * `pageTitle` set. On unmount the title goes back above the first block.
 *
 * @example
 * ```svelte
 * <BlokTitle editor={ed?.instance() ?? null} />
 * <BlokEditor bind:this={ed} pageTitle />
 * ```
 */
export declare const BlokTitle: Component<BlokTitleProps>;
export type BlokTitle = ReturnType<typeof BlokTitle>;

export type BreadcrumbsProps = Omit<BreadcrumbsOptions, 'holder'> & ContainerAttributes;

/**
 * A breadcrumb bar in a div of your own. A new `trail` array is drawn in place,
 * a new `trail` function is read again, and `pages` hooks are read live. A
 * change to `look`, `navigator`, `label`, `messages` or `nonce` rebuilds the bar.
 */
export declare const Breadcrumbs: Component<BreadcrumbsProps>;
export type Breadcrumbs = ReturnType<typeof Breadcrumbs>;

/** Every `useBlok` config key, div attributes, and the props below. `style` is the editor's. */
export interface BlokEditorProps
  extends Omit<UseBlokConfig, 'onReady'>,
    Omit<ContainerAttributes, keyof UseBlokConfig> {
  /** When this changes, a new editor replaces the old one. Use it for the document id. */
  recreateKey?: unknown;
  /** Called once per editor, when it is ready. `bind:this` is set by then. */
  onReady?: (editor: Blok) => void;
  /** Short for `i18n={{ locale }}`, and wins over it. */
  locale?: string;
  /** Called after a whole document was drawn. */
  onBlocksRendered?: (payload: BlocksRenderedPayload) => void;
  /** Called for each block that was drawn. */
  onBlockRendered?: (payload: BlockRenderedPayload) => void;
}

/** What `bind:this` on `BlokEditor` gives. */
export interface BlokEditorExports {
  instance(): Blok | null;
  focus(atEnd?: boolean): boolean;
  save(): Promise<OutputData | null>;
  render(data: OutputData | LooseOutputData): Promise<void>;
  clear(): Promise<void>;
  setReadOnly(state?: boolean): Promise<boolean>;
  confirmLeave(): Promise<boolean>;
}

/**
 * The whole editor in one component. Other props go on its div.
 *
 * `bind:data` keeps your variable in step with the editor. It is written on every
 * save, so the editor always serializes the document after an edit. Hold a large
 * document in `$state.raw`.
 *
 * @example
 * ```svelte
 * <BlokEditor bind:this={ed} bind:data={doc} {tools} theme="dark" />
 * ```
 */
export declare const BlokEditor: Component<BlokEditorProps, BlokEditorExports, 'data'>;
export type BlokEditor = ReturnType<typeof BlokEditor>;

/** The options of `blocksToHtml`, plus div attributes. `root` is left out: the div is the root. */
export interface BlokViewProps extends Omit<BlocksToHtmlOptions, 'root' | 'title'>, Omit<ContainerAttributes, 'title'> {
  data: OutputData | LooseOutputData | null | undefined;
  /** `true` draws the page title first. A string is the `title` attribute of the div. */
  title?: boolean | string | null;
}

/**
 * Shows a saved document without an editor. Works in SSR. Import
 * `@bloklabs/core/view.css` for the styles, or set `classes={false}` for bare
 * markup.
 */
export declare const BlokView: Component<BlokViewProps>;
export type BlokView = ReturnType<typeof BlokView>;

/**
 * Set defaults for every `useBlok` and `BlokEditor` below this component. Call
 * it during component init. Pass a function to keep them live. An editor's own
 * config wins; `tools` and `migrations` are merged.
 */
export declare function provideBlok(defaults: Partial<UseBlokConfig> | (() => Partial<UseBlokConfig>)): void;

/** The defaults of the nearest `provideBlok`, or `{}`. Call it during component init. */
export declare function useBlokDefaults(): { readonly current: Partial<UseBlokConfig> };

/**
 * The editor this component is inside. In a Svelte block that is the block's own
 * editor, so `useBlocks(() => instance.current)` follows its child tree. `current`
 * is null before the editor is ready, and always null outside an editor. Call it
 * during component init.
 */
export declare function useBlokInstance(): { readonly current: Blok | null };

/**
 * A plain, serializable view of one block in the tree.
 *
 * Snapshot-volatile: every read allocates a fresh `BlockNode`, and `contentIds`
 * is DERIVED per read from the children that currently name this block as parent
 * (it is not a stored field). Read a node where you use it, and read again after a
 * change. Keep the `id`, not the node.
 */
export interface BlockNode {
  id: string;
  type: string;
  parentId: string | null;
  contentIds: readonly string[];
}

/** Where to place a block among its siblings. */
export type InsertPosition = 'start' | 'end' | { before: string } | { after: string };

/**
 * Where to place the caret within a block. `position` selects the input
 * (`'start'`/`'end'`/`'default'`) and `offset` is the character offset within it.
 */
export interface CaretTarget {
  position?: 'start' | 'end' | 'default';
  offset?: number;
}

export interface InsertSpec {
  type?: string;
  data?: BlockToolData;
  parentId?: string | null;
  position?: InsertPosition;
  /**
   * Move the caret into the new block. Defaults to `false`: a programmatic
   * insert must not steal focus from wherever the user is typing.
   * Set `true` for an explicit "add a block and start editing it" flow.
   */
  focus?: boolean;
  /**
   * Replace the block at the resolved slot instead of inserting a new one — a
   * programmatic "turn into". Combine with a `position` that targets the block
   * to replace, e.g. `{ position: { before: id }, replace: true }`.
   */
  replace?: boolean;
  /**
   * Explicit id for the new block (generated when omitted). Passing a stable id
   * makes the insert idempotent: if a block with this id already exists the
   * existing node is returned and nothing is inserted ("insert if absent"),
   * so an effect that runs again won't create duplicates.
   */
  id?: string;
  /** Block tune data to apply at creation, keyed by tune name. */
  tunes?: { [name: string]: BlockTuneData };
  /**
   * Place the caret inside the newly-created block at a specific position/offset
   * (e.g. `{ offset: 3 }`). Implies focus. Applied ONLY when a block is actually
   * created — an insert-if-absent hit (existing id) does not move the caret.
   */
  caret?: CaretTarget;
}

/** Spec for {@link UseBlocksApi.create}. */
export interface CreateSpec {
  type?: string;
  data?: BlockToolData;
  /** `null` is the root. Omitted: the `before`/`after` sibling's parent, or the root. */
  parentId?: string | null;
  /** Defaults to `'end'`. */
  position?: InsertPosition;
  id?: string;
  tunes?: { [name: string]: BlockTuneData };
  focus?: boolean;
}

/**
 * One node of a pre-built nested subtree for {@link UseBlocksApi.insertTree}.
 *
 * Each node maps to one block; `children` are inserted nested under it (their
 * `parentId` set to this node's id) in array order, recursively. Placement
 * options (`parentId`/`position`) are ROOT-ONLY — they position the whole
 * subtree among existing blocks and are ignored on nested children, whose parent
 * is always their enclosing node.
 */
export interface TreeInsertSpec {
  type?: string;
  data?: BlockToolData;
  tunes?: { [name: string]: BlockTuneData };
  /**
   * Explicit id for this node (generated when omitted). Unlike `insert`, this is
   * NOT insert-if-absent: a tree insert always creates fresh blocks. A colliding
   * id — one that already exists in the document, or is reused by another node
   * in the same spec — is REJECTED up front: nothing is inserted and `insertTree`
   * returns `null` (a duplicate id would corrupt every id-keyed lookup).
   */
  id?: string;
  /** Direct children, inserted nested under this node, in array order. */
  children?: TreeInsertSpec[];
  /** Root-only: where to place the whole subtree. Ignored on nested children. */
  parentId?: string | null;
  /** Root-only: slot among siblings of `parentId`. Ignored on nested children. */
  position?: InsertPosition;
}

/**
 * Where to move an existing block.
 *
 * `before`/`after` are POSITION targets, not parent assignments: the block is
 * relocated to that flat slot and — because Blok keeps the flat array as the
 * canonical document order — ADOPTS the parent of wherever it lands. Moving a
 * nested block to `{ after: someRootBlock }` therefore unnests it to root, and
 * moving a root block in among a container's children nests it. Use
 * `nest`/`unnest` when you want to change the parent without choosing a sibling
 * slot. `toIndex` is an absolute flat index (clamped into range).
 */
export type MoveTarget = { before: string } | { after: string } | { toIndex: number };

export interface UseBlocksApi {
  getById(id: string): BlockNode | null;
  getChildren(parentId: string | null): BlockNode[];
  /**
   * Insert one block; returns the created node or null when rejected (unknown
   * tool type, dangling `parentId`, or a `replace` whose target is missing). An
   * explicit `id` that already exists is insert-if-absent (returns the existing
   * node, creates nothing). Atomic — one undo step. The returned node is
   * {@link BlockNode}-volatile; read it now, don't keep it.
   *
   * `replace: true` is a positional "turn into": it REQUIRES a `before`/`after`
   * `position` whose ref IS the block to overwrite. It returns `null` if
   * `replace` is set without an object `position`, or if that target ref does
   * not exist. The replacement keeps the overwritten block's own parent (the
   * caller's `parentId` is ignored under `replace`).
   */
  insert(spec?: InsertSpec): BlockNode | null;
  /**
   * Insert several blocks atomically, in array order, as ONE undo step. Each
   * spec is a full {@link InsertSpec} (own type/data/parentId/position), routed
   * through the same single-`insert` path, so per-spec parent assertion and
   * positioning still apply. Specs that fail to insert (e.g. a dangling
   * parentId, or a replace whose target is missing) are dropped; the returned
   * array holds only the successfully created nodes. An empty input is a no-op
   * (returns `[]`, opens no transaction). Like `insert`, the returned nodes are
   * fresh-snapshot volatile — read them now, don't keep them.
   */
  insertMany(specs: InsertSpec[]): BlockNode[];
  /**
   * Insert a pre-built NESTED subtree in ONE atomic operation (one undo step).
   * Each {@link TreeInsertSpec} node becomes a block; its `children` are inserted
   * nested under it (recursively, in array order) so the whole hierarchy lands in
   * a single call — no follow-up `nest` round-trips. Delegates to core's
   * tree-aware `blocks.insertMany`, which composes the flat DFS pre-order array
   * honoring each node's `parent`/`content` links.
   *
   * Placement is root-only: the root node's `parentId`/`position` position the
   * whole subtree among existing blocks (default: appended at the document end);
   * nested children ignore those fields (their parent is their enclosing node). A
   * dangling root `parentId` is rejected — nothing is inserted and `null` is
   * returned (mirrors {@link insert}). Returns the root {@link BlockNode}, which
   * is fresh-snapshot volatile — read it now, don't keep it.
   */
  insertTree(spec: TreeInsertSpec): BlockNode | null;
  /**
   * Convert a Markdown string to blocks and insert them ADDITIVELY at a
   * position, WITHOUT clearing the document (unlike core's `importMarkdown` /
   * `renderFromHTML`, which replace the whole document). This is the
   * "paste markdown → blocks appear" path.
   *
   * Async: the markdown converter is lazy-loaded (kept out of the main bundle),
   * so this is the ONE async creator in the API — `await` the returned promise.
   * The whole batch is inserted as a single atomic undo step.
   *
   * `position` (default `'end'`) places the converted run among `parentId`'s
   * children (or root siblings when `parentId` is omitted/null), reusing the
   * same `start`/`end`/`before`/`after` semantics as {@link insert}.
   *
   * `parentId` (default `null` = root) nests the import: every TOP-LEVEL
   * converted block (one the converter left un-parented) is reparented under
   * `parentId`, while blocks the markdown nested internally (e.g. table-cell
   * children) keep their intra-import parent. A dangling `parentId` is a no-op
   * (returns `[]`, opens no transaction), matching {@link insert}; it is
   * re-checked AFTER the async convert, so a parent removed mid-flight also
   * no-ops instead of orphaning the blocks.
   *
   * `config` (optional {@link MarkdownImportConfig}) is forwarded to the
   * converter so custom-tool consumers can map markdown nodes into their tools
   * (`toolMap`/`onUnknownNode`) or toggle GFM.
   *
   * Returns ALL created {@link BlockNode}s in document order — including any the
   * markdown nested internally (e.g. a table's cell children), not just the
   * top-level run (this differs from {@link insertTree}, which returns only the
   * root). Empty or whitespace-only markdown, a dangling `parentId`, and a
   * converter failure (chunk-load or parse error, swallowed) all return `[]` and
   * open no transaction. The nodes are fresh-snapshot volatile — read them now,
   * don't keep them.
   */
  insertMarkdown(
    markdown: string,
    options?: { parentId?: string | null; position?: InsertPosition; config?: MarkdownImportConfig }
  ): Promise<BlockNode[]>;
  /**
   * Serialize the WHOLE document to a Markdown string — the outbound twin of
   * core's `blocks.exportMarkdown` (and the read-side counterpart of the
   * additive {@link insertMarkdown}). Async: the serializer is lazy-loaded, like
   * the importer. Markdown cannot express every block, so some structure is
   * dropped (table `colspan`/`rowspan`, heading columns). Returns `''` for an
   * empty document. Pre-ready: resolves to `''`. `title: true` writes the
   * page title first, as core's does.
   */
  exportMarkdown(options?: { title?: boolean }): Promise<string>;
  /**
   * Move `id` to a flat slot, as a single operation. No-op when `id` is unknown.
   * For a relative `{ before|after }` target it is also a no-op when the ref is
   * `id` itself, a descendant of `id` (a block can't be a sibling of its own
   * child), OR does not exist — a missing ref is NOT relocated to the document
   * end. A `{ toIndex }` target is an absolute flat index, clamped into range,
   * and no-ops if the clamped slot would land inside the block's own subtree.
   *
   * Parent-adoption side effect: `before`/`after` are POSITION targets, so the
   * moved block ADOPTS the parent of wherever it lands (moving into a
   * container's children nests it; moving out to a root sibling unnests it).
   * Use {@link nest}/{@link unnest} to change the parent without choosing a
   * sibling slot. Returns void.
   */
  move(id: string, target: MoveTarget): void;
  /**
   * Nest `id` (and its whole subtree) under `parentId`, as one undo step.
   * Graceful no-op when either id is unknown, when `parentId === id`, or when
   * `parentId` is a DESCENDANT of `id` (a block can't be nested under its own
   * child).
   *
   * Column boundary caveat: nesting a block that lives inside a `column` (or
   * into one) is a GRACEFUL no-op — Blok's move() clamps cross-column-boundary
   * moves, so the relocation can't run and the parent isn't changed. Use the
   * drag UI for column membership changes. Returns void.
   */
  nest(id: string, parentId: string): void;
  /**
   * Promote `id` (and its subtree) to root, as one undo step. Graceful no-op
   * when the id is unknown or already at root. Same column-boundary caveat as
   * {@link nest}: unnesting out of a `column` is a graceful no-op. Returns void.
   */
  unnest(id: string): void;
  /**
   * Remove a block by id. DESTRUCTIVE: this deletes the block AND its entire
   * subtree (all transitive descendants), NOT just the single block. Deletion
   * runs deepest-first (descending flat index) so each parent is childless when
   * it's removed — this avoids Blok's single-block delete, which would otherwise
   * PROMOTE a (non-columns) container's children to root and orphan the nested
   * structure the caller meant to discard. The whole cascade is one undo step.
   * An unknown id is a silent no-op. Returns void.
   */
  remove(id: string): void;
  /**
   * Update a block's data and/or tunes by id. Delegates to core's async
   * `blocks.update`, which forms its OWN undo step — the call is NOT wrapped in
   * `transact` (that would close the group before the async write lands). An
   * unknown id is a silent no-op; a rejected update is swallowed so it can't
   * surface as an unhandled rejection. Reads refresh reactively once core emits
   * 'block changed'. Returns `void`.
   */
  update(id: string, data?: BlockToolData, tunes?: { [name: string]: BlockTuneData }): void;
  /**
   * Convert a block to another type ("turn into") by id. Delegates to core's
   * async `blocks.convert`; both tools must provide a `conversionConfig` or core
   * rejects — that rejection (and any other) is swallowed so a non-convertible
   * block is a graceful no-op rather than an unhandled rejection. An unknown id
   * is a silent no-op. Not wrapped in `transact` (core owns its history step).
   * Returns `void`.
   */
  convert(
    id: string,
    newType: string,
    dataOverrides?: BlockToolData,
    options?: { caret?: CaretTarget }
  ): void;
  /**
   * Run `fn` as a single atomic undo step: every mutation it makes is grouped
   * into one history entry, so a single undo reverts the whole batch. Delegates
   * to core's `blocks.transact` when available and otherwise just invokes `fn`
   * directly. (`insert`/`insertMany`/`nest`/`unnest`/`remove` already wrap
   * themselves; use this to group several calls into one step.) Returns void.
   */
  transact(fn: () => void): void;
  /**
   * Run `fn` as one atomic operation that is NOT captured in the undo history —
   * the counterpart of core's `transactWithoutCapture`. Use for
   * silent auto-repair/normalization that a user's undo should never step
   * through. Mutations inside still emit reactively. Pre-ready it just runs `fn`.
   *
   * With `options`, the operations are data worked out from the `from` keys of
   * block `derivedFrom` (a finished upload, for example): they join the undo
   * entry that wrote those values, as in core.
   */
  transactWithoutCapture(fn: () => void, options?: { derivedFrom?: string; from?: readonly string[] }): void;
  /** The current block count. Reactive (re-reads on 'block changed'). Pre-ready: 0. */
  getBlocksCount(): number;
  /** The flat index of the block holding the caret, or -1 when none. Pre-ready: -1. */
  getCurrentBlockIndex(): number;
  /** The block at a flat index as a snapshot {@link BlockNode}, or null. */
  getBlockByIndex(index: number): BlockNode | null;
  /**
   * The absolute flat index of a block by id, or null when unknown. The
   * counterpart to {@link getBlockByIndex} — use it to target an off-caret
   * {@link splitBlock} (whose `insertIndex` is absolute) without the editor instance. Unknown
   * ids return null silently (no console warn). Pre-ready: null.
   */
  getBlockIndex(id: string): number | null;
  /**
   * Read a block's current `data` and `tunes` by id WITHOUT mutating anything —
   * the synchronous last-extracted view (the same snapshot clipboard ops use).
   * Makes a client-side duplicate composable from the hook alone: read a node,
   * then `insert({ type, data, tunes, position })`, no editor instance needed. Unknown
   * id returns null. Pre-ready: null.
   */
  getBlockData(id: string): { data: BlockToolData; tunes: { [name: string]: BlockTuneData } } | null;
  /**
   * The block whose holder contains/equals `element`, as a snapshot
   * {@link BlockNode}, or null. Maps a DOM event target back to a block.
   */
  getBlockByElement(element: HTMLElement): BlockNode | null;
  /**
   * Read a tool's default empty data WITHOUT inserting anything — delegates to
   * core's `composeBlockData`. Async; rejects for an unknown tool. Pre-ready: `{}`.
   */
  composeBlockData(toolName: string): Promise<BlockToolData>;
  /**
   * Replace the WHOLE document with blocks parsed from an HTML string —
   * delegates to core's `renderFromHTML`. Unlike {@link insertMarkdown} (which is
   * additive), this CLEARS existing content first, so it's a document-load
   * primitive, not an insert. Async. Pre-ready: resolves immediately (no-op).
   */
  renderFromHTML(html: string): Promise<void>;
  /**
   * Insert a flat array of already-serialized {@link OutputBlockData} (the
   * `save()` shape) directly, honoring each block's `parent`/`content` links —
   * the raw counterpart of core's `blocks.insertMany`. Use to re-insert a saved
   * document fragment without reshaping it into {@link TreeInsertSpec}. One atomic
   * undo step. Returns the created nodes; pre-ready: `[]` (no insert).
   */
  insertOutputData(blocks: OutputBlockData[], options?: { index?: number }): BlockNode[];
  /**
   * Atomically split a block: update `currentBlockId` with `currentBlockData`
   * and insert a new `newBlockType` block at `insertIndex`, as ONE undo step.
   * Delegates to core's `splitBlock`. Returns the new node, or null pre-ready.
   */
  splitBlock(
    currentBlockId: string,
    currentBlockData: Partial<BlockToolData>,
    newBlockType: string,
    newBlockData: BlockToolData,
    insertIndex: number
  ): BlockNode | null;
  /**
   * Insert a single child block under `parentId` at flat `insertIndex`, atomically
   * (block creation AND parent assignment in ONE undo step) — delegates to core's
   * `blocks.insertInsideParent`. This is the atomic nested-child creator: prefer it
   * over `insert()` + `nest()`, which is TWO undo steps. A dangling `parentId` is a
   * no-op returning `null` (mirrors {@link insert}); an unknown child tool returns
   * `null`. `childData` defaults to an empty paragraph. Returns the created
   * {@link BlockNode}, fresh-snapshot volatile — read it now, don't
   * keep it. Pre-ready: `null`.
   */
  insertInsideParent(parentId: string, insertIndex: number, childData?: BlockToolData): BlockNode | null;
  /**
   * Add a block the way a toolbox pick does, for a host button such as "New
   * page" — delegates to core's `blocks.create`. Goes to the end of the root
   * unless `parentId`/`position` say otherwise. Resolves `null` for an unknown
   * tool or a place that does not exist; rejects with the tool's
   * `prepareInsert` error, inserting nothing. Pre-ready: `null`.
   */
  create(spec?: CreateSpec): Promise<BlockNode | null>;
  /**
   * Replace the WHOLE document with blocks parsed from saved {@link OutputData}
   * (the `save()` shape) — delegates to core's `blocks.render`. Unlike
   * {@link insertOutputData}/{@link insertMarkdown} (which are ADDITIVE), this
   * CLEARS existing content first: a document-LOAD primitive, not an insert. The
   * HTML counterpart is {@link renderFromHTML}. Async. Pre-ready: resolves
   * immediately (no-op).
   */
  render(data: OutputData): Promise<void>;
  /**
   * Remove EVERY block from the document — delegates to core's `blocks.clear`. A
   * document-reset primitive (pairs with {@link render}). Async. Pre-ready:
   * resolves immediately (no-op).
   */
  clear(): Promise<void>;
  /**
   * Whether a Yjs sync (undo/redo) is currently in progress — the mirror of
   * core's `blocks.isSyncingFromYjs`. A METHOD (not a property) so it reads the
   * LIVE flag at call time whenever you call it. Use it to skip
   * cleanup that would fight Yjs state during an undo/redo. Pre-ready: `false`.
   */
  isSyncingFromYjs(): boolean;
}

export interface UseBlocksOptions {
  /**
   * Follow only changes to this block and what is inside it. Null follows the
   * whole document. It limits when reads run again, not what they can see. A
   * container block should set it to its own id, or it redraws on every
   * keystroke in the document.
   */
  within?: () => string | null;
}

/**
 * A reactive view of the block tree. Reads in a template, `$derived` or
 * `$effect` run again when blocks change. Writes go through the editor, so undo
 * and sync work. Call it during component init. While the editor is null, reads
 * are empty and writes do nothing.
 * @param editor - reads the editor
 * @param options - see {@link UseBlocksOptions}
 */
export declare function useBlocks(editor: () => Blok | null, options?: UseBlocksOptions): UseBlocksApi;

export interface UseBlokReadyOptions {
  /**
   * Look only at editors inside this element. While it gives null or undefined
   * the answer is "not ready". Leave it out to look at the whole page.
   */
  within?: () => Element | null | undefined;
  /**
   * `'ready'` (default): every editor has booted. `'rendered'`: its content is
   * in the page too, and each later render counts again.
   */
  settleOn?: 'ready' | 'rendered';
}

/**
 * Whether every Blok editor in a part of the page is ready. It starts false and
 * is read on mount. Call it during component init.
 */
export declare function useBlokReady(options?: UseBlokReadyOptions): { readonly current: boolean };

/** One field of a block's data. */
export interface PropSchemaEntry {
  /** Used when the saved data has no such key. */
  default: unknown;
  /** The allowed values. They are not enforced. */
  values?: readonly unknown[];
}

/** The shape of a block's data. `save()` returns exactly these keys. */
export type PropSchema = Record<string, PropSchemaEntry>;

/**
 * Attributes for one child block. `null` and `undefined` remove the attribute;
 * `false` writes `"false"`, so CSS can select it.
 */
export type ChildAttributes = Record<string, string | number | boolean | null | undefined>;

/** Props of `BlockChildren`. Signals read in the two functions are followed. */
export interface BlockChildrenProps {
  /** Attributes for the holder of each child: its outer box. One it stops returning is removed. */
  childAttributes?: (child: BlockAPI, index: number) => ChildAttributes;
  /** The same, one level in: where the text box of the child begins. */
  childContentAttributes?: (child: BlockAPI, index: number) => ChildAttributes;
}

/** Props of a block's `component`. */
export interface SvelteBlockRenderProps<Data, Config = Record<string, unknown>> {
  /** The block's data, frozen. To edit a list, copy it: `let rows = $state(data.rows)`. */
  data: Readonly<Data>;
  /**
   * The only way to write data. Merges the patch and records one change. A patch
   * that changes nothing does nothing.
   */
  commit: (patch: Partial<Data>) => void;
  /** This block. */
  block: BlockAPI;
  /** The editor. It is not reactive; `useBlocks` is. */
  api: API;
  /** Follows the editor's read-only mode in place. A block that ignores it stays editable. */
  readOnly: boolean;
  /** The tool's options from your `tools` map. A changed value reaches mounted blocks. */
  config: Readonly<Partial<Config>>;
  /** The place for child blocks. Render it once in a container block. */
  BlockChildren: Component<BlockChildrenProps>;
  /**
   * Marks the element the block toolbar centers on: `<div {@attach toolbarAnchor}>`.
   * It wins over the spec's `getToolbarAnchorElement`. A container whose own part
   * is not editable needs one, or the toolbar sits next to its first child.
   */
  toolbarAnchor: Attachment<HTMLElement>;
}

/** Props of a block's `viewComponent`. */
export type SvelteBlockViewProps<Data, Config = Record<string, unknown>> = Omit<
  SvelteBlockRenderProps<Data, Config>,
  'commit' | 'readOnly'
>;

/** Second argument of `onMounted` and `onCreated`. */
export interface SvelteBlockMountedContext {
  /**
   * Why the block was built. `user`, `api` and `convert`: it is new. `load`,
   * `replay` and `paste`: the document already says what its children are.
   */
  origin: BlockOrigin;
  /**
   * Set only with `origin: 'replay'`: `'history'` is this client's own undo or
   * redo, `'remote'` is a peer's change. Work only the acting client should do
   * belongs to `'history'`.
   */
  replaySource?: 'history' | 'remote';
  /** The editor. */
  api: API;
}

/**
 * First argument of the hooks core calls outside the component (`onPaste`,
 * `merge`, `renderSettings` and so on). Made for each call, so do not keep it.
 */
export type SvelteBlockToolContext<Data, Config = Record<string, unknown>> = Pick<
  SvelteBlockRenderProps<Data, Config>,
  'data' | 'commit' | 'block' | 'api' | 'readOnly' | 'config'
>;

/**
 * Static members of core's block tool contract, such as `ownsChildren`,
 * `conversionConfig` and `pasteConfig`. The factory owns the two left out.
 */
export type BlockToolStatics = Omit<BlockToolConstructable, 'toolbox' | 'isReadOnlySupported'>;

/** A toolbox entry. `icon` and `title` may be components. */
export type SvelteToolboxConfigEntry = Omit<ToolboxConfigEntry, 'icon' | 'title'> & {
  /** Markup, or a component without props. It is drawn once, as markup. */
  icon?: string | Component;
  /**
   * Text that core translates, or a component without props that stays live, so
   * it can follow your own i18n. Set `titleKey` with it, for search. Needs
   * `useBlok` or `BlokEditor`.
   */
  title?: string | Component;
};

export type SvelteToolboxConfig = SvelteToolboxConfigEntry | SvelteToolboxConfigEntry[];

/** What `createSvelteBlock` takes. */
export interface CreateSvelteBlockSpec<Data = BlockToolData, Config = Record<string, unknown>> {
  /** The tool's name. Use the same key in `tools`. */
  type: string;
  /** Its entry, or entries, in the toolbox. */
  toolbox?: SvelteToolboxConfig;
  /** The data shape with its defaults. `save()` returns exactly these keys. */
  propSchema: PropSchema;
  /** Draws the block. */
  component: Component<SvelteBlockRenderProps<Data, Config>>;
  /**
   * Draws the block instead of `component` while the editor is read-only. A
   * switch replaces the component, so its local state is lost.
   */
  viewComponent?: Component<SvelteBlockViewProps<Data, Config>>;
  /**
   * Static members core reads off the tool class.
   * @example
   * ```ts
   * statics: { ownsChildren: true, conversionConfig: { export: 'text', import: 'text' } }
   * ```
   */
  statics?: BlockToolStatics;
  /**
   * The element the block toolbar centers on. Return nothing for core's choice.
   * Inside the component, prefer `{@attach toolbarAnchor}`.
   */
  getToolbarAnchorElement?: (host: HTMLElement, block: BlockAPI) => HTMLElement | null | undefined;
  /** Enter on the selected block. Return true when you handled it; else the caret goes into the block. */
  onNavigationEnter?: (event: KeyboardEvent, block: BlockAPI) => boolean;
  /** Cmd/Ctrl+Enter on the selected block. Without it, `onNavigationEnter` is called. */
  onNavigationActivate?: (event: KeyboardEvent, block: BlockAPI) => boolean;
  /** Space with only this block selected. Return true when a full-screen view opened. */
  onNavigationFullScreen?: (block: BlockAPI) => boolean;
  /** Up and Down in rows this block draws itself. See `BlockTool.onNavigationStep` in core. */
  onNavigationStep?: (move: NavigationStep, block: BlockAPI) => boolean;
  /** True while nobody may edit this block and its children. A throw counts as true. */
  isReadOnly?: (block: BlockAPI) => boolean;
  /** True while only this block's own data is frozen. A throw counts as true. */
  isDataReadOnly?: (block: BlockAPI) => boolean;
  /**
   * Fills the block from pasted content that `statics.pasteConfig` claimed. Write
   * the data with `context.commit`. Without this hook core ignores `pasteConfig`.
   */
  onPaste?: (context: SvelteBlockToolContext<Data, Config>, event: PasteEvent) => void;
  /**
   * Backspace at the start of the next block joins it to this one. Commit the
   * joined data before you return. Without this hook nothing can be joined.
   */
  merge?: (context: SvelteBlockToolContext<Data, Config>, data: Partial<Data>) => void;
  /** Return false to leave the block out of the saved document. */
  validate?: (context: SvelteBlockToolContext<Data, Config>, data: Data) => boolean;
  /** This block's own items in the block menu. Called each time the menu opens. */
  renderSettings?: (context: SvelteBlockToolContext<Data, Config>) => HTMLElement | MenuConfig;
  /** How far the content under the pointer is inset from the block's edges, in px. */
  getContentOffset?: (
    context: SvelteBlockToolContext<Data, Config>,
    hoveredElement: Element
  ) => { left: number; right?: number } | undefined;
  /** Escape with the caret in a block inside this one. Return true to take the key. */
  onNavigationEscape?: (context: SvelteBlockToolContext<Data, Config>, event: KeyboardEvent) => boolean;
  /** Buttons for the row over the page title. Asked only of the first block of a page. */
  pageHeaderActions?: (context: SvelteBlockToolContext<Data, Config>) => PageHeaderAction[];
  /**
   * Asked before a user deletes the block. Return false to keep it. A throw or a
   * rejection deletes it. `blockIds` are the top blocks the delete removes.
   */
  confirmDelete?: (context: SvelteBlockToolContext<Data, Config>, blockIds: string[]) => boolean | Promise<boolean>;
  /** Ids of the blocks under this one that "Duplicate without content" leaves out. */
  contentBlockIds?: (context: SvelteBlockToolContext<Data, Config>) => string[];
  /** True while the user has locked this block. A throw counts as true. */
  isLocked?: (context: SvelteBlockToolContext<Data, Config>) => boolean;
  /** Core put the block in the document. The component may not be drawn yet: see `onMounted`. */
  onRendered?: (block: BlockAPI) => void;
  /** Called once, when the component is drawn and the child blocks are in place. */
  onMounted?: (block: BlockAPI, context: SvelteBlockMountedContext) => void;
  /**
   * Like `onMounted`, but only for a block that was just made: by the user, by
   * the API or by turn-into. Add default children here.
   * @example
   * ```ts
   * onCreated: (block, { api }) => {
   *   if (block.getChildren().length === 0) {
   *     api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id });
   *   }
   * }
   * ```
   */
  onCreated?: (block: BlockAPI, context: SvelteBlockMountedContext) => void;
  /** `event` tells where the block came from and whether it moved with a group. */
  onMoved?: (block: BlockAPI, event: MoveEvent) => void;
  /** `removal.deleted` is true when a local edit deleted the block. */
  onRemoved?: (block: BlockAPI, removal?: { deleted: boolean }) => void;
}

/** Hooks the class has only when the spec gives them: core acts on their presence. */
type SvelteBlockOptionalHook =
  | 'onPaste'
  | 'merge'
  | 'validate'
  | 'renderSettings'
  | 'getContentOffset'
  | 'onNavigationEscape'
  | 'pageHeaderActions'
  | 'confirmDelete'
  | 'contentBlockIds'
  | 'isLocked';

/** What `createSvelteBlock` returns: a class for the `tools` map. */
export type SvelteBlockTool = (new (options: BlockToolConstructorOptions) => {
  render(): HTMLElement;
  save(): BlockToolData;
  setData(newData: BlockToolData): Promise<boolean>;
  setReadOnly(state: boolean): void;
  getToolbarAnchorElement(): HTMLElement | undefined;
  onNavigationEnter(event: KeyboardEvent): boolean;
  onNavigationActivate(event: KeyboardEvent): boolean;
  onNavigationFullScreen(): boolean;
  onNavigationStep(move: NavigationStep): boolean;
  isReadOnly(): boolean;
  isDataReadOnly(): boolean;
  rendered(): void;
  moved(event: MoveEvent): void;
  removed(removal?: { deleted: boolean }): void;
  destroy(): void;
} & Pick<BlockTool, SvelteBlockOptionalHook>) &
  BlockToolStatics & {
    readonly __isBlokSvelteBlock: true;
    readonly toolbox: ToolboxConfig | undefined;
    readonly isReadOnlySupported: boolean;
  };

/**
 * Make a block tool from a Svelte component. Register the result in `tools`.
 * The component sees the contexts of the component that shows the editor.
 *
 * @example
 * ```ts
 * import Callout from './Callout.svelte';
 *
 * export const CalloutTool = createSvelteBlock<{ text: string }>({
 *   type: 'callout',
 *   toolbox: { title: 'Callout', icon: '<svg></svg>' },
 *   propSchema: { text: { default: '' } },
 *   component: Callout,
 * });
 * ```
 */
export declare function createSvelteBlock<Data = BlockToolData, Config = Record<string, unknown>>(
  spec: CreateSvelteBlockSpec<Data, Config>
): SvelteBlockTool;

/** Props of an inline tool's `component`: its icon in the toolbar. */
export interface SvelteInlineToolRenderProps<Config = Record<string, unknown>> {
  /** Whether the selection has the format. Updated in place. */
  active: boolean;
  /** The tool's options from your `tools` map. A changed value reaches the component. */
  config: Readonly<Partial<Config>>;
}

/** The spec's mark, bound to the live selection. */
export interface InlineToolMarkOps<State = void> {
  /** Whether the whole selection has the mark. */
  has(): boolean;
  /** Add or remove the mark. Returns true when the selection has it now. */
  toggle(state?: State): boolean;
  /** Add the mark, or update it in place. */
  apply(state?: State): HTMLElement[];
  /** Remove the mark. */
  remove(): HTMLElement[];
  /** The mark's values at the selection. */
  read(): MarkSnapshot | null;
}

/** What {@link useInlineTool} returns. Read it as `tool.active`; do not destructure it. */
export interface InlineToolHandle<Config = Record<string, unknown>, State = void> {
  readonly active: boolean;
  readonly config: Readonly<Partial<Config>>;
  /** The editor. Undefined when a test builds the tool without one. */
  readonly api: API | undefined;
  /** Null when the spec has no `mark`. */
  readonly mark: InlineToolMarkOps<State> | null;
}

/** Static members of core's inline tool contract. The rest have a field of their own in the spec. */
export type InlineToolStatics = Pick<
  InlineToolConstructable,
  'describe' | 'allowCaretShortcut' | 'replacesToolbar' | 'tetheredMenu' | 'nativeCaretShortcut' | 'hydrate'
>;

/** What `createSvelteInlineTool` takes. */
export interface CreateSvelteInlineToolSpec<Config = Record<string, unknown>, State = void> {
  /** The tool's name, used when the class runs outside `useBlok` and `BlokEditor`. */
  type: string;
  /** Its label in the toolbar. */
  title?: string;
  /** Its key in `toolNames` of your i18n messages. The default is `type`. */
  titleKey?: string;
  /** For example `CMD+SHIFT+H`. */
  shortcut?: string;
  /** Draws the icon. */
  component: Component<SvelteInlineToolRenderProps<Config>>;
  /** The format, as data. It gives the action, the active state and the sanitizer rules. */
  mark?: MarkSpec<State>;
  /** Your own action. It wins over `mark`. */
  surround?: (range: Range, api?: API) => void;
  /** Your own active state. It wins over `mark`. */
  checkState?: (selection: Selection | null, api?: API) => boolean;
  /** Your own sanitizer rules. They win over `mark`. */
  sanitize?: SanitizerConfig;
  /** Whether the tool also works in read-only mode. */
  isReadOnlySupported?: boolean;
  /**
   * Static members core reads off the tool class.
   * @example
   * ```ts
   * statics: { allowCaretShortcut: true }
   * ```
   */
  statics?: InlineToolStatics;
}

/** What `createSvelteInlineTool` returns: a class for the `tools` map. */
export type SvelteInlineTool<State = void> = (new (options: InlineToolConstructorOptions) => InlineTool) &
  InlineToolStatics & {
    readonly __isBlokSvelteInlineTool: true;
    readonly isInline: true;
    readonly type: string;
    readonly title: string | undefined;
    readonly titleKey: string;
    readonly shortcut: string | undefined;
    readonly mark: MarkSpec<State> | undefined;
    readonly sanitize: SanitizerConfig | undefined;
    readonly isReadOnlySupported: boolean;
  };

/**
 * Make an inline tool whose toolbar icon is a Svelte component. The icon gets
 * `active` and `config` as props; the rest is in `useInlineTool()`.
 *
 * @example
 * ```ts
 * export const Highlight = createSvelteInlineTool({
 *   type: 'highlight',
 *   title: 'Highlight',
 *   component: HighlightIcon,
 *   mark: { tag: 'mark', className: 'highlight' },
 * });
 * ```
 */
export declare function createSvelteInlineTool<Config = Record<string, unknown>, State = void>(
  spec: CreateSvelteInlineToolSpec<Config, State>
): SvelteInlineTool<State>;

/**
 * The inline tool around this component. Call it in the `component` of
 * `createSvelteInlineTool`, or in any component inside it. It throws elsewhere.
 */
export declare function useInlineTool<Config = Record<string, unknown>, State = void>(): InlineToolHandle<Config, State>;
