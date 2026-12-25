import type { BlokConfig, BlockToolData, OutputBlockData, OutputData, LooseOutputData } from '@bloklabs/core';
import type { BlocksToHtmlOptions } from '@bloklabs/core/view';
import type { BlockAPI, BlockOrigin, BlockToolConstructable, MenuConfig, MoveEvent, NavigationStep, PageHeaderAction, PasteEvent, ToolboxConfigEntry } from '@bloklabs/core';
import type { InlineToolConstructable, SanitizerConfig } from '@bloklabs/core';
import type { API, MarkSnapshot, MarkSpec } from '@bloklabs/core';
import type { Blok, EditorWidth, BlockRenderedPayload, BlocksRenderedPayload } from '@bloklabs/core';
import type { BreadcrumbsOptions } from '@bloklabs/core';
import type { BlockTuneData } from '@bloklabs/core';
import type { MarkdownImportConfig } from '@bloklabs/core/markdown';
import type React from 'react';

// Host-i18n bridge (#41): the direction/normalization helpers re-exported by
// the runtime index. Bare `@bloklabs/core/locales` resolves to the core's own
// self-contained declaration, so this stays free of any `../src` reference.
export { getDirection, normalizeLocale } from '@bloklabs/core/locales';

/** What `onSaveWithKey` gets. */
export interface SavedWithKey {
  /** The whole document, as `onSave` gets it. */
  data: OutputData;
  /**
   * The `deps` array the saving editor was built with, or undefined when it had
   * none. After a document switch it still names the old document, while your
   * own ref or store names the new one.
   */
  recreateKey: React.DependencyList | undefined;
}

/**
 * Configuration for the useBlok hook.
 * Accepts all BlokConfig properties except `holder`, plus the React-only `width` and `onSaveWithKey` props.
 *
 * Reactive props (sync after mount without recreation). `hideToolbar`,
 * `toolbarPosition`, `inlineToolbar`, `theme`, `contrast`, `width` and
 * `style.tokens` go back to the default of core when they are taken away.
 * `placeholder` keeps its last text; pass `false` to clear it. While more than
 * one editor is open, the page keeps its last light or dark look when `theme`
 * goes back to `auto`; pass `light` or `dark` to change it:
 * - `readOnly` — calls `editor.readOnly.set(value)`; the object form also
 *   syncs `hideControls` via `editor.readOnly.set(enabled, { hideControls })`
 * - `hideToolbar` — calls `editor.toolbar.setHidden(value)`
 * - `toolbarPosition` — calls `editor.toolbar.setPosition(value)`
 * - `inlineToolbar` — calls `editor.tools.setInlineToolbar(value)` (arrays
 *   are compared by content, so a re-created literal is a no-op)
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
 * - `data` — re-renders via `editor.render(value)` when the content changes
 *   (deep-equal–deduped and serialized; seeds the initial content at creation)
 * - `onChange`, `onSave`, `onEnter`, `onSubmit`, `onBeforeRender`,
 *   `onAfterRender` — calls `editor.handlers.set({ ... })` when a callback
 *   APPEARS or DISAPPEARS. Callback presence is load-bearing in core (an
 *   `onSubmit` turns Enter into serialize-and-submit; an `onSave` arms the
 *   change pipeline), so dropping the prop UNSETS the handler rather than
 *   leaving a stale one behind. Callback IDENTITY is always live — the adapter
 *   forwards to the latest render, so you never need to memoize them.
 * - `onSaveWithKey` — live like `onSave`: adding or removing it turns saving on or off
 * - `onError`, `onBeforePaste`, `onImageFailure`, `resolveUser`,
 *   `onThemeChange`, `onContrastChange`, `notifier` — a new function replaces
 *   the old one. `resolveUser` and `notifier` must be set when the editor is
 *   created; adding one later has no effect.
 *
 * When `deps` change, the old editor's last save goes to the `onSave` it had
 * before the change. A handler that reads the document id from a ref or a store
 * when it runs still sees the new id. Use `onSaveWithKey` there.
 *
 * All other config is consumed once at editor creation.
 */
export interface UseBlokConfig extends Omit<BlokConfig, 'holder'> {
  /**
   * Called on every save, with the `deps` of the editor that saved. Turns saving
   * on by itself. When `onSave` is given too, `onSave` runs first.
   */
  onSaveWithKey?(saved: SavedWithKey): void;
  /** Editor content width mode. Synced reactively after mount. */
  width?: EditorWidth;
}

/**
 * Props for the BlokContent component.
 * Renders a `<div>` that becomes the Blok editor's DOM mount point.
 * Passes through all standard HTML div attributes.
 */
/**
 * Every prop key `BlokEditor` routes into the editor config. Any other prop is
 * spread onto the container `<div>` as a DOM attribute, so a host that filters
 * props itself (an SSR wrapper, a design-system shim, a test double) must read
 * the split from here. A hand-copied list drifts silently: the copy keeps
 * passing unit tests while production sends a real config key to the DOM.
 *
 * Typed as `keyof UseBlokConfig` rather than a literal tuple on purpose — a
 * transcribed tuple in this file would be the same hand-copy this export
 * exists to delete.
 */
export declare const USE_BLOK_CONFIG_KEYS: readonly (keyof UseBlokConfig)[];

export interface BlokContentProps extends React.HTMLAttributes<HTMLDivElement> {
  /** The Blok editor instance from useBlok. Null during SSR or before initialization. */
  editor: Blok | null;
}

/**
 * React hook that creates and manages a Blok editor instance.
 *
 * @param config - Editor configuration (all BlokConfig props except `holder`)
 * @param deps - Optional dependency array. When any dep changes, the editor is destroyed and recreated. Keep each value referentially stable (primitives or useMemo-stable objects) so the editor isn't recreated every render. Reserve it for true identity changes (e.g. the document id): tool-config functions are re-bound to the latest render's closure automatically, and non-function config values of `createReactBlock` tools are pushed to mounted blocks in place — neither belongs in deps.
 * @returns The Blok editor instance, or null during SSR / before initialization.
 *
 * @example
 * ```tsx
 * const editor = useBlok({
 *   tools: defaultTools,
 *   data: savedData,
 *   readOnly: false,
 *   onChange: (api, event) => console.log(event),
 * });
 * ```
 */
