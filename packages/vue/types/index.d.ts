import type { Component, ComponentPublicInstance, DefineComponent, InjectionKey, MaybeRefOrGetter, Ref, ShallowRef, VNode, VNodeChild } from 'vue';
import type {
  API,
  Blok,
  BlockAPI,
  BlockRenderedPayload,
  BlocksRenderedPayload,
  NavigationStep,
  BlockMutationEvent,
  BlockOrigin,
  BlockToolConstructable,
  BlockToolData,
  BlokConfig,
  BreadcrumbsOptions,
  EditorWidth,
  InlineTool,
  InlineToolConstructable,
  InlineToolConstructorOptions,
  MarkSnapshot,
  MarkSpec,
  MenuConfig,
  MoveEvent,
  OutputBlockData,
  OutputData,
  PageHeaderAction,
  PasteEvent,
  ResolvedContrast,
  ResolvedTheme,
  SanitizerConfig,
  ToolboxConfigEntry,
} from '@bloklabs/core';
import type { BlockTuneData } from '@bloklabs/core';
import type { MarkdownImportConfig } from '@bloklabs/core/markdown';

/** What `onSaveWithKey` and the `save-with-key` event get. */
export interface SavedWithKey {
  /** The whole document, as `onSave` gets it. */
  data: OutputData;
  /**
   * The `recreateKey` the saving editor was built with. After a document switch
   * it still names the old document, while your own id ref names the new one.
   */
  recreateKey: unknown;
}

/**
 * Configuration for the `useBlok` composable and `<BlokEditor>`.
 * Accepts all `BlokConfig` properties except `holder` (managed by the adapter),
 * plus the Vue-only `width` and `onSaveWithKey`.
 *
 * Reactive props (sync after mount without recreation). `hideToolbar`,
 * `toolbarPosition`, `inlineToolbar`, `theme`, `contrast`, `width` and
 * `style.tokens` go back to the default of core when they are taken away.
 * `placeholder` keeps its last text; pass `false` to clear it. While more than
 * one editor is open, the page keeps its last light or dark look when `theme`
 * goes back to `auto`; pass `light` or `dark` to change it:
 * - `readOnly` — calls `editor.readOnly.set(enabled, { hideControls })`; the
 *   object form's `hideControls` is live too (toggles in place — see
 *   `editor.readOnly.togglesInPlace`)
 * - `hideToolbar` — calls `editor.toolbar.setHidden(value)`
 * - `toolbarPosition` — calls `editor.toolbar.setPosition(value)`
 * - `inlineToolbar` — calls `editor.tools.setInlineToolbar(value)`
 *   (content-compared, so a fresh array with the same names is a no-op)
 * - `autofocus` — calls `editor.focus()` when changed to true
 * - `theme` — calls `editor.theme.set(value)`
 * - `contrast` — calls `editor.contrast.set(value)`
 * - `width` — calls `editor.width.set(value)`
 * - `placeholder` — calls `editor.placeholder.set(value)`
 * - `style.tokens` — calls `editor.tokens.set(value)` (deep-equal–deduped;
 *   replace semantics, so pass the complete token set on each change)
 * - `i18n` — calls `editor.i18n.update({ locale, messages, direction })`
 *   (deep-equal–deduped; relabels the editor chrome in place, so caret, focus
 *   and undo history survive a language switch). `defaultLocale` is not
 *   forwarded — it only affects the initial locale resolution.
 * - `data` — re-renders via `editor.render(value)` when content changes
 *   (deep-equal–deduped and serialized; seeds the initial content at creation).
 *   A failed render goes to `app.config.errorHandler`, or to the console
 * - `onChange`, `onSave`, `onEnter`, `onSubmit`, `onBeforeRender`,
 *   `onAfterRender` — calls `editor.handlers.set({ ... })` when a callback
 *   APPEARS or DISAPPEARS. Callback presence is load-bearing in core (an
 *   `onSubmit` turns Enter into serialize-and-submit; an `onSave` arms the
 *   change pipeline), so dropping the prop UNSETS the handler rather than
 *   leaving a stale one behind. Callback IDENTITY is always live — the adapter
 *   forwards to the latest render, so you never need to memoize them.
 * - `onSaveWithKey` — live like `onSave`: adding or removing it turns saving on or off
 *
 * `onBeforePaste`, `onError`, `onImageFailure`, `onThemeChange` and
 * `onContrastChange` always call the newest function. So do `resolveUser` and
 * `notifier`, but only when one was passed at creation: adding the first one later
 * needs a new editor. Take `notifier` away and the one from creation is called.
 *
 * When `recreateKey` changes, the old editor's last callbacks go to the config
 * it had before the change. A handler that reads the document id from a ref when
 * it runs still sees the new id. Read the id when you build the config, or use
 * `onSaveWithKey`.
 *
 * All other config is consumed once at editor creation.
 */
export interface UseBlokConfig extends Omit<BlokConfig, 'holder'> {
  /**
   * Called on every save, with the `recreateKey` of the editor that saved. Turns
   * saving on by itself. When `onSave` is given too, `onSave` runs first.
   */
  onSaveWithKey?(saved: SavedWithKey): void;
  /** Editor content width mode. Synced reactively after mount via `editor.width.set()`. */
  width?: EditorWidth;
}

/** Props for the `BlokContent` component. */
export interface BlokContentProps {
  /** The Blok editor instance from `useBlok`. Pass null before it is ready. */
  editor: Blok | null;
}

/**
 * Composable that creates and manages a Blok editor instance.
 *
 * @param config - reactive config source (ref/getter), all `BlokConfig` props except `holder`
 * @param recreateKey - reactive value whose identity change destroys and recreates the editor
 * @returns a ref to the live Blok instance, or null before ready / after destroy
 *
 * @example
 * ```ts
 * const editor = useBlok(() => ({ tools, data, readOnly: false }));
 * ```
 */
