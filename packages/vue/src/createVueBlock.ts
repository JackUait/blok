// src/vue/createVueBlock.ts
import {
  defineComponent,
  effect,
  h,
  nextTick,
  onBeforeUnmount,
  onBeforeUpdate,
  onMounted,
  onUpdated,
  ref,
  shallowRef,
  toRaw,
  watch,
  type Component,
  type ComponentPublicInstance,
  type PropType,
  type ShallowRef,
  type VNodeChild,
} from 'vue';

import type { API } from '@/types';
import type { BlockAPI } from '@/types/api';
import type { BlockTool, NavigationStep, PageHeaderAction } from '@/types/tools/block-tool';
import type {
  BlockOrigin,
  BlockToolConstructable,
  BlockToolConstructorOptions,
  BlockToolData,
  MenuConfig,
  MoveEvent,
  PasteEvent,
  ToolboxConfig,
} from '@/types/tools';
import {
  applyChildDecoration,
  BlockChildrenMounted,
  createChildDecorationLedger,
  DATA_ATTR,
  deepEqual,
  mountChildBlocks,
  syncContentDirection,
  withSlotlessDescendants,
} from '@bloklabs/core/adapters';
import { describeFromPropSchema, fillDefaults, type PropSchema } from '@bloklabs/core/adapters';

import { readBridge, type BlockPortalRegistry } from './block-portal-registry';

import { takeSnapshot } from './snapshot';
import { buildPortalToolbox, createToolboxReader, type VueToolboxConfig } from './vue-toolbox';

export type { PropSchema, PropSchemaEntry } from '@bloklabs/core/adapters';

/**
 * Every STATIC member of core's block-tool contract a Vue block may declare for
 * itself — `ownsChildren`, `keepsChildrenOnEnter`, `conversionConfig`,
 * `pasteConfig`, `sanitize`, `shortcut`, `upgradeData`, and whatever core adds
 * next. Derived from
 * `BlockToolConstructable` rather than enumerated, so a new core static needs no
 * adapter change to become reachable.
 *
 * `toolbox` and `isReadOnlySupported` are excluded because the factory owns
 * them: `toolbox` is authored as {@link CreateVueBlockSpec.toolbox}, and
 * in-place read-only support is unconditional.
 */
export type BlockToolStatics = Omit<BlockToolConstructable, 'toolbox' | 'isReadOnlySupported'>;

/** Statics the generated class owns; an authored `statics` bag can never take them over. */
const RESERVED_STATICS: readonly string[] = [
  'toolbox',
  'isReadOnlySupported',
  '__isBlokVueBlock',
  '__buildPortalToolbox',
];

/**
 * Core acts on the presence of these: a tool with `merge` is mergeable, one
 * with `onPaste` gets the pasted tags. So a class has only the ones in its spec.
 */
const OPTIONAL_HOOKS = [
  'onPaste',
  'merge',
  'validate',
  'renderSettings',
  'getContentOffset',
  'onNavigationEscape',
  'pageHeaderActions',
  'confirmDelete',
  'contentBlockIds',
  'isLocked',
] as const satisfies readonly (keyof BlockTool)[];

type OptionalHook = (typeof OPTIONAL_HOOKS)[number];

/**
 * Origins that mean "the author just made this block" — the only ones that fire
 * {@link CreateVueBlockSpec.onCreated}. Written as an allow-list so a future
 * core origin fails CLOSED (no creation signal) instead of silently opting in.
 *
 * `undefined` is included because core always supplies an origin: an absent one
 * means a host hand-built the constructor options, which is an explicit
 * creation — the same reading core's own container tools apply.
 *
 * Note what is NOT the axis here: `origin === 'user'`. A container gated on that
 * alone would refuse to seed for `api.blocks.insert('steps')` and for a
 * turn-into, leaving an empty, unusable container.
 */
const CREATION_ORIGINS: ReadonlySet<BlockOrigin | undefined> = new Set<BlockOrigin | undefined>([
  undefined,
  'user',
  'api',
  'convert',
]);

/**
 * One child's decoration: attribute name → value. `null`/`undefined` removes the
 * attribute; a boolean or number is stringified (so `false` writes
 * `data-active="false"`, which CSS can select, rather than dropping the hook).
 */
export type ChildAttributes = Record<string, string | number | boolean | null | undefined>;

/** The `BlockChildren` per-child decorator (see {@link VueBlockRenderProps.BlockChildren}). */
export type ChildAttributesFn = (child: BlockAPI, index: number) => ChildAttributes;

/**
 * Announce that a container's child holders have settled in its slot — the
 * signal a host waits on before putting the caret into a freshly inserted
 * child, since the teleport commits a tick after core's `rendered()`.
 *
 * Optional-chained: the editor always supplies `events`, but a host unit test
 * may hand a block a partial `api`, and an observability signal must never be
 * able to break a render.
 * @param api - the editor-level API
 * @param blockId - the container block's id
 * @param children - the container's model children, in model order
 */