export function useBlok(
  config: UseBlokConfig,
  deps?: React.DependencyList
): Blok | null;

/**
 * Component that provides the DOM mount point for a Blok editor.
 * Renders a `<div>` and adopts the editor's DOM tree into it.
 *
 * @example
 * ```tsx
 * <BlokContent editor={editor} className="my-editor" />
 * ```
 */
export declare const BlokContent: React.ForwardRefExoticComponent<BlokContentProps & React.RefAttributes<HTMLDivElement>>;

/**
 * Props for the BlokTitle component.
 * Div attributes pass through. Children are not rendered: the div belongs to Blok.
 */
export type BlokTitleProps = {
  /** The Blok editor instance, or null while it is not ready. */
  editor: Blok | null;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>;

/**
 * Places the editor's page title in a div of your own, through `editor.title.mount`.
 * The editor needs `pageTitle` set: this component only moves the title.
 * On unmount the title goes back above the first block.
 *
 * @example
 * ```tsx
 * const [editor, setEditor] = useState<Blok | null>(null);
 * <BlokTitle editor={editor} />
 * <BlokEditor ref={setEditor} pageTitle />
 * ```
 */
export declare const BlokTitle: React.ForwardRefExoticComponent<BlokTitleProps & React.RefAttributes<HTMLDivElement>>;

/**
 * Props for the Breadcrumbs component: the core `Breadcrumbs` options
 * without `holder` (the component's div), plus div attributes.
 * Children are not rendered: the div belongs to Blok.
 */
export type BreadcrumbsProps = Omit<BreadcrumbsOptions, 'holder'> & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>;

/**
 * Notion's breadcrumb bar in a div of your own: the core `Breadcrumbs`, kept
 * in step with the props. A changed `trail` array is drawn in place, also one
 * edited in place. A new `trail` function is read again, so keep its identity stable (`useCallback`). `pages`
 * hooks are read live. A change to `look`, `navigator`, `label`, `messages` or
 * `nonce` rebuilds the bar.
 *
 * @example
 * ```tsx
 * <Breadcrumbs
 *   trail={trail}
 *   pages={{ children: (id) => api.children(id), href: (id) => `/p/${id}` }}
 *   label="Workspace"
 * />
 * ```
 */
export declare const Breadcrumbs: React.ForwardRefExoticComponent<BreadcrumbsProps & React.RefAttributes<HTMLDivElement>>;

/**
 * Props for the BlokEditor component — all useBlok config (except `onReady`,
 * re-typed to receive the ready instance) plus every standard HTML div attribute
 * (forwarded to the container, like `BlokContent`) and an optional `deps` list
 * that forces recreation when changed. `style`/`onChange` keep editor-config meaning.
 */
export interface BlokEditorProps
  extends Omit<UseBlokConfig, 'onReady'>,
    Omit<React.HTMLAttributes<HTMLDivElement>, 'style' | 'onChange' | 'onError' | 'onSubmit'> {
  /**
   * When any value changes, the editor is destroyed and recreated. Keep each
   * value referentially stable (primitives or useMemo-stable objects) — a dep
   * whose identity changes every render recreates the editor each time.
   * Reserve it for true identity changes (e.g. the document id): tool-config
   * functions and `createReactBlock` config values stay live without it.
   */
  deps?: React.DependencyList;
  /** Test id forwarded to the editor container element (via data-testid). */
  'data-testid'?: string;
  /** Called once the editor is ready, with the live Blok instance (ref is also committed). */
  onReady?: (editor: Blok) => void;
  /**
   * Library-neutral shorthand for the active locale — a plain BCP-47 string the
   * host owns and updates. Normalized and routed to `editor.i18n.update` in
   * place. Shorthand for `i18n={{ locale }}` (wins if both are set); pair with
   * the re-exported `getDirection` / `normalizeLocale` to compute `dir`.
   */
  locale?: string;
  /**
   * Called after a batch render completes (core `blocks:rendered` event). The
   * declarative analog of `ref.current.on('blocks:rendered', …)` — mirrors the
   * Vue/Angular adapters' rendered-lifecycle outputs.
   */
  onBlocksRendered?: (payload: BlocksRenderedPayload) => void;
  /** Called for each block rendered into the DOM (core `block:rendered` event). */
  onBlockRendered?: (payload: BlockRenderedPayload) => void;
}

/**
 * The recommended all-in-one React component. Wires useBlok + BlokContent and
 * forwards a ref to the live Blok instance (null before the editor is ready).
 *
 * Don't wrap this component in `styled()` or any HOC that reserves the `theme`
 * prop — styled-components claims `theme` for its own `ThemeProvider`, so it
 * never reaches the editor and theme sync silently breaks. Render it directly
 * and style the container via `className`.
 *
 * @example
 * ```tsx
 * const ref = useRef<Blok | null>(null);
 * <BlokEditor ref={ref} tools={tools} data={data} theme="dark" />;
 * ```
 */
export declare const BlokEditor: React.ForwardRefExoticComponent<
  BlokEditorProps & React.RefAttributes<Blok | null>
>;

/**
 * A typed, null-safe imperative handle for a `<BlokEditor>`. Its methods safely
 * no-op until the editor is ready, so consumers don't re-declare a
 * `forwardRef`/`useImperativeHandle` with `?.` guards. Attach via
 * `<BlokEditor ref={handle.ref} />`.
 *
 * `current` / `isReady` are imperative reads (they do NOT trigger a re-render
 * when readiness flips — use `useBlokReady` for that); `current` is the escape
 * hatch to the full editor API beyond the shortcuts below.
 */
export interface BlokEditorHandle {
  /** Ref callback to attach to `<BlokEditor ref={handle.ref} />`. Stable across renders. */
  readonly ref: React.RefCallback<Blok | null>;
  /** The live editor instance, or null before ready / after unmount. */
  readonly current: Blok | null;
  /** True once the editor is ready (the ref has been populated). */
  readonly isReady: boolean;
  /** Focus the editor. Returns whether focus landed; `false` (no-op) before ready. */
  focus(atEnd?: boolean): boolean;
  /**
   * Clear all content. Resolves immediately (no-op) before ready. Safe to mix
   * with a controlled `data` prop: the adapter's content baseline is updated
   * once the clear lands, so setting `data` back to a document the editor itself
   * emitted re-renders it instead of being dismissed as an echo.
   */
  clear(): Promise<void>;
  /** Serialize the current content, or resolve to `null` before ready. */
  save(): Promise<OutputData | null>;
  /** Ask before an in-app navigation (see `Blok.confirmLeave`). Resolves `true` before ready. */
  confirmLeave(): Promise<boolean>;
  /**
   * Render new content in place. Resolves immediately (no-op) before ready. Safe
   * to mix with a controlled `data` prop: the rendered document becomes the
   * adapter's content baseline, so a later `data` change back to the previous
   * document still re-renders.
   */
  render(data: OutputData | LooseOutputData): Promise<void>;
  /** Set or toggle read-only mode. Resolves to the resulting state; `false` (no-op) before ready. */
  setReadOnly(state?: boolean): Promise<boolean>;
}

/**
 * Returns a stable, null-safe {@link BlokEditorHandle} for a `<BlokEditor>`.
 *
 * @example
 * ```tsx
 * const blok = useBlokHandle();
 * <BlokEditor ref={blok.ref} tools={tools} data={data} />;
 * <button onClick={() => blok.focus()}>Focus</button>;
 * ```
 */
export declare function useBlokHandle(): BlokEditorHandle;

/**
 * Registers app-wide Blok defaults for every `useBlok` / `<BlokEditor>` rendered
 * beneath it. Per-instance config overrides these. The `tools` registry and the
 * `migrations` map are merged by name (shared entries compose with per-instance
 * additions) rather than replaced. Mirrors Vue's and Angular's `provideBlok`.
 *
 * @example
 * ```tsx
 * <BlokProvider defaults={{ theme: 'dark', tools: sharedTools }}>
 *   <App />
 * </BlokProvider>
 * ```
 */
export declare function BlokProvider(props: {
  defaults: Partial<UseBlokConfig>;
  children?: React.ReactNode;
}): React.ReactElement;

/** Reads the app-wide Blok defaults from the nearest `BlokProvider` (or `{}`). */
export declare function useBlokDefaults(): Partial<UseBlokConfig>;

/**
 * The live Blok instance a component is rendered inside, or null before it
 * exists. Inside a `createReactBlock` component this is the block's OWN editor —
 * `createPortal` preserves the component tree's context — so
 * `useBlocks(useBlokInstance())` works with no host plumbing, and makes a
 * container block reactive to its own child tree (`useBlocks` re-renders on the
 * editor's `block changed` event). Outside a `BlokContent`/`BlokEditor` subtree
 * it returns null.
 */
export declare function useBlokInstance(): Blok | null;

/**
 * A plain, serializable view of one block in the tree.
 *
 * Snapshot-volatile: every read allocates a fresh `BlockNode`, and `contentIds`
 * is DERIVED per read from the children that currently name this block as parent
 * (it is not a stored field). Read a node in render and re-read after a change —
 * don't stash one in a `useMemo`/`useEffect` dependency array expecting stable
 * identity; depend on the `id` instead.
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
   * insert from React must not steal focus from wherever the user is typing.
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
   * so an effect that re-runs won't create duplicates.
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
   * (returns `[]`, opens no transaction). Like `insert`, the returned nodes are
   * fresh-snapshot volatile — read them now, don't stash them in dep arrays.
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
   * is fresh-snapshot volatile — read it now, don't stash it in a dep array.
   */
  insertTree(spec: TreeInsertSpec): BlockNode | null;
  /**
   * Convert a Markdown string to blocks and insert them ADDITIVELY at a
   * position, WITHOUT clearing the document (unlike core's `importMarkdown` /
   * `renderFromHTML`, which replace the whole document). This is the React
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
   * don't stash them in dep arrays.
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
   * the React-surface counterpart of core's `transactWithoutCapture`. Use for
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
   * {@link splitBlock} (whose `insertIndex` is absolute) without the ref. Unknown
   * ids return null silently (no console warn). Pre-ready: null.
   */
  getBlockIndex(id: string): number | null;
  /**
   * Read a block's current `data` and `tunes` by id WITHOUT mutating anything —
   * the synchronous last-extracted view (the same snapshot clipboard ops use).
   * Makes a client-side duplicate composable from the hook alone: read a node,
   * then `insert({ type, data, tunes, position })`, no ref escape hatch. Unknown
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
   * {@link BlockNode}, fresh-snapshot volatile — read it now, don't stash it in a
   * dep array. Pre-ready: `null`.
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
   * Whether a Yjs sync (undo/redo) is currently in progress — the React mirror of
   * core's `blocks.isSyncingFromYjs`. A METHOD (not a property) so it reads the
   * LIVE flag at call time even though the api handle is memoized. Use it to skip
   * cleanup that would fight Yjs state during an undo/redo. Pre-ready: `false`.
   */
  isSyncingFromYjs(): boolean;
}