export declare function useBlok(
  config: MaybeRefOrGetter<UseBlokConfig>,
  recreateKey?: MaybeRefOrGetter<unknown>
): Ref<Blok | null>;

/**
 * Component that provides the DOM mount point for a Blok editor. Renders a
 * `<div>` and adopts the editor's detached holder into it.
 */
export declare const BlokContent: DefineComponent<BlokContentProps>;

/** Props for the `BlokTitle` component. Other attributes fall through to its `<div>`. */
export interface BlokTitleProps {
  /** The Blok editor instance, or null while it is not ready. */
  editor: Blok | null;
}

/**
 * Places the editor's page title in a `<div>` of your own, through `editor.title.mount`.
 * The editor needs `pageTitle` set: this component only moves the title.
 * On unmount the title goes back above the first block. Slot content is not rendered.
 *
 * @example
 * ```ts
 * h(BlokTitle, { editor: editorRef.value?.instance ?? null })
 * ```
 */
export declare const BlokTitle: DefineComponent<BlokTitleProps>;

/** Props for the `Breadcrumbs` component: the core `Breadcrumbs` options without `holder`. Other attributes fall through to its `<div>`. */
export type BreadcrumbsProps = Omit<BreadcrumbsOptions, 'holder'>;

/**
 * Notion's breadcrumb bar in a `<div>` of your own: the core `Breadcrumbs`,
 * kept in step with the props. A new or edited `trail` array is drawn in place; a new
 * `trail` function is read again. `pages` hooks are read live. A change to
 * `look`, `navigator`, `label`, `messages` or `nonce` rebuilds the bar.
 * Slot content is not rendered.
 *
 * @example
 * ```ts
 * h(Breadcrumbs, { trail, pages: { href: (id) => `/p/${id}` }, label: 'Workspace' })
 * ```
 */
export declare const Breadcrumbs: DefineComponent<BreadcrumbsProps>;

/**
 * Props for `<BlokEditor>` — every `UseBlokConfig` option except the callbacks
 * surfaced as emits (`onReady`/`onChange`/`onSave`/`onSaveWithKey`/`onAfterRender`/`onThemeChange`/`onContrastChange`),
 * plus `recreateKey`. The return-valued transform hooks (`onBeforeRender`,
 * `onBeforePaste`) stay props. Any extra attribute falls through to the container.
 */
export interface BlokEditorProps
  extends Partial<Omit<UseBlokConfig, 'onReady' | 'onChange' | 'onSave' | 'onSaveWithKey' | 'onAfterRender' | 'onThemeChange' | 'onContrastChange'>> {
  /** Changing this prop's identity destroys and recreates the editor. */
  recreateKey?: unknown;
  /** Short for `i18n.locale`. It wins over the one in `i18n`, and changes the language in place. */
  locale?: string;
}

/** Events emitted by `<BlokEditor>`. */
export interface BlokEditorEmits {
  /** The editor became ready — fires once with the live instance. */
  (event: 'ready', instance: Blok): void;
  /** Raw block mutation channel (core `onChange`). */
  (event: 'change', payload: { api: API; event: BlockMutationEvent | BlockMutationEvent[] }): void;
  /**
   * Full serialized content on every change (notification half). An edit still
   * unsaved when `recreateKey` changes goes to the listener of the old key. An
   * inline template handler reads refs when it runs, so `docId` in it is the new
   * one by then. Listen to `save-with-key`, or bind a function made for one id:
   * `:onSave="saveTo(docId)"`.
   */
  (event: 'save', data: OutputData): void;
  /** Every save, after `save`, with the `recreateKey` of the editor that saved. */
  (event: 'save-with-key', saved: SavedWithKey): void;
  /**
   * Two-way `v-model:data` update half. Not fired for the old editor's last edit
   * when `data` changed together with `recreateKey`: the model holds the next
   * document by then. Listen to `save` for that edit.
   */
  (event: 'update:data', data: OutputData): void;
  /** Fires after the editor finishes (re-)rendering (core `onAfterRender`). */
  (event: 'after-render', api: API): void;
  /** Fires when the resolved theme changes (core `onThemeChange`). */
  (event: 'theme-change', resolvedTheme: ResolvedTheme): void;
  /** Fires when the resolved contrast changes (core `onContrastChange`). */
  (event: 'contrast-change', resolvedContrast: ResolvedContrast): void;
  /** Fires after a batch render completes (core `blocks:rendered`). */
  (event: 'blocks-rendered', payload: BlocksRenderedPayload): void;
  /** Fires for each block rendered into the DOM (core `block:rendered`). */
  (event: 'block-rendered', payload: BlockRenderedPayload): void;
}

/** The instance surface exposed via a template ref on `<BlokEditor>`. */
export interface BlokEditorExposed {
  /** The live Blok instance, or null before ready. */
  instance: Blok | null;
  /** Serialize the current content (undefined until ready). */
  save(): Promise<OutputData> | undefined;
  /** Ask before an in-app navigation (see `Blok.confirmLeave`). Resolves true until ready. */
  confirmLeave(): Promise<boolean>;
  /** Move the caret into the editor. */
  focus(atEnd?: boolean): void;
  /**
   * Replace the editor content (undefined until ready).
   *
   * Safe to mix with a controlled `data` prop: the rendered document becomes
   * the adapter's content baseline once the call lands, so a later `data`
   * change back to the previous document still re-renders instead of being
   * deduped against a baseline the editor no longer reflects. Recorded only on
   * the resolved path — a failed render leaves the editor on its previous
   * content.
   */
  render(data: OutputData): Promise<void> | undefined;
  /** Removes all content. Like `render`, safe to mix with a controlled `data` prop. */
  clear(): Promise<void>;
  /** Sets read-only mode, or toggles it without `state`. Resolves to the new state, or false until ready. */
  setReadOnly(state?: boolean): Promise<boolean>;
}