const emitChildrenMounted = (api: API, blockId: string, children: BlockAPI[]): void => {
  api?.events?.emit(BlockChildrenMounted, {
    blockId,
    childIds: children.map(child => child.id),
  });
};

/**
 * How a block and its child slot agree on one child pass per update. The slot
 * runs the pass, but Vue skips the slot when its props did not change, so the
 * block runs it then.
 */
class ChildPass {
  /** The mounted slot's pass, or null without a slot. */
  public run: (() => void) | null = null;
  /** True once the pass ran in the block's current update. */
  public done = false;
  /** True while the slot is about to redraw and run the pass itself. */
  public queued = false;

  public startUpdate(): void {
    this.done = false;
  }

  /** Runs the pass, unless the slot ran it or is about to. */
  public finishUpdate(): void {
    if (!this.done && !this.queued) {
      this.run?.();
    }
  }
}

/** Context handed to a Vue block's `setup` (the only data write path is `commit`). */
export interface VueBlockRenderProps<Data, Config = Record<string, unknown>> {
  /** Reactive, FROZEN snapshot of the block data. Read `data.value`; never mutate. */
  data: ShallowRef<Readonly<Data>>;
  /** The ONLY data write path: merge a partial patch and sync once. */
  commit: (patch: Partial<Data>) => void;
  /** This block's per-block API (id, connection methods, dispatchChange…). */
  block: BlockAPI;
  /**
   * The EDITOR-level API this block belongs to (`api.blocks`, `api.caret`,
   * `api.toolbar`…) — the same object a vanilla tool receives in its
   * constructor. Reach for it when a block has to drive the document around it
   * instead of routing everything through `block.call()` string dispatch.
   *
   * For the reactive, id/parentId-relative view of the tree (and to re-render
   * when your own children change), pair `useBlocks` with `useBlokInstance()`
   * instead — the api handle itself is not reactive.
   */
  api: API;
  /**
   * Reactive read-only flag. Read `readOnly.value` in render to disable editing
   * (e.g. drop `contenteditable`, hide controls). Toggled IN PLACE by core's
   * read-only switch — the component reacts without a remount, so ephemeral state
   * survives. Honor it: a block that ignores `readOnly` stays interactive when
   * the editor is read-only (same contract as a vanilla tool's `setReadOnly`).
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
   *
   * Accepts one optional prop, `childAttributes: (child, index) => ChildAttributes`,
   * applied to each child's HOLDER after the holders are mounted. Named hooks
   * (`data-step-index`, `data-active`…) replace positional `:nth-child()` CSS
   * over Blok's holders, which breaks the moment a child is inserted, removed or
   * reordered. The holders stay DIRECT children of the slot — core requires that
   * (hierarchy reparenting and caret navigation compare `holder.parentElement`
   * by identity), so decoration is attributes, never wrapper elements. Attributes
   * the callback stops producing are removed on the next pass.
   *
   * A second prop, `childContentAttributes`, is the same decoration applied one
   * level IN — on each child's `[data-blok-element-content]` wrapper instead of
   * its holder. Core's decoration law blesses both, and a container needs both:
   * the holder is the child's outer box (rails, indices, hover states), the
   * content wrapper is where the child's own text box begins, which is what a
   * numbered rail or a connector line has to align to. Reach for it instead of
   * walking core's wrapper chain from a holder hook (`[data-step] >
   * [data-blok-element-content] > …`) — those selectors encode engine DOM in host
   * CSS and break when that structure changes. A child whose DOM has not
   * committed yet has no wrapper to write to and is stamped on the next pass.
   *
   * Writing on a child's holder is inert by design: core's mutation filter drops
   * a holder-targeted attribute record for the child block and suppresses it for
   * the container. The guarantee stops at the holder and its
   * `[data-blok-element-content]` wrapper — writing AT or BELOW a child's tool
   * root DOES score as that child's edit.
   */
  BlockChildren: Component;
  /**
   * Attach this to the element the +/drag toolbar should vertically center on:
   * `h('div', { ref: ctx.toolbarAnchorRef })`, or `:ref="ctx.toolbarAnchorRef"`
   * in a template. The Vue-native way to answer core's
   * `getToolbarAnchorElement`, which is otherwise a `(host, block) => Element`
   * hook resolved OUTSIDE the render tree — so pointing at an element you render
   * meant inventing a data attribute and `querySelector`-ing for it from
   * {@link CreateVueBlockSpec.getToolbarAnchorElement}.
   *
   * A container block whose own chrome is not editable needs an anchor: with
   * none, core centers the toolbar on the first `[contenteditable]` under the
   * host, which for a container is its FIRST CHILD BLOCK — parking the +/drag
   * handles halfway down, beside content that has a toolbar of its own.
   *
   * The ref is stable across renders and outranks
   * {@link CreateVueBlockSpec.getToolbarAnchorElement} while it holds a MOUNTED
   * element; when the element unmounts (Vue calls the ref with null, or it is
   * detached) the declared hook takes over again, so the toolbar is never
   * positioned against a stale node. Leave it unattached to keep core's default.
   */
  toolbarAnchorRef: (element: Element | ComponentPublicInstance | null) => void;
}