/**
 * React hook exposing an id/parentId-relative, reactive view of the block tree.
 * Re-renders whenever the editor emits 'block changed' — including programmatic
 * `nest`/`unnest` reparents, which Blok surfaces as a structural mutation.
 *
 * Reactivity contract: reads refresh ONLY in response to the editor's
 * 'block changed' event. A mutation that advances the editor state WITHOUT
 * emitting it (a tool that mutates its own data without a sync, say) would leave
 * these reads frozen on the previous snapshot until the next emission. The
 * built-in mutators here all route through paths that emit, so this only bites
 * out-of-band tool writes.
 *
 * Pre-ready contract: while `editor` is null (before `useBlok` resolves) the
 * returned API is a stable handle — `insert`/`getById` return `null`,
 * `getChildren` returns `[]`, and the mutators (`move`/`nest`/`unnest`/`remove`/
 * `update`/`convert`/`insertMany`) are no-ops. The one exception is `transact`,
 * which still RUNS its callback even when the editor is null (it is `fn => fn()`)
 * — so it is NOT a pure no-op like the others. Calls made before the editor is
 * ready are otherwise silently dropped, so guard on a non-null editor (or
 * render-gate on it) when an insert must not be lost.
 *
 * Referential stability: the returned API object is stable across renders (it
 * only changes when `editor` does), but each `getById`/`getChildren` call
 * allocates fresh `BlockNode` objects/arrays from a live snapshot. Read them in
 * render and re-read after a change — do NOT put a `getById`/`getChildren`
 * result (or the api handle) in a `useMemo`/`useEffect` dependency array
 * expecting it to change identity per mutation; depend on the node `id`s instead.
 *
 * @param editor - the Blok instance from useBlok, or null before it is ready
 * @param options - reactivity options; see {@link UseBlocksOptions.within}
 */