/**
 * The blessed all-in-one component for embedding Blok in Vue. Wires `useBlok`
 * and `BlokContent`, exposes the live instance (see {@link BlokEditorExposed}),
 * and forwards fallthrough attributes to the editor container.
 *
 * @example
 * ```vue
 * <BlokEditor :tools="tools" v-model:data="data" theme="dark" @ready="onReady" />
 * ```
 */
export declare const BlokEditor: DefineComponent<
  BlokEditorProps,
  BlokEditorExposed,
  unknown,
  Record<string, never>,
  Record<string, never>,
  unknown,
  unknown,
  BlokEditorEmits
>;

/** Injection key holding app-wide Blok defaults (merged under per-instance props). */
export declare const BLOK_DEFAULT_CONFIG: InjectionKey<Partial<UseBlokConfig>>;

/**
 * Registers app-wide Blok defaults in the current component's provide scope
 * (call inside a parent component's `setup`). Mirrors Angular's `provideBlok`.
 * `tools` and `migrations` are merged by name with the instance's own.
 */
export declare function provideBlok(defaults: Partial<UseBlokConfig>): void;

/**
 * Reads the app-wide Blok defaults from the nearest `provideBlok` (or `{}`).
 * Mirrors React's `useBlokDefaults`. Call inside `setup`.
 */
export declare function useBlokDefaults(): Partial<UseBlokConfig>;

/**
 * Injection key carrying the LIVE editor instance down to everything
 * `BlokContent` renders — including every `createVueBlock` block, because
 * `<Teleport>` preserves the component render context.
 */
export declare const BLOK_EDITOR_INSTANCE: InjectionKey<Readonly<ShallowRef<Blok | null>>>;

/**
 * The live Blok instance a component is rendered inside, as a ref (null before
 * it exists). Inside a `createVueBlock` block this is the block's OWN editor, so
 * `useBlocks(useBlokInstance())` works with no host plumbing — and makes a
 * container block reactive to its own child tree. Call it inside `setup`.
 */
export declare function useBlokInstance(): Readonly<ShallowRef<Blok | null>>;

/**
 * A plain, serializable view of one block in the tree. Snapshot-volatile: every
 * read allocates a fresh node and `contentIds` is derived per read — depend on
 * the `id`, don't stash the node.
 */
export interface BlockNode {
  id: string;
  type: string;
  parentId: string | null;
  contentIds: readonly string[];
}

/** Where to place the caret within a block. */
export interface CaretTarget {
  position?: 'start' | 'end' | 'default';
  offset?: number;
}

/** Where to place a block among its siblings. */
export type InsertPosition = 'start' | 'end' | { before: string } | { after: string };