/** What {@link CreateVueBlockSpec.viewSetup} gets: no write path, and no flag that is always true. */
export type VueBlockViewProps<Data, Config = Record<string, unknown>> = Omit<
  VueBlockRenderProps<Data, Config>,
  'commit' | 'readOnly'
>;

/**
 * Second argument of {@link CreateVueBlockSpec.onMounted} and
 * {@link CreateVueBlockSpec.onCreated} — everything the block cannot read off
 * its own `BlockAPI`.
 */
export interface VueBlockMountedContext {
  /**
   * Why this block instance was constructed: a CREATION origin (`user`, `api`,
   * `convert`) means the author just made it, so seeding default children is
   * correct; a RESTORE origin (`load`, `replay`, `paste`) means the document
   * already says what the children are. `probe` is an off-tree instance built
   * only to read a tool's default data — it must not touch the block tree at
   * all. Defaults to `'api'` when the constructor was handed no origin.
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

/** Spec for {@link createVueBlock}. Authored as a `.ts` render function (no SFC). */
export interface CreateVueBlockSpec<Data = BlockToolData, Config = Record<string, unknown>> {
  /** Tool type name (registered key). */
  type: string;
  /** Its entry, or entries, in the toolbox. `icon` and `title` may be drawn by Vue. */
  toolbox?: VueToolboxConfig;
  /** Declarative defaults that also define the exact `save()` key set. */
  propSchema: PropSchema;
  /** Returns a render function (the `defineComponent` + `setup`-returns-`h` shape). */
  setup: (props: VueBlockRenderProps<Data, Config>) => () => VNodeChild;
  /**
   * Draws the block instead of `setup` while the editor is read-only. A switch
   * replaces the component, so its local state is lost. Without it, `setup`
   * stays and `readOnly` flips in place.
   */
  viewSetup?: (props: VueBlockViewProps<Data, Config>) => () => VNodeChild;
  /**
   * Static members of core's tool contract, forwarded verbatim onto the
   * generated tool class — the single channel for everything core reads off the
   * CLASS rather than the instance (`ownsChildren`, `keepsChildrenOnEnter`,
   * `conversionConfig`, `pasteConfig`, `sanitize`, `shortcut`, `upgradeData`…).
   * Without it the only way to declare one was to subclass the generated class.
   *
   * `keepsChildrenOnEnter` is the per-tool Enter POLICY: declare it and Enter on
   * this container's empty LAST child creates the new line INSIDE the container
   * instead of escaping to the container's parent (Blok's default, which is
   * Notion's callout behaviour). Core cannot read that off the DOM — a callout
   * renders the same `data-blok-nested-blocks` slot as a column yet wants the
   * escape — so before it existed a layout container (a card, a `steps` block)
   * had to hijack the editor-global `config.onEnter` and re-derive containment.
   *
   * `toolbox` and `isReadOnlySupported` are owned by the factory and cannot be
   * overridden here (see {@link BlockToolStatics}).
   */
  statics?: BlockToolStatics;
  /**
   * The element the +/drag toolbar should vertically center on — core's
   * `getToolbarAnchorElement` hook, resolved against this block's host element
   * on every call (never cached, so it tracks re-renders).
   *
   * A container block whose own chrome is not editable needs it: with no anchor,
   * core centers the toolbar on the first `[contenteditable]` under the host,
   * which for a container is its FIRST CHILD BLOCK. Return `null`/`undefined`
   * (or omit the field) to keep core's default.
   * @param host - this block's mutation-free host element
   * @param block - this block's per-block API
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
  /** Optional lifecycle callbacks mapped from Blok's block hooks. */
  onRendered?: (block: BlockAPI) => void;
  /**
   * Fired ONCE per block instance, after the teleport's FIRST commit — the
   * first moment this block's rendered DOM exists (and, for a container, the
   * moment `BlockChildren` has adopted the child holders). `onRendered` cannot
   * mean that: core calls `rendered()` in the same tick as `render()`, before
   * Vue has drawn anything, which is why hosts ended up setting the caret twice
   * around a `requestAnimationFrame`.
   *
   * It is also the create-vs-restore signal: `context.origin` says whether the
   * author just made this block (`user`/`api`/`convert`) or the document is
   * being re-materialised (`load`/`replay`/`paste`) — so a container can seed
   * its default children here exactly once, without the "children are
   * transiently empty during a replay" trap.
   * @example
   * ```ts
   * onMounted: (block, { origin, api }) => {
   *   if (origin === 'user' && block.getChildren().length === 0) {
   *     api.blocks.insertInsideParent(block.id);
   *   }
   * }
   * ```
   */
  onMounted?: (block: BlockAPI, context: VueBlockMountedContext) => void;
  /**
   * The SEEDING hook: `onMounted`, narrowed to a genuine creation. Fired ONCE
   * per block instance, after the teleport's first commit, and only when this
   * instance is the author making a new block (`origin` of `user`, `api` or
   * `convert`) — never for a `load`/`replay`/`paste` restore, and never for the
   * off-tree `probe` instance core builds to read a tool's default data.
   *
   * That predicate is why the hook exists rather than leaving every block to
   * read `context.origin` in `onMounted`: the intuitive `origin === 'user'` test
   * is wrong. It drops `api.blocks.insert('steps')` and turn-into, so a
   * container seeded that way comes up empty for every path except a keystroke.
   * Core refused to ship that axis into its own `column`/`column_list`; this
   * encodes the correct one once, here.
   *
   * The `context` is the same object {@link CreateVueBlockSpec.onMounted}
   * receives, so a block that only seeds can read `origin` for finer decisions.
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
 * Author a first-party Vue block. Returns a `BlockToolConstructable` registered
 * exactly like a vanilla tool (`tools: { type: { class: createVueBlock(...) } }`).
 *
 * The factory owns the host element (`data-blok-mutation-free`), a frozen
 * defaults-filled data mirror, and a reactive `shallowRef` the component reads.
 * It teleports the component into the host via the editor's shared portal
 * registry (the TipTap `VueNodeViewRenderer` pattern), and bridges Blok's block
 * lifecycle to Vue:
 * - `render()` creates the host and registers the portal entry (returned sync).
 * - `setData()` is async: it dedups, swaps the reactive snapshot, and `await`s
 *   Vue's commit before resolving `true` — defeating core's default remount and
 *   landing the update inside core's RAF-extended Yjs suppression window.
 * - `save()` returns the complete frozen mirror (never the DOM, never partial).
 * - `commit()` merges a patch and fires `dispatchChange` exactly once.
 * - `removed()`/`destroy()` unregister the portal (deterministic unmount).
 */
export function createVueBlock<Data = BlockToolData, Config = Record<string, unknown>>(
  spec: CreateVueBlockSpec<Data, Config>
): (new (options: BlockToolConstructorOptions) => {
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
} & Pick<BlockTool, OptionalHook>) & BlockToolStatics & {
  readonly __isBlokVueBlock: true;
  readonly toolbox: ToolboxConfig | undefined;
  readonly isReadOnlySupported: boolean;
  /** Adapter-internal: a toolbox whose Vue titles are live in `registry`. */
  __buildPortalToolbox(registry: BlockPortalRegistry, toolName: string): ToolboxConfig | undefined;
} {
  const readToolbox = createToolboxReader(spec.toolbox);

  /**
   * One wrapped component definition per BLOCK INSTANCE.
   *
   * Per-TYPE looks equivalent — each instance gets its own context through the
   * `ctx` prop — but the portal host keys its `<Teleport>` by BLOCK ID, and core
   * composes a replacement block (registering under that same id) BEFORE it
   * destroys the block it replaces. With a shared type, Vue sees same key + same
   * type and PATCHES the mounted instance instead of replacing it: `setup` has
   * already run and its render closure captured the SUPERSEDED instance's `ctx`,
   * so the live host renders the old block's data forever. A distinct type per
   * instance makes Vue replace the instance, so the replacement's ctx renders.
   * Within one instance the type is stable, so in-place prop updates still never
   * remount.
   */
  const setupBlock = (
    ctx: VueBlockRenderProps<Data, Config>,
    onSetupFailed: (() => void) | undefined
  ): (() => VNodeChild) => {
    const { viewSetup } = spec;
    const guard = (setup: () => () => VNodeChild): (() => VNodeChild) => {
      try {
        return setup();
      } catch (error) {
        onSetupFailed?.();
        throw error;
      }
    };

    if (viewSetup === undefined) {
      return guard(() => spec.setup(ctx));
    }

    const Edit = defineComponent({ name: `VueBlockEdit(${spec.type})`, setup: () => guard(() => spec.setup(ctx)) });
    const View = defineComponent({
      name: `VueBlockView(${spec.type})`,
      setup: () => {
        const { commit: _commit, readOnly: _readOnly, ...viewProps } = ctx;

        return guard(() => viewSetup(viewProps));
      },
    });

    return () => h(ctx.readOnly.value ? View : Edit);
  };

  const defineWrappedComponent = (childPass: ChildPass): Component =>
    defineComponent({
      name: `VueBlock(${spec.type})`,
      props: {
        ctx: { type: Object as PropType<VueBlockRenderProps<Data, Config>>, required: true },
        /**
         * Adapter-internal: the tool instance's post-commit notifier. Declared as
         * a prop (not part of `ctx`) so it never reaches the authored `setup`.
         */
        notifyMounted: { type: Function as PropType<() => void>, default: undefined },
        /** Adapter-internal: the block's own text may have changed on the page. */
        notifyDrawn: { type: Function as PropType<() => void>, default: undefined },
        /** Adapter-internal: the authored `setup` threw. */
        notifySetupFailed: { type: Function as PropType<() => void>, default: undefined },
      },
      setup(props) {
        // The block's DOM exists from here on — this is the first commit core's
        // `rendered()` hook could not wait for.
        onMounted(() => {
          props.notifyDrawn?.();
          props.notifyMounted?.();
        });

        // `post`, not `onUpdated`: this component does not update when only the view inside it does.
        watch([props.ctx.data, props.ctx.readOnly, props.ctx.config], () => props.notifyDrawn?.(), { flush: 'post' });

        onBeforeUpdate(() => childPass.startUpdate());
        onUpdated(() => childPass.finishUpdate());

        // props is shallow-reactive: `props.ctx` is the raw context object, so the
        // `data` ref inside it is NOT unwrapped (no reactive ref-unwrap gotcha).
        return setupBlock(props.ctx, props.notifySetupFailed);
      },
    });

  const VueBlockTool = class VueBlockTool {
    /** Marker so `useBlok` can detect vue-block tools and inject the registry. */
    public static readonly __isBlokVueBlock = true as const;

    // On the prototype: core looks for `onPaste` there, before it builds a block.
    static {
      for (const name of OPTIONAL_HOOKS) {
        const hook = spec[name] as
          | ((context: VueBlockToolContext<Data, Config>, ...args: unknown[]) => unknown)
          | undefined;

        if (hook === undefined) {
          continue;
        }

        Object.defineProperty(this.prototype, name, {
          value(this: VueBlockTool, ...args: unknown[]): unknown {
            const result = hook(this.toolContext(), ...args);

            // Core puts the caret into the joined block next, so it waits for Vue to draw.
            return name === 'merge' ? nextTick() : result;
          },
          writable: true,
          configurable: true,
        });
      }
    }

    public static get toolbox(): ToolboxConfig | undefined {
      return readToolbox();
    }

    public static __buildPortalToolbox(registry: BlockPortalRegistry, toolName: string): ToolboxConfig | undefined {
      return buildPortalToolbox(spec.toolbox, registry, toolName);
    }

    /**
     * Vue blocks support read-only mode: `setReadOnly` flips a reactive flag the
     * component reads, so the block re-renders read-only IN PLACE. Without this
     * flag core's ReadOnly module throws a critical error when read-only is
     * enabled and a Vue block is present.
     */
    public static get isReadOnlySupported(): boolean {
      return true;
    }

    private readonly blockApi: BlockAPI;
    /** The editor-level API, handed to the block setup as `ctx.api`. */
    private readonly api: API;
    private readonly registry: BlockPortalRegistry | undefined;
    private readonly pointerDrag: () => boolean;
    private readonly dataRef: ShallowRef<Readonly<Data>>;
    /** Reactive read-only flag handed to setup; flipped in place by setReadOnly. */
    private readonly readOnlyRef: ShallowRef<boolean>;
    private readonly configRef: ShallowRef<Readonly<Partial<Config>>>;
    private readonly childrenComponent: Component;
    /** This instance's own wrapper type — see {@link defineWrappedComponent}. */
    private wrappedComponent: Component;
    private readonly childPass = new ChildPass();
    /** True when the authored setup threw: Vue never runs setup again, so new data needs a new mount. */
    private setupFailed = false;
    /** Why core built this instance — gates `onCreated`, handed to `onMounted`. */
    private readonly origin: BlockOrigin;
    private readonly replaySource: 'history' | 'remote' | undefined;
    /** True once the post-mount hooks fired; a re-mounted teleport must not re-fire them. */
    private mountSignalled = false;
    private mirror: Readonly<Data>;
    /** Dedup baseline (Risk R3/R6): skip a redundant render of identical data. */
    private lastRendered: Readonly<Data>;
    private hostEl: HTMLElement | null = null;
    /** Latest patch queued while a pointer drag suppresses dispatchChange. */
    private pendingDispatch = false;
    /** Frame of the deferred dispatch's next retry, if one is queued. */
    private dispatchFrame: number | null = null;
    /** Element the block pointed `toolbarAnchorRef` at, if any. */
    private anchorEl: HTMLElement | null = null;
    /**
     * The `toolbarAnchorRef` context member. A bound field so its identity is
     * STABLE across renders — a fresh function ref each render would make Vue
     * detach (null) and re-attach it on every patch.
     * @param element - what Vue attached: an element, a component instance, or
     *   null on detach
     */
    private readonly toolbarAnchorRef = (
      element: Element | ComponentPublicInstance | null
    ): void => {
      // A ref placed on a child COMPONENT hands over its instance, not its DOM.
      const resolved = element === null || element instanceof Element
        ? element
        : (element.$el as unknown);

      this.anchorEl = resolved instanceof HTMLElement ? resolved : null;
    };

    public constructor(options: BlockToolConstructorOptions) {
      this.blockApi = options.block;
      this.wrappedComponent = defineWrappedComponent(this.childPass);

      const { registry, config } = readBridge(options.config as Record<string, unknown> | undefined);

      this.registry = registry;
      this.configRef = config as ShallowRef<Readonly<Partial<Config>>>;

      this.api = options.api;

      // Read the LIVE pointer-drag flag so a mid-drag commit can be deferred
      // (core silently drops a dispatchChange while a drag is active).
      const drag = options.api as unknown as { blocks?: { isPointerDragActive?: boolean } } | undefined;

      this.pointerDrag = (): boolean => drag?.blocks?.isPointerDragActive === true;

      this.mirror = Object.freeze(takeSnapshot(fillDefaults<Data>(spec.propSchema, toRaw(options.data ?? {}) as Record<string, unknown>)));
      this.lastRendered = this.mirror;
      this.dataRef = shallowRef(this.mirror);
      this.readOnlyRef = shallowRef(options.readOnly);
      // Absent origin means a caller that predates the signal; 'api' is core's
      // own default, so it is never mistaken for a user gesture.
      this.origin = options.origin ?? 'api';
      this.replaySource = options.replaySource;

      const blockApi = this.blockApi;
      const api = this.api;
      const childPass = this.childPass;
      // Outlives one BlockChildren mount: a host that unmounts the slot (collapse)
      // takes the child holders with it, and the next slot must claim them back.
      const lastSlot: { current: HTMLElement | null } = { current: null };

      // Per-instance child slot: a childless ref'd div Blok owns; mountChildBlocks
      // appends the real child holders imperatively (Vue never reconciles them).
      this.childrenComponent = defineComponent({
        name: `VueBlockChildren(${spec.type})`,
        props: {
          childAttributes: {
            type: Function as PropType<ChildAttributesFn>,
            default: undefined,
          },
          childContentAttributes: {
            type: Function as PropType<ChildAttributesFn>,
            default: undefined,
          },
        },
        setup(props) {
          const slot = ref<HTMLElement | null>(null);
          // What the last decoration pass wrote, so a dropped key is cleaned up.
          const ledger = createChildDecorationLedger();
          const redraw = shallowRef(0);
          const decoration: {
            children: BlockAPI[];
            callbacks: { childAttributes?: ChildAttributesFn; childContentAttributes?: ChildAttributesFn };
            run: (() => void) | null;
          } = { children: [], callbacks: {}, run: null };
          // An effect, so a ref the callbacks read stamps the children again
          // when it changes. The redraw ends in `mountKids`. Read props outside
          // it: tracked, a new callback would redraw twice.
          const decorate = (): void => {
            if (decoration.run !== null) {
              decoration.run();

              return;
            }

            decoration.run = effect(() => {
              applyChildDecoration(ledger, decoration.children, decoration.callbacks);
            }, {
              scheduler: () => {
                childPass.queued = true;
                redraw.value += 1;
              },
            });
          };
          const mountKids = (): void => {
            childPass.done = true;
            childPass.queued = false;

            if (slot.value === null) {
              return;
            }

            const children = blockApi.getChildren();

            decoration.children = children;
            decoration.callbacks = {
              childAttributes: props.childAttributes,
              childContentAttributes: props.childContentAttributes,
            };

            // A slotless child's own children live in this slot too. Decoration
            // and the mounted event stay per DIRECT child.
            mountChildBlocks(slot.value, withSlotlessDescendants(children, id => api.blocks.getChildren(id)), lastSlot.current);
            lastSlot.current = slot.value;
            decorate();
            emitChildrenMounted(api, blockApi.id, children);
          };

          onMounted(() => {
            childPass.run = mountKids;
            mountKids();
          });
          onUpdated(mountKids);
          onBeforeUnmount(() => {
            if (childPass.run === mountKids) {
              childPass.run = null;
              childPass.queued = false;
            }
          });

          return () => {
            redraw.value;

            return h('div', { ref: slot, [DATA_ATTR.nestedBlocks]: '' });
          };
        },
      });
    }

    public render(): HTMLElement {
      const host = document.createElement('div');

      // The Blok-owned host: Vue reconciles the chrome teleported INTO it, but
      // this attribute makes core's MutationObserver ignore those mutations, so
      // Vue's reconciliation never registers as a user edit.
      host.setAttribute('data-blok-mutation-free', 'true');
      this.hostEl = host;

      // Core only reads a probe's data, so its component must not run effects.
      if (this.origin !== 'probe') {
        this.mount(host);
      }

      // Returned synchronously; Vue flushes the teleport on the next tick.
      return host;
    }

    /** Puts the component into the registry, which teleports it into the host. */
    private mount(host: HTMLElement): void {
      const ctx: VueBlockRenderProps<Data, Config> = {
        data: this.dataRef,
        commit: this.commit,
        block: this.blockApi,
        api: this.api,
        readOnly: this.readOnlyRef,
        config: this.configRef,
        BlockChildren: this.childrenComponent,
        toolbarAnchorRef: this.toolbarAnchorRef,
      };

      this.registry?.register(this.blockApi.id, {
        hostEl: host,
        component: this.wrappedComponent,
        props: {
          ctx,
          notifyMounted: this.notifyMounted,
          notifyDrawn: this.notifyDrawn,
          notifySetupFailed: this.notifySetupFailed,
        },
      });
    }

    /** Core stamps the text direction before Vue draws, and skips what changes in our host later. */
    private readonly notifyDrawn = (): void => {
      const host = this.hostEl;
      const holder = host?.closest<HTMLElement>(`[${DATA_ATTR.element}]`) ?? null;
      const content = host?.closest<HTMLElement>(`[${DATA_ATTR.elementContent}]`) ?? null;

      if (host !== null && holder !== null && content !== null) {
        syncContentDirection(content, host, holder, this.readOnlyRef.value);
      }
    };

    private readonly notifySetupFailed = (): void => {
      this.setupFailed = true;
    };

    /** Shows new data. A component whose setup threw is replaced by a new one. */
    private show(next: Readonly<Data>): void {
      this.mirror = next;
      this.lastRendered = next;
      this.dataRef.value = next;

      if (this.setupFailed && this.hostEl !== null) {
        this.setupFailed = false;
        this.wrappedComponent = defineWrappedComponent(this.childPass);
        this.mount(this.hostEl);
      }
    }

    public rendered(): void {
      spec.onRendered?.(this.blockApi);
    }

    /**
     * The wrapped component's post-commit callback: the first moment this
     * block's DOM (and, for a container, its mounted child holders) exists.
     * Fires the post-mount hooks once per block instance — a teleport that
     * re-mounts must not repeat a creation signal.
     */
    private readonly notifyMounted = (): void => {
      if (this.mountSignalled) {
        return;
      }

      this.mountSignalled = true;

      const context: VueBlockMountedContext = {
        origin: this.origin,
        ...(this.replaySource === undefined ? {} : { replaySource: this.replaySource }),
        api: this.api,
      };

      spec.onMounted?.(this.blockApi, context);

      // Creation-only, and after onMounted: a seeding hook must see whatever
      // the mount hook already put in place.
      if (CREATION_ORIGINS.has(this.origin)) {
        spec.onCreated?.(this.blockApi, context);
      }
    };

    public save(): BlockToolData {
      // The complete, frozen, toRaw-clean mirror — never the DOM, never partial.
      return this.mirror;
    }

    public async setData(newData: BlockToolData): Promise<boolean> {
      const next = fillDefaults<Data>(spec.propSchema, toRaw(newData ?? {}));

      // Dedup (Risk R3): identical data → skip the render entirely, but still
      // return true so core keeps the block in place (no remount).
      if (deepEqual(next, this.lastRendered)) {
        return true;
      }

      this.show(Object.freeze(takeSnapshot(next)));

      // Await Vue's commit. Core drives setData asynchronously inside its
      // RAF-extended Yjs-suppression window, so awaiting nextTick lands the
      // re-render before suppression lifts — without ever remounting.
      await nextTick();

      return true;
    }

    /**
     * In-place read-only toggle. Flips the reactive flag the component reads via
     * `ctx.readOnly`, so the block re-renders read-only WITHOUT a remount
     * (ephemeral component state survives). A regular prototype method (not an
     * arrow field) so core's `supportsInPlaceReadOnly` — which probes the
     * constructable's PROTOTYPE for `setReadOnly` — selects the in-place path.
     */
    public setReadOnly(state: boolean): void {
      this.readOnlyRef.value = state;
    }

    /**
     * Core's toolbar-anchor hook. Always defined so the delegation is one
     * `typeof … === 'function'` probe away, and always resolved fresh against
     * the LIVE host — the anchor element is Vue-rendered, so it does not exist
     * yet when the tool is constructed and may be replaced on any re-render. A
     * spec without a resolver returns undefined, which is exactly what core's
     * default positioning already assumes.
     */
    public getToolbarAnchorElement(): HTMLElement | undefined {
      /**
       * A ref the block attached wins — it names the exact element, chosen from
       * inside the render tree. `isConnected` is the guard that matters: Vue
       * nulls the ref on unmount, but a block that re-parents its anchor can
       * leave a detached node here, and positioning the toolbar against one
       * silently parks it at 0,0.
       */
      const fromRef = this.anchorEl;

      if (fromRef !== null && fromRef.isConnected) {
        return fromRef;
      }

      const host = this.hostEl;

      if (host === null || spec.getToolbarAnchorElement === undefined) {
        return undefined;
      }

      return spec.getToolbarAnchorElement(host, this.blockApi) ?? undefined;
    }

    /**
     * Core's navigation-mode Enter hook. Only a real `true` from the spec
     * counts as handled.
     */
    public onNavigationEnter(event: KeyboardEvent): boolean {
      return spec.onNavigationEnter?.(event, this.blockApi) === true;
    }

    /** Core's Cmd/Ctrl+Enter hook. Only a real `true` counts. */
    public onNavigationActivate(event: KeyboardEvent): boolean {
      if (spec.onNavigationActivate !== undefined) {
        const handled: unknown = spec.onNavigationActivate(event, this.blockApi);

        return handled === true;
      }

      // Same rule as in core for a tool without this hook: `onNavigationEnter` opens an editor.
      return !this.readOnlyRef.value && this.onNavigationEnter(event);
    }

    /** Core's Space hook. Only a real `true` counts. */
    public onNavigationFullScreen(): boolean {
      return spec.onNavigationFullScreen?.(this.blockApi) === true;
    }

    /** Core's Up/Down hook for rows the block draws. Only a real `true` counts. */
    public onNavigationStep(move: NavigationStep): boolean {
      return spec.onNavigationStep?.(move, this.blockApi) === true;
    }

    /** No catch here: core counts a throw as read-only. */
    public isReadOnly(): boolean {
      return spec.isReadOnly?.(this.blockApi) === true;
    }

    public isDataReadOnly(): boolean {
      return spec.isDataReadOnly?.(this.blockApi) === true;
    }

    public moved(event: MoveEvent): void {
      // No remount: Blok relocates the host element; the teleport follows it.
      spec.onMoved?.(this.blockApi, event);
    }

    public removed(removal?: { deleted: boolean }): void {
      // Ownership-scoped: core composes a REPLACEMENT block (which registers
      // under the SAME id) before it tears this one down, so an unqualified
      // unregister here would delete the live entry and blank the block.
      this.registry?.unregister(this.blockApi.id, this.hostEl ?? undefined);
      this.cancelPendingDispatch();
      spec.onRemoved?.(this.blockApi, removal);
    }

    public destroy(): void {
      // Idempotent with removed(); unregister is safe when already absent.
      this.registry?.unregister(this.blockApi.id, this.hostEl ?? undefined);
      this.cancelPendingDispatch();
    }

    /** What the hooks core calls outside Vue get as their first argument. */
    private toolContext(): VueBlockToolContext<Data, Config> {
      return {
        data: this.mirror,
        commit: this.commit,
        block: this.blockApi,
        api: this.api,
        readOnly: this.readOnlyRef.value,
        config: this.configRef.value,
      };
    }

    /**
     * The only data write path. Merges the patch into the frozen mirror, swaps
     * the reactive snapshot, records the dedup baseline, and fires
     * dispatchChange EXACTLY once — deferring it while a pointer drag is active
     * (core would otherwise silently drop it).
     */
    private readonly commit = (patch: Partial<Data>): void => {
      const next = fillDefaults<Data>(spec.propSchema, {
        ...(this.mirror as Record<string, unknown>),
        // A copy: the block may commit its own reactive array and edit it again.
        ...(takeSnapshot(patch) as Record<string, unknown>),
      });

      // Idempotent: a patch that changes nothing is a full no-op — no reactive
      // swap, no dispatchChange — so a watcher echoing the current value back
      // through commit can never loop.
      if (deepEqual(next, this.mirror)) {
        return;
      }

      this.show(next);

      this.flushDispatch();
    };

    /** Dispatch the change, or retry on the next frame if a drag is in progress. */
    private flushDispatch(): void {
      if (!this.pointerDrag()) {
        this.pendingDispatch = false;
        this.blockApi.dispatchChange();

        return;
      }

      if (this.pendingDispatch) {
        return;
      }

      this.pendingDispatch = true;

      const retry = (): void => {
        if (this.pointerDrag()) {
          this.dispatchFrame = requestAnimationFrame(retry);

          return;
        }

        this.dispatchFrame = null;
        this.pendingDispatch = false;
        this.blockApi.dispatchChange();
      };

      this.dispatchFrame = requestAnimationFrame(retry);
    }

    /** A removed block must not dispatch a change deferred by a drag. */
    private cancelPendingDispatch(): void {
      if (this.dispatchFrame !== null) {
        cancelAnimationFrame(this.dispatchFrame);
        this.dispatchFrame = null;
      }
      this.pendingDispatch = false;
    }
  };

  // Forward the authored statics onto the generated class. `defineProperty`
  // (not assignment) because `toolbox`/`isReadOnlySupported` are accessors and a
  // plain write would throw in strict mode; the reserved list keeps a stray bag
  // from taking those — or the adapter's own marker — over.
  for (const [key, value] of Object.entries(spec.statics ?? {})) {
    if (RESERVED_STATICS.includes(key)) {
      continue;
    }

    Object.defineProperty(VueBlockTool, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  // An authored describe wins; otherwise agents get the propSchema shape.
  if (spec.statics?.describe === undefined) {
    const title = spec.toolbox !== undefined && !Array.isArray(spec.toolbox) ? spec.toolbox.title : undefined;
    const stringTitle = typeof title === 'string' ? title : undefined;

    Object.defineProperty(VueBlockTool, 'describe', {
      value: () => describeFromPropSchema({
        type: spec.type,
        title: stringTitle,
        propSchema: spec.propSchema,
        richTextFields: spec.statics?.richTextFields,
      }),
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  // Core walks the blocks that can be read-only. The method stays callable, and an override in a subclass has no mark.
  if (spec.isReadOnly === undefined) {
    Reflect.set(VueBlockTool.prototype.isReadOnly, Symbol.for('blok.never-read-only'), true);
  }

  return VueBlockTool;
}