export declare function useBlocks(editor: Blok | null, options?: UseBlocksOptions): UseBlocksApi;

/** Options for {@link useBlocks}. */
export interface UseBlocksOptions {
  /**
   * Re-render only for changes inside the subtree rooted at this block id (the
   * block itself or any descendant). Omit — or pass `null` — for the
   * document-wide default.
   *
   * This bounds REACTIVITY, not reads: the returned API still sees the whole
   * tree, so a scoped consumer can still `getById` anything. Reach for it in a
   * container block that renders only its own children — unscoped, such a block
   * re-renders on every keystroke anywhere in the document, and a page of N
   * containers turns one keystroke into N re-renders.
   *
   * A change whose block cannot be placed in the tree (a removal that emits
   * after the block is gone) counts as in-scope: skipping it would leave a
   * container rendering a child that no longer exists.
   *
   * @example
   * // A container block re-rendering only for its own subtree.
   * const blocks = useBlocks(useBlokInstance(), { within: block.id });
   */
  within?: string | null;
}

// ---------------------------------------------------------------------------
// Scoped readiness (useBlokReady)
// ---------------------------------------------------------------------------

/** Options accepted by {@link useBlokReady}. */
export interface UseBlokReadyOptions {
  /**
   * Restrict the wait to editors mounted inside this element. Accepts the ref
   * you already hold on the container; it is re-read on every readiness
   * change, so a ref that attaches after the first render is picked up.
   *
   * Omit it to observe every editor on the page.
   */
  within?: React.RefObject<Element | null> | Element | null;
  /**
   * `'ready'` (default) settles when each editor has finished booting.
   * `'rendered'` also waits for its content to be in the DOM and re-arms on
   * every post-boot re-render.
   */
  settleOn?: 'ready' | 'rendered';
}

/**
 * Live readiness of the Blok editors in a DOM scope.
 *
 * Returns `false` until every editor inside `within` is settled, and keeps
 * following the scope afterwards: editors mounted later re-close the gate, and
 * with `settleOn: 'rendered'` so does each re-render. A scope holding no
 * editors is ready, so callers need no "nothing to wait for" special case.
 *
 * The first render always reports `false` — the scope element is not attached
 * yet, and over-waiting is safe while under-waiting is a bug.
 *
 * @param options - scope and readiness depth
 */
export declare function useBlokReady(options?: UseBlokReadyOptions): boolean;

// ---------------------------------------------------------------------------
// Block authoring (createReactBlock + portal host)
// ---------------------------------------------------------------------------

/** One field of a {@link CreateReactBlockSpec.propSchema}. */
export interface PropSchemaEntry {
  default: unknown;
  values?: readonly unknown[];
}

/**
 * Declarative data shape. Its keys are EXACTLY the keys `save()` returns to Yjs
 * (a cleared field is written as its default, never dropped).
 */
export type PropSchema = Record<string, PropSchemaEntry>;

/** Props handed to a React block's `component` (the only data write path is `commit`). */
export interface ReactBlockRenderProps<Data, Config = Record<string, unknown>> {
  /** Frozen snapshot of the block data. Re-rendered with a new value on change; never mutate. */
  data: Readonly<Data>;
  /**
   * The ONLY data write path: merge a partial patch and sync once. Idempotent —
   * a patch that changes nothing is a full no-op (no re-render, no change
   * event), so effects may safely echo current values without a guard.
   * `data` then holds the very objects you passed, so they keep their identity.
   */
  commit: (patch: Partial<Data>) => void;
  /** This block's per-block API. */
  block: BlockAPI;
  /**
   * The EDITOR-level API this block belongs to (`api.blocks`, `api.caret`,
   * `api.toolbar`…) — the same object a vanilla tool receives in its
   * constructor. For the reactive, id/parentId-relative view of the tree (and
   * to re-render when your own children change), pair `useBlocks` with
   * `useBlokInstance()` instead; the api handle itself is not reactive.
   */
  api: API;
  /**
   * Read-only flag. Toggled IN PLACE by core's read-only switch (no remount,
   * ephemeral state survives). Honor it — a block that ignores it stays
   * interactive when the editor is read-only.
   */
  readOnly: boolean;
  /**
   * The tool's `config` from the consumer's `tools` map (adapter-internal keys
   * stripped) — the first-class channel for host props (permissions, CDN/upload
   * URLs, locale…). LIVE under `useBlok`/`BlokEditor`: functions always call
   * the latest render's closure, and changed non-function values are pushed to
   * mounted blocks in place — config values never belong in `deps`.
   */
  config: Readonly<Partial<Config>>;
  /** Engine-owned child slot — render `<BlockChildren />` for a container block. */
  BlockChildren: React.ComponentType<BlockChildrenProps>;
  /**
   * Attach this to the element the +/drag toolbar should vertically center on:
   * `<div ref={toolbarAnchorRef}>`. The React-native way to answer core's
   * `getToolbarAnchorElement`, which is otherwise a `(host, block) => Element`
   * hook resolved OUTSIDE the component tree — so pointing at an element you
   * render meant inventing a data attribute and `querySelector`-ing for it.
   *
   * A container block whose own chrome is not editable needs an anchor: with
   * none, core centers the toolbar on the first `[contenteditable]` under the
   * host, which for a container is its FIRST CHILD BLOCK — parking the +/drag
   * handles halfway down, beside content that has a toolbar of its own.
   *
   * The ref is stable across renders and outranks the spec's
   * `getToolbarAnchorElement` while it holds a MOUNTED element; once the element
   * unmounts or detaches, the declared hook takes over again, so the toolbar is
   * never positioned against a stale node. Leave it unattached to keep core's
   * default positioning.
   */
  toolbarAnchorRef: (element: HTMLElement | null) => void;
}