/** Spec for {@link UseBlocksApi.insert}. */
export interface InsertSpec {
  type?: string;
  data?: BlockToolData;
  parentId?: string | null;
  position?: InsertPosition;
  focus?: boolean;
  replace?: boolean;
  id?: string;
  tunes?: { [name: string]: BlockTuneData };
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

/** Where to move an existing block. */
export type MoveTarget = { before: string } | { after: string } | { toIndex: number };

/**
 * Reactive, id/parentId-relative view of the block tree returned by
 * {@link useBlocks}. Reads are reactive (re-run inside a `computed`/template on
 * `block changed`); mutators delegate to the editor's `blocks` API.
 *
 * This is the SAME 28-method surface React's `useBlocks` exposes — both adapters
 * are thin reactivity wrappers over one shared `createBlocksApiForEditor` core,
 * so the surfaces are identical and cannot drift.
 */
export interface UseBlocksApi {
  getById(id: string): BlockNode | null;
  getChildren(parentId: string | null): BlockNode[];
  /**
   * Insert one block; returns the created node or null when rejected (unknown
   * tool type, dangling `parentId`, or a `replace` whose target is missing). An
   * explicit `id` that already exists is insert-if-absent (returns the existing
   * node, creates nothing). Atomic — one undo step. The returned node is
   * {@link BlockNode}-volatile; read it now, don't put it in a dep array.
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
   * (returns `[]`, opens no transaction).
   */
  insertMany(specs: InsertSpec[]): BlockNode[];
  /**
   * Insert a pre-built NESTED subtree in ONE atomic operation (one undo step).
   * Each {@link TreeInsertSpec} node becomes a block; its `children` are inserted
   * nested under it (recursively, in array order). Placement is root-only: the
   * root node's `parentId`/`position` position the whole subtree; nested children
   * ignore those fields. A dangling root `parentId` (or a colliding explicit id)
   * is rejected — nothing is inserted and `null` is returned. Returns the root
   * {@link BlockNode}.
   */
  insertTree(spec: TreeInsertSpec): BlockNode | null;
  /**
   * Convert a Markdown string to blocks and insert them ADDITIVELY at a position,
   * WITHOUT clearing the document. Async: the converter is lazy-loaded, so
   * `await` the returned promise. The whole batch is one atomic undo step.
   * `parentId` nests the import (top-level converted blocks are reparented under
   * it); a dangling `parentId` (re-checked after the async convert) and a
   * converter failure both return `[]`. Returns all created {@link BlockNode}s in
   * document order. `config` is forwarded to the converter (gfm/toolMap/onUnknownNode/title).
   */
  insertMarkdown(
    markdown: string,
    options?: { parentId?: string | null; position?: InsertPosition; config?: MarkdownImportConfig }
  ): Promise<BlockNode[]>;
  /**
   * Serialize the WHOLE document to a Markdown string — the outbound twin of
   * core's `blocks.exportMarkdown` (and the read-side counterpart of the additive
   * {@link insertMarkdown}). Async: the serializer is lazy-loaded. Markdown cannot
   * express every block, so some structure is dropped (table `colspan`/`rowspan`,
   * heading columns). Returns `''` for an empty document. Pre-ready: `''`.
   * `title: true` writes the page title first, as core's does.
   */
  exportMarkdown(options?: { title?: boolean }): Promise<string>;
  /**
   * Move `id` to a flat slot, as a single operation. No-op when `id` is unknown.
   * For a relative `{ before|after }` target it is also a no-op when the ref is
   * `id` itself, a descendant of `id`, OR does not exist. A `{ toIndex }` target
   * is an absolute flat index, clamped into range. Subtree-aware: a block with
   * descendants relocates its WHOLE subtree (relative targets only — an absolute
   * `{ toIndex }` of a block with descendants is a graceful no-op).
   *
   * Parent-adoption side effect: `before`/`after` make the moved block a SIBLING
   * of the ref — it adopts the ref's parent. Use {@link nest}/{@link unnest} to
   * change the parent without choosing a sibling slot. Returns void.
   */
  move(id: string, target: MoveTarget): void;
  /**
   * Nest `id` (and its whole subtree) under `parentId`, as one undo step.
   * Graceful no-op when either id is unknown, when `parentId === id`, or when
   * `parentId` is a DESCENDANT of `id`. Column boundary caveat: nesting a block
   * that lives inside a `column` (or into one) is a GRACEFUL no-op. Returns void.
   */
  nest(id: string, parentId: string): void;
  /**
   * Promote `id` (and its subtree) to root, as one undo step. Graceful no-op when
   * the id is unknown or already at root. Same column-boundary caveat as
   * {@link nest}. Returns void.
   */
  unnest(id: string): void;
  /**
   * Remove a block by id. DESTRUCTIVE: deletes the block AND its entire subtree
   * (all transitive descendants), deepest-first so a container's children aren't
   * promoted to root. The whole cascade is one undo step. Unknown id is a silent
   * no-op. Returns void.
   */
  remove(id: string): void;
  /**
   * Update a block's data and/or tunes by id. Delegates to core's async
   * `blocks.update`, which forms its OWN undo step (not wrapped in `transact`).
   * Unknown id is a silent no-op; a rejected update is swallowed. Returns void.
   */
  update(id: string, data?: BlockToolData, tunes?: { [name: string]: BlockTuneData }): void;
  /**
   * Convert a block to another type ("turn into") by id. Delegates to core's
   * async `blocks.convert`; both tools must provide a `conversionConfig` or core
   * rejects (swallowed → graceful no-op). Unknown id is a silent no-op. Returns void.
   */
  convert(
    id: string,
    newType: string,
    dataOverrides?: BlockToolData,
    options?: { caret?: CaretTarget }
  ): void;
  /**
   * Run `fn` as a single atomic undo step: every mutation it makes is grouped
   * into one history entry. (`insert`/`insertMany`/`nest`/`unnest`/`remove`
   * already wrap themselves; use this to group several calls.) Returns void.
   */
  transact(fn: () => void): void;
  /**
   * Run `fn` as one atomic operation NOT captured in the undo history — for
   * silent auto-repair a user's undo should never step through. Mutations inside
   * still emit reactively. Pre-ready it just runs `fn`.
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
   * The absolute flat index of a block by id, or null when unknown. Unknown ids
   * return null silently (no console warn). Pre-ready: null.
   */
  getBlockIndex(id: string): number | null;
  /**
   * Read a block's current `data` and `tunes` by id WITHOUT mutating anything —
   * the synchronous last-extracted view. Unknown id returns null. Pre-ready: null.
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
   * Replace the WHOLE document with blocks parsed from an HTML string — delegates
   * to core's `renderFromHTML`. Unlike {@link insertMarkdown} (additive), this
   * CLEARS existing content first. Async. Pre-ready: resolves immediately (no-op).
   */
  renderFromHTML(html: string): Promise<void>;
  /**
   * Insert a flat array of already-serialized {@link OutputBlockData} (the
   * `save()` shape) directly, honoring each block's `parent`/`content` links. One
   * atomic undo step. Returns the created nodes; pre-ready: `[]` (no insert).
   */
  insertOutputData(blocks: OutputBlockData[], options?: { index?: number }): BlockNode[];
  /**
   * Atomically split a block: update `currentBlockId` with `currentBlockData` and
   * insert a new `newBlockType` block at `insertIndex`, as ONE undo step.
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
   * `blocks.insertInsideParent`. A dangling `parentId` is a no-op returning `null`;
   * `childData` defaults to an empty paragraph. Returns the created node. Pre-ready: `null`.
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
   * Replace the WHOLE document with blocks parsed from saved {@link OutputData} —
   * delegates to core's `blocks.render`. CLEARS existing content first (a
   * document-LOAD primitive). Async. Pre-ready: resolves immediately (no-op).
   */
  render(data: OutputData): Promise<void>;
  /**
   * Remove EVERY block from the document — delegates to core's `blocks.clear`. A
   * document-reset primitive (pairs with {@link render}). Async. Pre-ready:
   * resolves immediately (no-op).
   */
  clear(): Promise<void>;
  /**
   * Whether a Yjs sync (undo/redo) is currently in progress — the Vue mirror of
   * core's `blocks.isSyncingFromYjs`. A METHOD (not a property) so it reads the
   * LIVE flag at call time. Pre-ready: `false`.
   */
  isSyncingFromYjs(): boolean;
}

/**
 * Composable exposing a reactive, id/parentId-relative view of the block tree
 * for connection ops (insert/move/nest/unnest/remove) — the "everything is a
 * block" tree, manipulated without flat-index math. Mirrors React's `useBlocks`.
 *
 * @param editor - the Blok instance (value/ref/getter), or null before ready
 * @param options - reactivity options; see {@link UseBlocksOptions.within}
 *
 * @example
 * ```ts
 * const editor = useBlok(() => ({ tools }));
 * const blocks = useBlocks(editor);
 * blocks.transact(() => {
 *   const created = blocks.insert({ type: 'paragraph', parentId: 'toggle-1', position: 'end' });
 *   blocks.move(created!.id, { after: 'sibling-2' });
 * });
 * ```
 */
export declare function useBlocks(
  editor: MaybeRefOrGetter<Blok | null>,
  options?: UseBlocksOptions
): UseBlocksApi;

/** Options for {@link useBlocks}. */
export interface UseBlocksOptions {
  /**
   * Invalidate reads only for changes inside the subtree rooted at this block id
   * (the block itself or any descendant). Omit — or pass `null` — for the
   * document-wide default.
   *
   * This bounds REACTIVITY, not reads: the returned API still sees the whole
   * tree, so a scoped consumer can still `getById` anything. Reach for it in a
   * container block that renders only its own children — unscoped, such a block
   * invalidates on every keystroke anywhere in the document, and a page of N
   * containers turns one keystroke into N re-renders.
   *
   * Accepted as a value, ref or getter (like `editor`) and read at EMIT time, so
   * changing it takes effect immediately with no re-subscription.
   *
   * A change whose block cannot be placed in the tree (a removal that emits
   * after the block is gone) counts as in-scope: skipping it would leave a
   * container rendering a child that no longer exists.
   *
   * @example
   * ```ts
   * // A container block invalidating only for its own subtree.
   * const blocks = useBlocks(useBlokInstance(), { within: () => block.id });
   * ```
   */
  within?: MaybeRefOrGetter<string | null>;
}

/** Options accepted by {@link useBlokReady}. */
export interface UseBlokReadyOptions {
  /**
   * Restrict the wait to editors mounted inside this element. Accepts the
   * template ref you already hold on the container (or a getter); it is
   * re-read on every readiness change, so a ref that fills in on mount is
   * picked up.
   *
   * Omit it to observe every editor on the page. Passing it while it still
   * resolves to null reports NOT ready — an unresolved scope must never fall
   * back to the page-global one.
   */
  within?: MaybeRefOrGetter<Element | null | undefined>;
  /**
   * `'ready'` (default) settles when each editor has finished booting.
   * `'rendered'` also waits for its content to be in the DOM and re-arms on
   * every post-boot re-render.
   */
  settleOn?: 'ready' | 'rendered';
}

/**
 * Composable exposing the live readiness of the Blok editors in a DOM scope as
 * a boolean ref. Mirrors React's `useBlokReady` and Angular's
 * `injectBlokReady` — all three wrap the same core registry, so they cannot
 * drift.
 *
 * The ref starts `false` and takes its first real reading on mount, once the
 * template ref has filled in. Editors mounted later re-close the gate, and with
 * `settleOn: 'rendered'` so does every re-render. A scope holding no editors is
 * ready.
 *
 * @param options - scope and readiness depth
 *
 * @example
 * ```ts
 * const list = ref<HTMLElement | null>(null);
 * const ready = useBlokReady({ within: list, settleOn: 'rendered' });
 * ```
 */
export declare function useBlokReady(options?: UseBlokReadyOptions): Readonly<ShallowRef<boolean>>;

/** One field of a {@link CreateVueBlockSpec.propSchema}. */
export interface PropSchemaEntry {
  default: unknown;
  values?: readonly unknown[];
}

/**
 * Declarative data shape. Its keys are EXACTLY the keys `save()` returns to Yjs
 * (a cleared field is written as its default, never dropped).
 */
export type PropSchema = Record<string, PropSchemaEntry>;

/**
 * One child's decoration: attribute name -> value. `null`/`undefined` removes
 * the attribute; a boolean or number is stringified (so `false` writes
 * `data-active="false"`, which CSS can select, rather than dropping the hook).
 */
export type ChildAttributes = Record<string, string | number | boolean | null | undefined>;

/** The `BlockChildren` per-child decorator (see {@link VueBlockRenderProps.BlockChildren}). */
export type ChildAttributesFn = (child: BlockAPI, index: number) => ChildAttributes;

/**
 * Every STATIC member of core's block-tool contract a Vue block may declare for
 * itself. `toolbox` and `isReadOnlySupported` are excluded — the factory owns
 * them.
 */
export type BlockToolStatics = Omit<BlockToolConstructable, 'toolbox' | 'isReadOnlySupported'>;

/** Context handed to a Vue block's `setup` (the only data write path is `commit`). */
export interface VueBlockRenderProps<Data, Config = Record<string, unknown>> {
  /** Reactive, frozen snapshot of the block data. Read `data.value`; never mutate. */
  data: ShallowRef<Readonly<Data>>;
  /** The ONLY data write path: merge a partial patch and sync once. */
  commit: (patch: Partial<Data>) => void;
  /** This block's per-block API. */
  block: BlockAPI;
  /**
   * The EDITOR-level API this block belongs to (`api.blocks`, `api.caret`…) —
   * the same object a vanilla tool receives. For a reactive view of the tree
   * pair `useBlocks` with `useBlokInstance()` instead; the api is not reactive.
   */
  api: API;
  /**
   * Reactive read-only flag. Read `readOnly.value` in render to disable editing.
   * Toggled IN PLACE by core's read-only switch (no remount, ephemeral state
   * survives). Honor it — a block that ignores it stays interactive when the
   * editor is read-only.
   */
  readOnly: Readonly<ShallowRef<boolean>>;
  /**
   * The tool's options from your `tools` map. Read `config.value` in render: a
   * changed option reaches a mounted block in place. A function in it always
   * calls the one you pass now.
   */
  config: Readonly<ShallowRef<Readonly<Partial<Config>>>>;
  /**
   * Engine-owned child slot — render `h(BlockChildren)` for a container block.
   * Accepts one optional prop, `childAttributes: ChildAttributesFn`, applied to
   * each child's HOLDER after mounting (named hooks instead of positional
   * `:nth-child()` CSS). Holders stay DIRECT children of the slot; attributes
   * the callback stops producing are removed on the next pass.
   *
   * A second prop, `childContentAttributes: ChildAttributesFn`, is the same
   * decoration applied one level IN — on each child's
   * `[data-blok-element-content]` wrapper instead of its holder. Blok's
   * decoration law blesses both, and a container needs both: the holder is the
   * child's outer box (rails, indices, hover states), the content wrapper is
   * where the child's own text box begins, which is what a numbered rail or a
   * connector line has to align to. Reach for it instead of walking Blok's
   * wrapper chain from a holder hook (`[data-step] >
   * [data-blok-element-content] > …`) — those selectors encode engine DOM in host
   * CSS and break when that structure changes. A child whose DOM has not
   * committed yet is stamped on the next pass.
   */
  BlockChildren: Component;
  /**
   * Attach this to the element the +/drag toolbar should vertically center on:
   * `h('div', { ref: ctx.toolbarAnchorRef })`. The Vue-native way to answer
   * core's `getToolbarAnchorElement`, which is otherwise a
   * `(host, block) => Element` hook resolved OUTSIDE the render tree — so
   * pointing at an element you render meant inventing a data attribute and
   * `querySelector`-ing for it.
   *
   * A container block whose own chrome is not editable needs an anchor: with
   * none, core centers the toolbar on the first `[contenteditable]` under the
   * host, which for a container is its FIRST CHILD BLOCK — parking the +/drag
   * handles halfway down, beside content that has a toolbar of its own.
   *
   * The ref is stable across renders and outranks the spec's
   * `getToolbarAnchorElement` while it holds a MOUNTED element; once the element
   * unmounts or detaches, the declared hook takes over again, so the toolbar is
   * never positioned against a stale node. A ref placed on a child COMPONENT is
   * resolved through its `$el`. Leave it unattached to keep core's default.
   */
  toolbarAnchorRef: (element: Element | ComponentPublicInstance | null) => void;
}

/**
 * First argument of the tool hooks core calls outside Vue (`onPaste`, `merge`,
 * `renderSettings` and so on). Built for each call, so its values are current
 * then. Do not keep it.
 */
export interface VueBlockToolContext<Data, Config = Record<string, unknown>> {
  /** The block data now. Never mutate it, use `commit`. */
  data: Readonly<Data>;
  /** Merge a partial patch into the data. */
  commit: (patch: Partial<Data>) => void;
  /** This block's per-block API. */
  block: BlockAPI;
  /** The editor-level API. */
  api: API;
  /** True while the block takes no edits. */
  readOnly: boolean;
  /** The tool's options from your `tools` map. */
  config: Readonly<Partial<Config>>;
}

/** Something Vue draws: `h(Icon, { size: 16 })`, or a component without props. */
export type VueToolboxContent = VNode | Component;

/** A toolbox entry whose `icon` and `title` may be drawn by Vue. */
export type VueToolboxConfigEntry = Omit<ToolboxConfigEntry, 'icon' | 'title'> & {
  /** Markup, or something Vue draws. Vue draws it once, as markup. */
  icon?: string | VueToolboxContent;
  /**
   * Text that core translates, or something Vue draws. A component stays live,
   * so it can follow your own i18n. Set `titleKey` with it, for search. Needs
   * `useBlok` or `<BlokEditor>`.
   */
  title?: string | VueToolboxContent;
};

export type VueToolboxConfig = VueToolboxConfigEntry | VueToolboxConfigEntry[];

/** What {@link CreateVueBlockSpec.viewSetup} gets: no write path, and no flag that is always true. */
export type VueBlockViewProps<Data, Config = Record<string, unknown>> = Omit<
  VueBlockRenderProps<Data, Config>,
  'commit' | 'readOnly'
>;

/** Spec for {@link createVueBlock}. Authored as a `.ts` render function (no SFC). */
export interface CreateVueBlockSpec<Data = BlockToolData, Config = Record<string, unknown>> {
  type: string;
  /** Its entry, or entries, in the toolbox. `icon` and `title` may be drawn by Vue. */
  toolbox?: VueToolboxConfig;
  propSchema: PropSchema;
  setup: (props: VueBlockRenderProps<Data, Config>) => () => unknown;
  /**
   * Draws the block instead of `setup` while the editor is read-only. A switch
   * replaces the component, so its local state is lost. Without it, `setup`
   * stays and `readOnly` flips in place.
   */
  viewSetup?: (props: VueBlockViewProps<Data, Config>) => () => unknown;
  /**
   * Static members of core's tool contract, forwarded verbatim onto the
   * generated tool class (`ownsChildren`, `keepsChildrenOnEnter`,
   * `conversionConfig`, `pasteConfig`, `sanitize`, `shortcut`, `upgradeData`…).
   *
   * `keepsChildrenOnEnter` is the per-tool Enter policy: declare it and Enter on
   * this container's empty LAST child creates the new line INSIDE it instead of
   * escaping to the container's parent (Blok's default, which is Notion's
   * callout behaviour). It is policy the DOM cannot express — a callout renders
   * the same nested-blocks slot as a column yet wants the escape — so a layout
   * container (a card, a `steps` block) had to hijack the editor-global
   * `config.onEnter` before it existed.
   */
  statics?: BlockToolStatics;
  /**
   * The element the +/drag toolbar should vertically center on — core's
   * `getToolbarAnchorElement` hook, resolved against the block's host on every
   * call. Return `null`/`undefined` to keep core's default positioning.
   */
  getToolbarAnchorElement?: (host: HTMLElement, block: BlockAPI) => HTMLElement | null | undefined;
  /**
   * Enter (or Cmd/Ctrl+Enter) on this block while it is the keyboard
   * navigation target — core's `onNavigationEnter` hook. Return true when the
   * block handled it (e.g. opened a link); omit it, or return false, to let
   * core put the caret in the block.
   * @param event - the Enter keydown
   * @param block - this block's per-block API
   */
  onNavigationEnter?: (event: KeyboardEvent, block: BlockAPI) => boolean;
  /**
   * Cmd/Ctrl+Enter on this block while it is selected — core's
   * `onNavigationActivate` hook (open a page, start a viewer). Return true
   * when it acted. Without it, Cmd+Enter goes to `onNavigationEnter`, except in
   * read-only.
   * @param event - the keydown
   * @param block - this block's per-block API
   */
  onNavigationActivate?: (event: KeyboardEvent, block: BlockAPI) => boolean;
  /**
   * Space with only this block selected — core's `onNavigationFullScreen`
   * hook. Return true when the full-screen view opened.
   * @param block - this block's per-block API
   */
  onNavigationFullScreen?: (block: BlockAPI) => boolean;
  /**
   * Up and Down into rows this block draws itself — core's `onNavigationStep`
   * hook. Return true when the block picked or moved a row, or, for `holds`,
   * still holds the pick an arrow made.
   * @param move - what the arrow asks
   * @param block - this block's per-block API
   */
  onNavigationStep?: (move: NavigationStep, block: BlockAPI) => boolean;
  /**
   * Core's `isReadOnly` hook: true when this block takes no edits from the
   * user or an agent while the editor stays editable (no delete, move, merge,
   * nesting or undo into it). Asked on each gesture; a throw counts as true.
   * @param block - this block's per-block API
   */
  isReadOnly?: (block: BlockAPI) => boolean;
  /**
   * Core's `isDataReadOnly` hook: true when only this block's own data is
   * frozen and its children stay open. A throw counts as true.
   * @param block - this block's per-block API
   */
  isDataReadOnly?: (block: BlockAPI) => boolean;
  /**
   * Core's `onPaste` hook: fill this block from pasted content that
   * `statics.pasteConfig` claimed (a tag, a file or a pattern). Write the data
   * with `context.commit`. Without this hook core ignores `pasteConfig`.
   * @param context - this block, see {@link VueBlockToolContext}
   * @param event - what was pasted
   */
  onPaste?: (context: VueBlockToolContext<Data, Config>, event: PasteEvent) => void;
  /**
   * Core's `merge` hook: Backspace at the start of the next block joins it to
   * this one. Commit the joined data before you return. Without this hook, or
   * without an editable field to hold the caret, nothing can be joined.
   */
  merge?: (context: VueBlockToolContext<Data, Config>, data: Partial<Data>) => void;
  /** Core's `validate` hook. Return false to leave the block out of the saved document. */
  validate?: (context: VueBlockToolContext<Data, Config>, data: Data) => boolean;
  /** Core's `renderSettings` hook: this block's own items in the block menu. Called each time it opens. */
  renderSettings?: (context: VueBlockToolContext<Data, Config>) => HTMLElement | MenuConfig;
  /** Core's `getContentOffset` hook: how far the content under the pointer is inset from the block's edges, in px. */
  getContentOffset?: (
    context: VueBlockToolContext<Data, Config>,
    hoveredElement: Element
  ) => { left: number; right?: number } | undefined;
  /** Core's `onNavigationEscape` hook: Escape with the caret in a block inside this one. Return true to take the key. */
  onNavigationEscape?: (context: VueBlockToolContext<Data, Config>, event: KeyboardEvent) => boolean;
  /** Core's `pageHeaderActions` hook: buttons for the row over the page title. Asked only of a page's first block. */
  pageHeaderActions?: (context: VueBlockToolContext<Data, Config>) => PageHeaderAction[];
  /**
   * Core's `confirmDelete` hook, asked before a user deletes the block. Return
   * false to keep it. A throw or a rejection deletes it. `blockIds` are the top
   * blocks the delete removes.
   */
  confirmDelete?: (context: VueBlockToolContext<Data, Config>, blockIds: string[]) => boolean | Promise<boolean>;
  /** Core's `contentBlockIds` hook: the blocks under this one that "Duplicate without content" leaves out. */
  contentBlockIds?: (context: VueBlockToolContext<Data, Config>) => string[];
  /** Core's `isLocked` hook: true while the user has locked this block. A throw counts as true. */
  isLocked?: (context: VueBlockToolContext<Data, Config>) => boolean;
  onRendered?: (block: BlockAPI) => void;
  /**
   * Fired ONCE per block instance, after the teleport's FIRST commit — the
   * first moment this block's rendered DOM exists (and, for a container, the
   * moment `BlockChildren` has adopted the child holders). `onRendered` cannot
   * mean that: core calls `rendered()` in the same tick as `render()`, before
   * Vue has drawn anything.
   *
   * It is also the create-vs-restore signal: `context.origin` says whether the
   * author just made this block (`user`/`api`/`convert`) or the document is
   * being re-materialised (`load`/`replay`/`paste`), so a container can seed its
   * default children here exactly once.
   *
   * To observe OTHER blocks settling — e.g. before placing the caret in a child
   * you just inserted — listen for the `block:childrenMounted` editor event
   * instead: `api.events.on('block:childrenMounted', ({ blockId, childIds }) => …)`.
   */
  onMounted?: (block: BlockAPI, context: VueBlockMountedContext) => void;
  /**
   * The SEEDING hook: `onMounted`, narrowed to a genuine creation. Fired ONCE
   * per block instance, after the teleport's first commit, and only when the
   * author just made this block (`origin` of `user`, `api` or `convert`) —
   * never for a `load`/`replay`/`paste` restore, and never for the off-tree
   * `probe` instance core builds to read a tool's default data.
   *
   * Prefer it over hand-testing `context.origin` in `onMounted`: the intuitive
   * `origin === 'user'` check is wrong — it drops `api.blocks.insert(...)` and
   * turn-into, so the container comes up empty for every path except a
   * keystroke.
   * @example
   * ```ts
   * onCreated: (block, { api }) => {
   *   if (block.getChildren().length === 0) {
   *     api.blocks.insertInsideParent(block.id);
   *   }
   * }
   * ```
   */
  onCreated?: (block: BlockAPI, context: VueBlockMountedContext) => void;
  /** `event` tells where the block came from and whether it moved with a group. */
  onMoved?: (block: BlockAPI, event: MoveEvent) => void;
  /** `removal.deleted` is true when a local edit deleted the block (see BlockTool.removed). */
  onRemoved?: (block: BlockAPI, removal?: { deleted: boolean }) => void;
}

/**
 * Second argument of {@link CreateVueBlockSpec.onMounted} and
 * {@link CreateVueBlockSpec.onCreated}.
 */
export interface VueBlockMountedContext {
  /**
   * Why this block instance was constructed. CREATION origins (`user`, `api`,
   * `convert`) mean the author just made it, so seeding default children is
   * correct; RESTORE origins (`load`, `replay`, `paste`) mean the document
   * already says what the children are. `probe` is an off-tree instance built
   * only to read a tool's default data and must not touch the block tree.
   * Defaults to `'api'`.
   */
  origin: BlockOrigin;
  /**
   * Set only with `origin: 'replay'`: `'history'` is this client's own undo or
   * redo, `'remote'` is a peer's change. Work only the acting client should do
   * belongs to `'history'`.
   */
  replaySource?: 'history' | 'remote';
  /** The editor-level API (`api.blocks`, `api.caret`, `api.events`…). */
  api: API;
}

/**
 * Author a first-party Vue block: returns a `BlockToolConstructable` registered
 * exactly like a vanilla tool (`tools: { type: { class: createVueBlock(...) } }`).
 * The factory owns the mutation-free host, a frozen defaults-filled data mirror,
 * and a reactive snapshot the component reads; it bridges Blok's block lifecycle
 * to Vue (in-place `setData`, complete-mirror `save`, deterministic unmount).
 *
 * @example
 * ```ts
 * const Callout = createVueBlock<{ text: string }>({
 *   type: 'callout',
 *   propSchema: { text: { default: '' } },
 *   setup({ data, commit }) {
 *     return () => h('aside', { onClick: () => commit({ text: 'hi' }) }, data.value.text);
 *   },
 * });
 * ```
 */
export declare function createVueBlock<Data = BlockToolData, Config = Record<string, unknown>>(
  spec: CreateVueBlockSpec<Data, Config>
): BlockToolConstructable;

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

/** An inline tool as its Vue code sees it: the argument of `setup`, and what {@link useInlineTool} returns. */
export interface InlineToolHandle<Config = Record<string, unknown>, State = void> {
  /** Whether the selection has the format. Read `active.value`. */
  active: Readonly<ShallowRef<boolean>>;
  /** The tool's options from your `tools` map. A changed value reaches the tool. */
  config: Readonly<ShallowRef<Readonly<Partial<Config>>>>;
  /** The editor. Undefined when a test builds the tool without one. */
  api: API | undefined;
  /** Null when the spec has no `mark`. */
  mark: InlineToolMarkOps<State> | null;
}

/** Static members of core's inline tool contract. The rest have a field of their own in the spec. */
export type InlineToolStatics = Pick<
  InlineToolConstructable,
  'describe' | 'allowCaretShortcut' | 'replacesToolbar' | 'tetheredMenu' | 'nativeCaretShortcut' | 'hydrate'
>;

/** What {@link createVueInlineTool} takes. */
export interface CreateVueInlineToolSpec<Config = Record<string, unknown>, State = void> {
  /** The tool's name, used when the class runs outside `useBlok` and `<BlokEditor>`. */
  type: string;
  /** Its label in the toolbar. */
  title?: string;
  /** Its key in `toolNames` of your i18n messages. The default is `type`. */
  titleKey?: string;
  /** For example `CMD+SHIFT+H`. */
  shortcut?: string;
  /** Draws the icon. Returns a render function, as in `createVueBlock`. */
  setup: (tool: InlineToolHandle<Config, State>) => () => VNodeChild;
  /** The format, as data. It gives the action, the active state and the sanitizer rules. */
  mark?: MarkSpec<State>;
  /** Your own action on the selected range. It wins over `mark`. */
  surround?: (range: Range, api: API | undefined) => void;
  /** Your own active state. It wins over `mark`. */
  checkState?: (selection: Selection | null, api: API | undefined) => boolean;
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

/**
 * The inline tool around this component. Call it in the `setup` of any
 * component inside the icon that `createVueInlineTool` draws.
 */
export declare function useInlineTool<Config = Record<string, unknown>, State = void>(): InlineToolHandle<Config, State>;

/** What {@link createVueInlineTool} returns: a class for the `tools` map. */
export type VueInlineTool<State = void> = (new (options: InlineToolConstructorOptions) => InlineTool) &
  InlineToolStatics & {
    readonly __isBlokVueInlineTool: true;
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
 * Makes an inline tool whose toolbar icon is drawn by Vue. The icon lives in
 * the tree of `BlokContent`, so provide/inject and plugins reach it. Core
 * destroys the tool when the toolbar closes, and that unmounts the icon.
 * @param spec - see {@link CreateVueInlineToolSpec}
 */
export declare function createVueInlineTool<Config = Record<string, unknown>, State = void>(
  spec: CreateVueInlineToolSpec<Config, State>
): VueInlineTool<State>;