/**
 * One child's decoration: attribute name -> value. `null`/`undefined` removes
 * the attribute; a boolean or number is stringified (so `false` writes
 * `data-active="false"`, which CSS can select, rather than dropping the hook).
 */
export type ChildAttributes = Record<string, string | number | boolean | null | undefined>;

/** Props of the engine-owned {@link ReactBlockRenderProps.BlockChildren} slot. */
export interface BlockChildrenProps {
  /**
   * Per-child decoration, applied to each child's HOLDER after the holders are
   * mounted. Named hooks (`data-step-index`, `data-active`…) replace positional
   * `:nth-child()` CSS over Blok's holders, which breaks the moment a child is
   * inserted, removed or reordered. The holders stay DIRECT children of the slot
   * (core requires that for hierarchy reparenting and caret navigation), so
   * decoration is attributes, never wrapper elements. Attributes the callback
   * stops producing are removed on the next pass.
   *
   * Writing on a child's holder is inert by design; the guarantee stops at the
   * holder and its `[data-blok-element-content]` wrapper — writing AT or BELOW a
   * child's tool root DOES score as that child's edit.
   */
  childAttributes?: (child: BlockAPI, index: number) => ChildAttributes;
  /**
   * The same per-child decoration, applied one level IN: on each child's
   * `[data-blok-element-content]` wrapper instead of its holder. Core's
   * child-holder decoration law blesses both, and a container needs both — the
   * holder is the child's outer box (rails, indices, hover states), while the
   * content wrapper is where the child's own text box begins, which is what a
   * numbered rail or a connector line has to align to.
   *
   * Reach for it instead of walking Blok's wrapper chain from a holder hook
   * (`[data-step] > [data-blok-element-content] > …`): those selectors encode
   * engine DOM structure in host CSS and break the moment that structure changes.
   * With a named hook the selector is one flat attribute.
   *
   * Same cleanup and same inertness as `childAttributes`. A child whose DOM has
   * not committed yet (a portal-rendered block, on the first pass) has no wrapper
   * to write to and is stamped on the next pass.
   */
  childContentAttributes?: (child: BlockAPI, index: number) => ChildAttributes;
}

/**
 * Every STATIC member of core's block-tool contract a React block may declare
 * for itself. `toolbox` and `isReadOnlySupported` are excluded — the factory
 * owns them.
 */
export type BlockToolStatics = Omit<BlockToolConstructable, 'toolbox' | 'isReadOnlySupported'>;

/**
 * Props handed to a React block's `viewComponent` (the read-only renderer):
 * the entry props minus `commit` (no write path) and `readOnly` (always true).
 */
export type ReactBlockViewProps<Data, Config = Record<string, unknown>> = Omit<
  ReactBlockRenderProps<Data, Config>,
  'commit' | 'readOnly'
>;

/** A toolbox entry whose `icon`/`title` may be a React element instead of a string. */
export type ReactToolboxConfigEntry = Omit<ToolboxConfigEntry, 'icon' | 'title'> & {
  /**
   * Toolbox icon. Accepts the markup string core consumes directly, or the same
   * React element rendered in the block body — the factory serializes elements
   * to markup once (lazily, cached), so icons are never duplicated as parallel
   * raw SVG strings. Without a DOM (SSR) the element is returned as-is and
   * serialization retries on the next browser-side access.
   */
  icon?: string | React.ReactElement;
  /**
   * Toolbox label. A plain string is translated by core through the
   * `toolNames.*` namespace. A ReactElement instead renders live in the host's
   * React tree (via the editor's shared BlockPortalHost), so the label tracks
   * the host's OWN i18n — no mirroring strings into Blok's dictionary. Pair a
   * ReactElement title with `titleKey` so multilingual search still resolves an
   * English term. Requires `useBlok`/`BlokEditor` (which wires the portal
   * registry); with vanilla core a ReactElement title is dropped.
   */
  title?: string | React.ReactElement;
};

/** Toolbox config for React blocks: single entry or several variants. */
export type ReactToolboxConfig = ReactToolboxConfigEntry | ReactToolboxConfigEntry[];

/**
 * First argument of the tool hooks core calls outside React (`onPaste`,
 * `merge`, `renderSettings`…). Built for each call, so `data`, `config` and
 * `readOnly` are current then. Do not keep it.
 */
export type ReactBlockToolContext<Data, Config = Record<string, unknown>> = Pick<
  ReactBlockRenderProps<Data, Config>,
  'data' | 'commit' | 'block' | 'api' | 'readOnly' | 'config'
>;

/** Spec for {@link createReactBlock}. */
export interface CreateReactBlockSpec<
  Data extends BlockToolData = BlockToolData,
  Config = Record<string, unknown>
> {
  type: string;
  toolbox?: ReactToolboxConfig;
  propSchema: PropSchema;
  component: React.ComponentType<ReactBlockRenderProps<Data, Config>>;
  /**
   * Optional read-only renderer: rendered INSTEAD of `component` while the
   * editor is read-only, so blocks need no display-vs-edit ternary. Toggling
   * read-only swaps renderers (ephemeral state does not survive the swap);
   * omit it to keep the single-component in-place toggle.
   */
  viewComponent?: React.ComponentType<ReactBlockViewProps<Data, Config>>;
  /**
   * Static members of core's tool contract, forwarded verbatim onto the
   * generated tool class (`ownsChildren`, `keepsChildrenOnEnter`,
   * `conversionConfig`, `pasteConfig`, `sanitize`, `shortcut`, `upgradeData`…)
   * — the single channel for everything core reads off the CLASS rather than
   * the instance.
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
   * `getToolbarAnchorElement` hook, resolved against this block's host element
   * on every call. A container block whose own chrome is not editable needs it:
   * with no anchor, core centers the toolbar on the first `[contenteditable]`
   * under the host, which for a container is its FIRST CHILD BLOCK. Return
   * `null`/`undefined` (or omit) to keep core's default.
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
   * when it acted. Without it, Cmd+Enter goes to `onNavigationEnter`, but not
   * in read-only.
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
   * @param context - this block, see {@link ReactBlockToolContext}
   * @param event - what was pasted
   */
  onPaste?: (context: ReactBlockToolContext<Data, Config>, event: PasteEvent) => void;
  /**
   * Core's `merge` hook: Backspace at the start of the next block joins it to
   * this one. Commit the joined data before returning. Without this hook, or
   * without an editable field to hold the caret, the block cannot be merged into.
   * @param context - this block, see {@link ReactBlockToolContext}
   * @param data - the data of the block that goes away
   */
  merge?: (context: ReactBlockToolContext<Data, Config>, data: Partial<Data>) => void;
  /**
   * Core's `validate` hook, asked on save. Return false to leave this block
   * out of the saved document.
   * @param context - this block, see {@link ReactBlockToolContext}
   * @param data - the data about to be saved
   */
  validate?: (context: ReactBlockToolContext<Data, Config>, data: Data) => boolean;
  /**
   * Core's `renderSettings` hook: this block's own items for the block menu.
   * Called each time the menu opens.
   * @param context - this block, see {@link ReactBlockToolContext}
   */
  renderSettings?: (context: ReactBlockToolContext<Data, Config>) => HTMLElement | MenuConfig;
  /**
   * Core's `getContentOffset` hook: how far the content under the pointer is
   * inset from the block's edges, in px, so the toolbar can sit closer to it.
   * @param context - this block, see {@link ReactBlockToolContext}
   * @param hoveredElement - the element under the pointer
   */
  getContentOffset?: (context: ReactBlockToolContext<Data, Config>, hoveredElement: Element) => { left: number; right?: number } | undefined;
  /**
   * Core's `onNavigationEscape` hook: Escape with the caret in a block inside
   * this one, nearest container first. Return true to take the key.
   * @param context - this block, see {@link ReactBlockToolContext}
   * @param event - the Escape keydown
   */
  onNavigationEscape?: (context: ReactBlockToolContext<Data, Config>, event: KeyboardEvent) => boolean;
  /**
   * Core's `pageHeaderActions` hook: buttons for the row over the page title.
   * Asked only of the page's first block. Return [] for none.
   * @param context - this block, see {@link ReactBlockToolContext}
   */
  pageHeaderActions?: (context: ReactBlockToolContext<Data, Config>) => PageHeaderAction[];
  /**
   * Core's `confirmDelete` hook, asked before the user's delete. Return false
   * to keep the block. A throw or a rejection deletes it.
   * @param context - this block, see {@link ReactBlockToolContext}
   * @param blockIds - the top blocks the delete removes, this one among them
   */
  confirmDelete?: (context: ReactBlockToolContext<Data, Config>, blockIds: string[]) => boolean | Promise<boolean>;
  /**
   * Core's `contentBlockIds` hook: ids of the blocks under this one that are
   * its content. The block menu then offers "Duplicate without content".
   * @param context - this block, see {@link ReactBlockToolContext}
   */
  contentBlockIds?: (context: ReactBlockToolContext<Data, Config>) => string[];
  /**
   * Core's `isLocked` hook: true while the user has locked this block. Its
   * menu then leaves out Duplicate, Move to and Delete. A throw counts as true.
   * @param context - this block, see {@link ReactBlockToolContext}
   */
  isLocked?: (context: ReactBlockToolContext<Data, Config>) => boolean;
  onRendered?: (block: BlockAPI) => void;
  /**
   * Fired ONCE per block instance, after the portal's FIRST commit — the first
   * moment this block's rendered DOM exists (and, for a container, the moment
   * `<BlockChildren />` has adopted the child holders). `onRendered` cannot mean
   * that: core calls `rendered()` in the same tick as `render()`, before React
   * has drawn anything.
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
  onMounted?: (block: BlockAPI, context: ReactBlockMountedContext) => void;
  /**
   * The SEEDING hook: `onMounted`, narrowed to a genuine creation. Fired ONCE
   * per block instance, after the portal's first commit, and only when the
   * author just made this block (`origin` of `user`, `api` or `convert`) —
   * never for a `load`/`replay`/`paste` restore, and never for the off-tree
   * `probe` instance core builds to read a tool's default data.
   *
   * Prefer it over hand-testing `context.origin` in `onMounted`: the intuitive
   * `origin === 'user'` check is wrong — it drops `api.blocks.insert(...)` and
   * turn-into, so the container comes up empty for every path except a
   * keystroke.
   * @example
   * ```tsx
   * onCreated: (block, { api }) => {
   *   if (block.getChildren().length === 0) {
   *     api.blocks.insertInsideParent(block.id);
   *   }
   * }
   * ```
   */
  onCreated?: (block: BlockAPI, context: ReactBlockMountedContext) => void;
  /** `event` tells where the block came from and whether it moved with a group. */
  onMoved?: (block: BlockAPI, event: MoveEvent) => void;
  /** `removal.deleted` is true when a local edit deleted the block (see BlockTool.removed). */
  onRemoved?: (block: BlockAPI, removal?: { deleted: boolean }) => void;
}

/**
 * Second argument of {@link CreateReactBlockSpec.onMounted} and
 * {@link CreateReactBlockSpec.onCreated}.
 */
export interface ReactBlockMountedContext {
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
 * Author a first-party React block: returns a `BlockToolConstructable`
 * registered exactly like a vanilla tool (`tools: { type: createReactBlock(...) }`).
 * Every block renders through the editor's shared portal host INSIDE the React
 * tree that renders `BlokContent`/`BlokEditor`, so app-level context (themes,
 * design-system providers, stores) reaches block components with no bridge, and
 * fresh render closures reach them with no editor recreation.
 *
 * @example
 * ```tsx
 * const Callout = createReactBlock<{ text: string }>({
 *   type: 'callout',
 *   propSchema: { text: { default: '' } },
 *   component: ({ data, commit }) => (
 *     <aside onClick={() => commit({ text: 'hi' })}>{data.text}</aside>
 *   ),
 * });
 * ```
 */
export declare function createReactBlock<
  Data extends BlockToolData = BlockToolData,
  Config = Record<string, unknown>
>(spec: CreateReactBlockSpec<Data, Config>): BlockToolConstructable;

// ---------------------------------------------------------------------------
// Inline-tool authoring (createReactInlineTool)
// ---------------------------------------------------------------------------

/** Props handed to a React inline tool's `component` (its toolbar icon/UI). */
export interface ReactInlineToolRenderProps<Config = Record<string, unknown>> {
  /**
   * Whether the tool's formatting is active for the current selection —
   * derived from the spec's `checkState` every time the toolbar queries it.
   * Pushed IN PLACE (no remount), so the icon restyles live.
   */
  active: boolean;
  /**
   * The tool's `config` from the consumer's `tools` map (adapter-internal
   * keys stripped) — the channel for host props (palette, locale…).
   */
  config: Readonly<Partial<Config>>;
}

/** The spec's mark operations, bound to the live selection via `api.marks`. */
export interface InlineToolMarkOps<State = void> {
  /** Whether the whole selection currently carries the mark. */
  has(): boolean;
  /** Toggle the mark on the selection; returns true when now applied. */
  toggle(state?: State): boolean;
  /** Apply (or update in place) the mark on the selection. */
  apply(state?: State): HTMLElement[];
  /** Remove the mark from the selection. */
  remove(): HTMLElement[];
  /** Read the mark's current declared values at the selection. */
  read(): MarkSnapshot | null;
}

/**
 * Everything a React inline tool's component (and any component nested in it —
 * swatches, popovers) can reach via {@link useInlineTool} without prop-drilling.
 */
export interface InlineToolHandle<Config = Record<string, unknown>, State = void> {
  /** Live active state, same value as the component's `active` prop. */
  active: boolean;
  /** The tool's config, same value as the component's `config` prop. */
  config: Readonly<Partial<Config>>;
  /** The editor API handed to the tool's constructor (undefined outside core). */
  api: API | undefined;
  /**
   * Operations bound to the spec's `mark` — null when the spec declares no
   * mark or the editor api provides no `marks` surface.
   */
  mark: InlineToolMarkOps<State> | null;
}

/**
 * Reach the enclosing React inline tool from any component inside its
 * portaled UI: live `active` state, the tool `config`, the editor `api`, and
 * the spec's mark operations bound to the live selection.
 */
export declare function useInlineTool<Config = Record<string, unknown>, State = void>(): InlineToolHandle<Config, State>;

/**
 * Static members of core's inline tool contract that a React inline tool may
 * declare. The rest have their own field in the spec.
 */
export type InlineToolStatics = Pick<
  InlineToolConstructable,
  'describe' | 'allowCaretShortcut' | 'replacesToolbar' | 'tetheredMenu' | 'nativeCaretShortcut' | 'hydrate'
>;

/** Spec for {@link createReactInlineTool}. */
export interface CreateReactInlineToolSpec<Config = Record<string, unknown>, State = void> {
  /** Tool type name — the MenuConfig item name (fallback when the tools-map key is unavailable). */
  type: string;
  /** Optional toolbar item title (shown in overflow/search contexts). */
  title?: string;
  /**
   * Translation key for the toolbar label, resolved by core i18n as
   * `toolNames.{titleKey}` (or used verbatim when it contains a dot). Defaults
   * to `type`, so a custom tool localizes through the conventional
   * `toolNames.{type}` key (as built-in tools do) with no extra wiring.
   */
  titleKey?: string;
  /** The component rendered as the tool's toolbar icon/UI. */
  component: React.ComponentType<ReactInlineToolRenderProps<Config>>;
  /**
   * Declarative description of the wrapper this tool produces. When present,
   * `surround` (toggle), `checkState` (whole-range coverage) and `sanitize`
   * are derived from it — range-aware splitting, adjacent-run semantics and
   * the trailing-whitespace fix come from the editor's mark engine
   * (`api.marks`) with no DOM plumbing in the tool.
   */
  mark?: MarkSpec<State>;
  /**
   * Applies/removes the formatting on the LIVE selection's range (captured at
   * activation time). Receives the editor API as its second argument.
   * Takes precedence over the `mark` derivation.
   */
  surround?: (range: Range, api: API | undefined) => void;
  /**
   * Reports whether the formatting is active for the given selection.
   * Receives the editor API as its second argument.
   * Takes precedence over the `mark` derivation.
   */
  checkState?: (selection: Selection | null, api: API | undefined) => boolean;
  /** Keyboard shortcut (e.g. `CMD+SHIFT+C`). */
  shortcut?: string;
  /**
   * Inline sanitizer config declaring the markup this tool produces.
   * Defaults to the config derived from `mark` when one is declared.
   */
  sanitize?: SanitizerConfig;
  /** Whether the tool stays available in read-only mode. */
  isReadOnlySupported?: boolean;
  /**
   * Statics core reads off the tool class: `describe`, `allowCaretShortcut`,
   * `replacesToolbar`, `tetheredMenu`, `nativeCaretShortcut`, `hydrate`.
   * @example
   * ```ts
   * statics: { allowCaretShortcut: true }
   * ```
   */
  statics?: InlineToolStatics;
}

/**
 * Author a first-party React inline tool: returns an inline-tool
 * constructable registered exactly like a vanilla tool
 * (`tools: { color: createReactInlineTool(...) }`). The tool's toolbar icon is
 * a React component portaled through the editor's shared portal host INSIDE
 * the React tree that renders `BlokContent`/`BlokEditor` — app-level context
 * (themes, styled-components providers) reaches the icon with no
 * consumer-managed `createRoot`, and the inline toolbar's teardown unmounts it
 * deterministically (no leaked React roots).
 *
 * @example
 * ```tsx
 * const DescriptionColor = createReactInlineTool({
 *   type: 'descriptionColor',
 *   title: 'Text color',
 *   component: ({ active }) => <FontColorIcon active={active} />,
 *   mark: { tag: 'span', className: 'hl-description' },
 * });
 * ```
 */
export declare function createReactInlineTool<Config = Record<string, unknown>, State = void>(
  spec: CreateReactInlineToolSpec<Config, State>
): InlineToolConstructable & {
  readonly __isBlokReactInlineTool: true;
  readonly isInline: true;
  /** The tool's type name (also the default `titleKey`). */
  readonly type: string;
  readonly title: string | undefined;
  /** Translation key core resolves as `toolNames.{titleKey}`; defaults to `type`. */
  readonly titleKey: string;
  readonly shortcut: string | undefined;
  /** The declared mark spec, exposed so tools can be unit-tested without mocking the factory. */
  readonly mark: MarkSpec<State> | undefined;
  readonly sanitize: SanitizerConfig | undefined;
  readonly isReadOnlySupported: boolean;
};

/**
 * Tool-config key carrying the editor's portal registry into a
 * `createReactBlock` tool. Injected automatically by `useBlok`; exposed for
 * advanced setups that construct tools outside `useBlok`.
 */
export declare const BLOK_PORTAL_REGISTRY_CONFIG_KEY: '__blokPortalRegistry';

/**
 * Tool-config key carrying the name a react-block tool is registered under in
 * the consumer's `tools` map. Injected automatically by `useBlok`; routes live
 * tool-config updates to the tool's mounted blocks.
 */
export declare const BLOK_TOOL_NAME_CONFIG_KEY: '__blokToolName';

/** One mounted React block in the portal registry. */
export interface BlockPortalEntry {
  hostEl: HTMLElement;
  component: React.ComponentType<Record<string, unknown>>;
  props: Record<string, unknown>;
  /** Name the tool is registered under — routes per-tool live config updates. */
  toolName?: string;
}

/**
 * Per-editor registry of React blocks, shaped as an external store
 * (`subscribe`/`getSnapshot`) consumed by `BlockPortalHost` via
 * `useSyncExternalStore`. Snapshots are immutable and referentially stable
 * between mutations.
 */
export interface BlockPortalRegistry {
  register(id: string, entry: BlockPortalEntry): void;
  /**
   * Remove the entry for `id`. Pass the caller's own `hostEl` to make the
   * removal ownership-checked — the entry is deleted only when it is still the
   * one that host registered, so a superseded owner's late teardown can never
   * clobber a same-id re-register.
   */
  unregister(id: string, hostEl?: HTMLElement): void;
  setProps(id: string, props: Record<string, unknown>): void;
  /**
   * Replace the `config` prop of every entry registered under `toolName`, and
   * remember it so entries registered later start from the latest config.
   */
  setToolConfig(toolName: string, config: Record<string, unknown>): void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): ReadonlyMap<string, BlockPortalEntry>;
}

/** Create a fresh portal registry (one per editor instance). */
export declare function createBlockPortalRegistry(): BlockPortalRegistry;

/** Props for {@link BlockPortalHost}. */
export interface BlockPortalHostProps {
  registry: BlockPortalRegistry;
}

/**
 * The single shared render tree that portals each registered React block into
 * its Blok-owned host element. Mounted automatically by `BlokContent`; exposed
 * for advanced setups that manage the registry themselves.
 */
export declare function BlockPortalHost(props: BlockPortalHostProps): React.ReactElement;

/**
 * Props for {@link BlokView}. Beyond the render options below, any standard
 * `<div>` attribute (`id`, `style`, `data-*`, `aria-*`, event handlers, …) is
 * forwarded onto the single wrapper element.
 */
export interface BlokViewProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Saved document to display (strict or loose wire shape; nullish tolerated). */
  data: OutputData | LooseOutputData | null | undefined;
  /** View schema from `defineBlokSchema` — display under the composition that produced the document. */
  schema?: BlocksToHtmlOptions['schema'];
  /** Custom per-tool renderers; win over built-ins. */
  renderers?: BlocksToHtmlOptions['renderers'];
  /** Unknown-tool policy (default 'skip'). */
  onUnknownBlock?: BlocksToHtmlOptions['onUnknownBlock'];
  /** Stamp `data-blok-tool="<type>"` on each block root as a styling hook (pairs with the opt-in view stylesheet). */
  toolAttributes?: BlocksToHtmlOptions['toolAttributes'];
  /** Stamp `data-blok-id="<id>"` on each block root (list items on their `<li>`) for "copy link to block" deep links. */
  blockIds?: BlocksToHtmlOptions['blockIds'];
  /** Pure URL rewrite hook for block URLs + inline anchors, run before the unsafe-scheme strip. */
  transformUrl?: BlocksToHtmlOptions['transformUrl'];
  /** Custom renderers for inline elements, keyed by lowercase tag name (equations, mentions). */
  inlineRenderers?: BlocksToHtmlOptions['inlineRenderers'];
  /** Build the link for a `page` block from its `pageId`. A page card is a link only with this and an allowing {@link pageInfo}. */
  pageHref?: BlocksToHtmlOptions['pageHref'];
  /** Host metadata (title, icon, access) for a `page` block. Without it a page card shows a neutral "Page" label and no link. */
  pageInfo?: BlocksToHtmlOptions['pageInfo'];
  /**
   * Render with the editor's presentational classes and per-block scaffolding
   * so the output matches a read-only editor render (default `true`). Needs
   * `@bloklabs/core/view.css` imported to paint. Set `false` for unstyled
   * semantic markup.
   */
  classes?: BlocksToHtmlOptions['classes'];
  /** Document direction: set as `dir` on the wrapper, and each block follows its own text. */
  direction?: BlocksToHtmlOptions['direction'];
  /** Draw the document's own title first, as an `<h1>` with its icon (default `false`). `title` stays the wrapper's tooltip. */
  documentTitle?: BlocksToHtmlOptions['title'];
}

/**
 * Display a saved Blok document synchronously — one `<div>` wrapper, no
 * editor chrome, no async, no effects. Content is mapped from the sanitized
 * view tree to real React elements, so it renders identically under SSR.
 *
 * The intended read-only path — reach for it instead of `BlokEditor readOnly`,
 * which ships the full editing runtime to every viewer. The props API is
 * semver-stable; only the raw `ViewNode` tree the bindings map from remains
 * `@experimental`, and using `BlokView` never exposes you to it.
 */
export declare function BlokView(props: BlokViewProps): React.ReactNode;

/**
 * Render a saved Blok document to React elements with NO wrapper element —
 * a Fragment of the block elements, for placement inside labels, table
 * cells, and other slots where an extra `<div>` is invalid or unwanted.
 * Synchronous, effect-free (SSR-safe), memoized on the data reference and
 * the individual option values.
 *
 * The props-based signature is semver-stable; only the raw `ViewNode` tree the
 * bindings map from remains `@experimental`.
 */
export declare function useBlokView(
  data: OutputData | LooseOutputData | null | undefined,
  options?: BlocksToHtmlOptions
): React.ReactNode;
