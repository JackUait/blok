// packages/angular/src/createAngularBlock.ts
import { computed, signal, untracked, type Signal, type Type, type WritableSignal } from '@angular/core';

import type { API } from '@/types';
import type { BlockAPI } from '@/types/api';
import type { NavigationStep, PageHeaderAction } from '@/types/tools/block-tool';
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
} from '@bloklabs/core/adapters';
import { deepEqual } from '@bloklabs/core/adapters';
import { describeFromPropSchema, fillDefaults, type PropSchema } from '@bloklabs/core/adapters';
import { mountChildBlocks, withSlotlessDescendants } from '@bloklabs/core/adapters';

import type { AngularBlockRenderContext, ChildAttributesFn } from './block-context';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  BLOK_TOOL_NAME_CONFIG_KEY,
  publicToolConfig,
  type BlockPortalRegistry,
} from './block-portal-registry';
import { clonePlain } from './clone-plain';
import { ToolboxContent, type AngularToolboxConfig } from './toolbox-content';

export type { AngularToolboxConfig, AngularToolboxConfigEntry } from './toolbox-content';

/**
 * Every STATIC member of core's block-tool contract an Angular block may declare
 * for itself — `ownsChildren`, `keepsChildrenOnEnter`, `conversionConfig`,
 * `pasteConfig`, `sanitize`, `shortcut`, `upgradeData`, and whatever core adds
 * next. Derived from
 * `BlockToolConstructable` rather than enumerated, so a new core static needs no
 * adapter change to become reachable.
 *
 * `toolbox` and `isReadOnlySupported` are excluded because the factory owns
 * them: `toolbox` is authored as {@link CreateAngularBlockSpec.toolbox}, and
 * in-place read-only support is unconditional.
 */
export type BlockToolStatics = Omit<BlockToolConstructable, 'toolbox' | 'isReadOnlySupported'>;

/** Statics the generated class owns; an authored `statics` bag can never take them over. */
const RESERVED_STATICS: readonly string[] = ['toolbox', 'isReadOnlySupported', '__isBlokAngularBlock', '__prepareToolbox'];

/**
 * Hooks whose presence core reads: a tool with `merge` is mergeable, one with
 * `onPaste` gets pasted tags. The class has one only when the spec has it.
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
] as const;

/** The hooks above as core calls them. */
interface OptionalBlockHooks {
  onPaste?(event: PasteEvent): void;
  merge?(data: BlockToolData): void;
  validate?(data: BlockToolData): boolean;
  renderSettings?(): HTMLElement | MenuConfig;
  getContentOffset?(hoveredElement: Element): { left: number; right?: number } | undefined;
  onNavigationEscape?(event: KeyboardEvent): boolean;
  pageHeaderActions?(): PageHeaderAction[];
  confirmDelete?(blockIds: string[]): boolean | Promise<boolean>;
  contentBlockIds?(): string[];
  isLocked?(): boolean;
}

/**
 * Origins that mean "the author just made this block" — the only ones that fire
 * {@link CreateAngularBlockSpec.onCreated}. Written as an allow-list so a future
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
 * Announce that a container's child holders have settled in its slot — the
 * signal a host waits on before putting the caret into a freshly inserted
 * child.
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
 * Second argument of {@link CreateAngularBlockSpec.onMounted} and
 * {@link CreateAngularBlockSpec.onCreated} — everything the block cannot read
 * off its own `BlockAPI`.
 */
export interface AngularBlockMountedContext {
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
 * First argument of the hooks core calls outside the component (`onPaste`,
 * `merge`, `renderSettings` and so on). Plain values, not signals. Made for each
 * call, so do not keep it.
 */
export interface AngularBlockToolContext<Data, Config = Record<string, unknown>> {
  /** The block's data, frozen. */
  data: Readonly<Data>;
  /** The only way to write data: merges the patch and records one change. */
  commit: (patch: Partial<Data>) => void;
  /** This block. */
  block: BlockAPI;
  /** The editor. */
  api: API;
  readOnly: boolean;
  /** The tool's options from your `tools` map, as they are now. */
  config: Readonly<Partial<Config>>;
}

/** Spec for {@link createAngularBlock}. Authored as a standalone component. */
export interface CreateAngularBlockSpec<Data = BlockToolData, Config = Record<string, unknown>> {
  /** Tool type name (registered key). */
  type: string;
  /** Its entry, or entries, in the toolbox. `icon` and `title` may be components or templates. */
  toolbox?: AngularToolboxConfig;
  /** Declarative defaults that also define the exact `save()` key set. */
  propSchema: PropSchema;
  /**
   * The standalone Angular component to render for each block. It injects the
   * per-block context via `inject(BLOK_BLOCK_CONTEXT)`.
   */
  component: Type<unknown>;
  /**
   * Draws the block instead of `component` while the editor is read-only. It
   * injects the same context. A switch replaces the component, so its local
   * state is lost.
   */
  viewComponent?: Type<unknown>;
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
   * when it acted. Without it, Cmd+Enter goes to `onNavigationEnter`, but not
   * in read-only mode.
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
   * Fills the block from pasted content that `statics.pasteConfig` claimed. Write
   * the data with `context.commit`. Without this hook core ignores `pasteConfig`.
   */
  onPaste?: (context: AngularBlockToolContext<Data, Config>, event: PasteEvent) => void;
  /**
   * Backspace at the start of the next block joins it to this one. Commit the
   * joined data before you return. Without this hook nothing can be joined.
   */
  merge?: (context: AngularBlockToolContext<Data, Config>, data: Partial<Data>) => void;
  /** Return false to leave the block out of the saved document. */
  validate?: (context: AngularBlockToolContext<Data, Config>, data: Data) => boolean;
  /** This block's own items in the block menu. Called each time the menu opens. */
  renderSettings?: (context: AngularBlockToolContext<Data, Config>) => HTMLElement | MenuConfig;
  /** How far the content under the pointer is inset from the block's edges, in px. */
  getContentOffset?: (context: AngularBlockToolContext<Data, Config>, hoveredElement: Element) => { left: number; right?: number } | undefined;
  /** Escape with the caret in a block inside this one. Return true to take the key. */
  onNavigationEscape?: (context: AngularBlockToolContext<Data, Config>, event: KeyboardEvent) => boolean;
  /** Buttons for the row over the page title. Asked only of the first block of a page. */
  pageHeaderActions?: (context: AngularBlockToolContext<Data, Config>) => PageHeaderAction[];
  /**
   * Asked before a user deletes the block. Return false to keep it. A throw or a
   * rejection deletes it. `blockIds` are the top blocks the delete removes.
   */
  confirmDelete?: (context: AngularBlockToolContext<Data, Config>, blockIds: string[]) => boolean | Promise<boolean>;
  /** Ids of the blocks under this one that "Duplicate without content" leaves out. */
  contentBlockIds?: (context: AngularBlockToolContext<Data, Config>) => string[];
  /** True while the user has locked this block. A throw counts as true. */
  isLocked?: (context: AngularBlockToolContext<Data, Config>) => boolean;
  /** Optional lifecycle callbacks mapped from Blok's block hooks. */
  onRendered?: (block: BlockAPI) => void;
  /**
   * Fired ONCE per block instance, once the component's DOM (and, for a
   * container, the child holders its `ctx.mountChildren` adopted) exists.
   * Angular mounts the block synchronously while core is still inside
   * `render()`, so this lands with `rendered()` — the first hook at which the
   * host is also in the document. The React and Vue adapters spell the same
   * contract; there it is genuinely LATER than `onRendered`, because their
   * portals commit a frame after core returns.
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
  onMounted?: (block: BlockAPI, context: AngularBlockMountedContext) => void;
  /**
   * The SEEDING hook: `onMounted`, narrowed to a genuine creation. Fired ONCE
   * per block instance, once the component's DOM exists, and only when this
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
   * The `context` is the same object {@link CreateAngularBlockSpec.onMounted}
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
  onCreated?: (block: BlockAPI, context: AngularBlockMountedContext) => void;
  /** `event` tells where the block came from and whether it moved with a group. */
  onMoved?: (block: BlockAPI, event: MoveEvent) => void;
  /** `removal.deleted` is true when a local edit deleted the block (see BlockTool.removed). */
  onRemoved?: (block: BlockAPI, removal?: { deleted: boolean }) => void;
}

/**
 * Author a first-party Angular block. Returns a `BlockToolConstructable`
 * registered exactly like a vanilla tool (`tools: { type: { class:
 * createAngularBlock(...) } }`).
 *
 * The factory owns the host element (`data-blok-mutation-free`), a frozen
 * defaults-filled data mirror, and signals the component reads. It mounts the
 * component into the host via the editor's shared portal registry (the analog of
 * Vue's Teleport registry), bridging Blok's block lifecycle to Angular:
 * - `render()` creates the host and registers the portal entry (mounted sync).
 * - `setData()` dedups, swaps the reactive snapshot, flushes CD, resolves true.
 * - `save()` returns the complete frozen mirror (never the DOM, never partial).
 * - `commit()` merges a patch and fires `dispatchChange` exactly once.
 * - `setReadOnly()` flips a reactive flag and flushes CD (in-place, no remount
 *   unless the spec has a `viewComponent`).
 * - `removed()`/`destroy()` unregister the portal (deterministic unmount).
 */
export function createAngularBlock<Data = BlockToolData, Config = Record<string, unknown>>(
  spec: CreateAngularBlockSpec<Data, Config>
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
  moved(event?: MoveEvent): void;
  removed(removal?: { deleted: boolean }): void;
  destroy(): void;
} & OptionalBlockHooks) & BlockToolStatics & {
  readonly __isBlokAngularBlock: true;
  readonly toolbox: ToolboxConfig | undefined;
  readonly isReadOnlySupported: boolean;
} {
  const toolbox = new ToolboxContent(spec.toolbox);

  const AngularBlockTool = class AngularBlockTool {
    /** Marker so the directive can detect Angular-block tools and inject the registry. */
    public static readonly __isBlokAngularBlock = true as const;

    public static get toolbox(): ToolboxConfig | undefined {
      return toolbox.read();
    }

    /** Called by the directive for each editor, before core reads the toolbox. */
    public static __prepareToolbox(registry: BlockPortalRegistry, toolName: string): ToolboxConfig | undefined {
      return toolbox.prepare(registry, toolName);
    }

    static {
      for (const name of OPTIONAL_HOOKS) {
        const hook = spec[name] as ((context: AngularBlockToolContext<Data, Config>, ...args: unknown[]) => unknown) | undefined;

        if (hook === undefined) {
          continue;
        }

        // On the prototype: that is where core looks for onPaste.
        Object.defineProperty(this.prototype, name, {
          value(this: AngularBlockTool, ...args: unknown[]): unknown {
            return hook(this.toolContext(), ...args);
          },
          writable: true,
          configurable: true,
        });
      }
    }

    /**
     * Angular blocks support read-only mode: `setReadOnly` flips a reactive flag
     * the component reads, so the block re-renders read-only IN PLACE. Without
     * this static, core's ReadOnly module throws when read-only is enabled and an
     * Angular block is present.
     */
    public static get isReadOnlySupported(): boolean {
      return true;
    }

    private readonly blockApi: BlockAPI;
    /** The editor-level API, handed to the component as `ctx.api`. */
    private readonly api: API;
    private readonly registry: BlockPortalRegistry | undefined;
    private readonly pointerDrag: () => boolean;
    private readonly dataSig: WritableSignal<Readonly<Data>>;
    private readonly readOnlySig: WritableSignal<boolean>;
    private readonly configSig: Signal<Readonly<Partial<Config>>>;
    private readonly ctx: AngularBlockRenderContext<Data, Config>;
    /**
     * The saved data. A copy: the component may keep editing the array it
     * committed, and must not change the baseline the next commit is compared with.
     */
    private mirror: Readonly<Data>;
    private hostEl: HTMLElement | null = null;
    /** Where the component sits: the host, or an element inside it when the component can be swapped. */
    private mountEl: HTMLElement | null = null;
    /** Last host passed to ctx.mountChildren, re-mounted on each data change. */
    private childHost: HTMLElement | null = null;
    /** The host before {@link childHost}; holders left inside it are claimed back. */
    private previousChildHost: HTMLElement | null = null;
    private childOrder: MutationObserver | null = null;
    /** Element the component handed to ctx.setToolbarAnchor, if any. */
    private anchorEl: HTMLElement | null = null;
    /**
     * Last per-child decorators passed to ctx.mountChildren; BOTH re-applied on
     * every remount (the author calls mountChildren once, the factory re-runs the
     * mount on each data change).
     */
    private childAttributes: ChildAttributesFn | undefined;
    private childContentAttributes: ChildAttributesFn | undefined;
    /** Bumped for new decorators, so the watcher tracks what the new ones read. */
    private readonly decoratorsVersion = signal(0);
    private watchesDecorators = false;
    /** What the last decoration pass wrote, so a dropped key is cleaned up. */
    private readonly childLedger = createChildDecorationLedger();
    /** Why core built this instance — gates `onCreated`, handed to `onMounted`. */
    private readonly origin: BlockOrigin;
    private readonly replaySource: 'history' | 'remote' | undefined;
    /** True once the post-mount hooks fired; a repeated rendered() must not re-fire them. */
    private mountSignalled = false;
    /** True while a pointer drag suppresses dispatchChange. */
    private pendingDispatch = false;
    /** Frame of the deferred dispatch's next retry, if one is queued. */
    private dispatchFrame: number | null = null;

    public constructor(options: BlockToolConstructorOptions) {
      this.blockApi = options.block;

      const config = (options.config ?? {}) as Record<string, unknown>;

      this.registry = config[BLOK_PORTAL_REGISTRY_CONFIG_KEY] as BlockPortalRegistry | undefined;

      const toolName = config[BLOK_TOOL_NAME_CONFIG_KEY];
      const builtConfig = publicToolConfig(config);
      const changedConfig = typeof toolName === 'string' ? this.registry?.toolConfig(toolName) : undefined;

      this.configSig = computed(() => (changedConfig?.() ?? builtConfig) as Partial<Config>);

      this.api = options.api;

      // Read the LIVE pointer-drag flag so a mid-drag commit can be deferred
      // (core silently drops a dispatchChange while a drag is active).
      const drag = options.api as unknown as { blocks?: { isPointerDragActive?: boolean } } | undefined;

      this.pointerDrag = (): boolean => drag?.blocks?.isPointerDragActive === true;

      const initial = fillDefaults<Data>(spec.propSchema, (options.data ?? {}) as Record<string, unknown>);

      this.mirror = Object.freeze(clonePlain(initial));
      this.dataSig = signal(initial);
      this.readOnlySig = signal(options.readOnly);
      // Absent origin means a caller that predates the signal; 'api' is core's
      // own default, so it is never mistaken for a user gesture.
      this.origin = options.origin ?? 'api';
      this.replaySource = options.replaySource;

      this.ctx = {
        data: this.dataSig.asReadonly(),
        commit: this.commit,
        block: this.blockApi,
        api: this.api,
        readOnly: this.readOnlySig.asReadonly(),
        config: this.configSig,
        mountChildren: this.mountChildren,
        setToolbarAnchor: this.setToolbarAnchor,
      };
    }

    public render(): HTMLElement {
      const host = document.createElement('div');

      // Core's MutationObserver ignores this subtree, so Angular's DOM writes
      // never register as a user edit.
      host.setAttribute('data-blok-mutation-free', 'true');
      this.hostEl = host;
      this.mountComponent(host);

      return host;
    }

    private mountComponent(host: HTMLElement): void {
      // A probe is never shown, so it needs no component.
      if (this.origin === 'probe') {
        return;
      }

      // Angular takes a component's own element out of the page when it destroys the component.
      const mountEl = spec.viewComponent === undefined ? host : host.appendChild(document.createElement('div'));

      const previousEl = this.mountEl;

      this.mountEl = mountEl;
      this.registry?.register(this.blockApi.id, {
        hostEl: mountEl,
        component: this.currentComponent(),
        context: this.ctx as AngularBlockRenderContext<unknown>,
      });
      // Still there when the previous component never got built.
      if (previousEl !== mountEl) {
        previousEl?.remove();
      }
    }

    private currentComponent(): Type<unknown> {
      return untracked(this.readOnlySig) ? spec.viewComponent ?? spec.component : spec.component;
    }

    private toolContext(): AngularBlockToolContext<Data, Config> {
      return {
        data: untracked(this.dataSig),
        commit: this.commit,
        block: this.blockApi,
        api: this.api,
        readOnly: untracked(this.readOnlySig),
        config: untracked(this.configSig),
      };
    }

    public rendered(): void {
      // The component mounted inside render(), before core gave this block its children.
      this.remountChildren();
      spec.onRendered?.(this.blockApi);

      // register() mounted the component and ran its first change detection
      // synchronously inside render(), and core has now put the host in the
      // document — so this is the settled moment. Once per instance: core
      // re-runs rendered() for a re-materialised block, and a repeated creation
      // signal would seed a container's default children twice. With no
      // registry (vanilla core, no directive) nothing was ever mounted, so
      // there is no settle to report — matching React/Vue, where the signal
      // originates in the component itself.
      if (this.registry === undefined || this.origin === 'probe' || this.mountSignalled) {
        return;
      }

      this.mountSignalled = true;

      const context: AngularBlockMountedContext = {
        origin: this.origin,
        api: this.api,
        ...(this.replaySource === undefined ? {} : { replaySource: this.replaySource }),
      };

      spec.onMounted?.(this.blockApi, context);

      // Creation-only, and after onMounted: a seeding hook must see whatever
      // the mount hook already put in place.
      if (CREATION_ORIGINS.has(this.origin)) {
        spec.onCreated?.(this.blockApi, context);
      }
    }

    public save(): BlockToolData {
      return this.mirror as BlockToolData;
    }

    public async setData(newData: BlockToolData): Promise<boolean> {
      const next = fillDefaults<Data>(spec.propSchema, (newData ?? {}) as Record<string, unknown>);

      // Dedup: identical data → skip the flush, but still return true so core
      // keeps the block in place (no remount).
      if (deepEqual(next, this.mirror)) {
        return true;
      }

      this.mirror = Object.freeze(clonePlain(next));
      this.dataSig.set(next);
      // Synchronous CD: core drives setData outside NgZone, so nothing else
      // schedules a render. Never throw (a throw would make core remount).
      this.registry?.flush(this.blockApi.id);
      this.remountChildren();

      // Resolve after a microtask for interface symmetry with the async core
      // setData contract; CD has already flushed synchronously above.
      await Promise.resolve();

      return true;
    }

    /**
     * In-place read-only toggle. Flips the reactive flag the component reads via
     * `ctx.readOnly`, then flushes CD so the block re-renders read-only WITHOUT a
     * remount (ephemeral state survives). A prototype method (not an arrow field)
     * so core's `supportsInPlaceReadOnly` — which probes the PROTOTYPE — selects
     * the in-place path.
     */
    public setReadOnly(state: boolean): void {
      const shown = this.currentComponent();

      this.readOnlySig.set(state);

      if (this.hostEl === null || this.currentComponent() === shown) {
        this.registry?.flush(this.blockApi.id);

        return;
      }

      // The anchor, the decorators and their watcher belong to the component that leaves.
      this.anchorEl = null;
      this.childAttributes = undefined;
      this.childContentAttributes = undefined;
      this.watchesDecorators = false;
      this.mountComponent(this.hostEl);
    }

    /**
     * Core's toolbar-anchor hook. Always defined so the delegation is one
     * `typeof … === 'function'` probe away, and always resolved fresh against
     * the LIVE host — the anchor element is Angular-rendered, so it does not
     * exist yet when the tool is constructed and may be replaced on any change
     * detection pass. A spec without a resolver returns undefined, which is
     * exactly what core's default positioning already assumes.
     */
    public getToolbarAnchorElement(): HTMLElement | undefined {
      /**
       * An element the component handed over wins — it is the exact node, chosen
       * from inside the template. `isConnected` is the guard that matters: a
       * component that re-renders its anchor can leave a detached node here, and
       * positioning the toolbar against one silently parks it at 0,0.
       */
      const declared = this.anchorEl;

      if (declared !== null && declared.isConnected) {
        return declared;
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
        return spec.onNavigationActivate(event, this.blockApi) === true;
      }

      // Same rule as in core for a tool without this hook: `onNavigationEnter` opens an editor.
      return !untracked(this.readOnlySig) && this.onNavigationEnter(event);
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

    /**
     * `ctx.setToolbarAnchor`. A bound field so the context object handed through
     * DI keeps a stable identity.
     * @param element - the anchor element, or null to fall back to the spec hook
     */
    private readonly setToolbarAnchor = (element: HTMLElement | null): void => {
      this.anchorEl = element;
    };

    public moved(event: MoveEvent): void {
      // No remount: core relocates the host element; the mounted view rides along
      // as its DOM children.
      spec.onMoved?.(this.blockApi, event);
    }

    public removed(removal?: { deleted: boolean }): void {
      // Ownership-scoped: core composes a REPLACEMENT block (which mounts under
      // the SAME id) before it tears this one down, so an unqualified unregister
      // here would destroy the live componentRef and blank the block.
      this.releaseChildren();
      this.registry?.unregister(this.blockApi.id, this.mountEl ?? undefined);
      this.cancelPendingDispatch();
      spec.onRemoved?.(this.blockApi, removal);
    }

    public destroy(): void {
      // Idempotent with removed(); unregister is safe when already absent.
      this.releaseChildren();
      this.registry?.unregister(this.blockApi.id, this.mountEl ?? undefined);
      this.cancelPendingDispatch();
    }

    /**
     * Frees child holders from a slot that left the page. A block that replaces
     * this one never takes a holder out of another block's slot.
     */
    private releaseChildren(): void {
      this.childOrder?.disconnect();
      this.childOrder = null;
      if (this.childHost !== null && !this.childHost.isConnected) {
        this.childHost.replaceChildren();
      }
    }

    /**
     * Container blocks: remember the host (and any per-child decorator) and
     * (re)mount the real child holders.
     */
    private readonly mountChildren = (
      host: HTMLElement,
      childAttributes?: ChildAttributesFn,
      childContentAttributes?: ChildAttributesFn
    ): void => {
      // A host destroyed with the holders inside (an *ngIf collapse) is the
      // new host's to claim back.
      if (this.childHost !== host) {
        this.previousChildHost = this.childHost;
      }
      this.childHost = host;
      if (this.childAttributes !== childAttributes || this.childContentAttributes !== childContentAttributes) {
        this.childAttributes = childAttributes;
        this.childContentAttributes = childContentAttributes;
        this.decoratorsVersion.update((version) => version + 1);
      }
      host.setAttribute(DATA_ATTR.nestedBlocks, '');
      this.remountChildren();
    };

    private remountChildren(): void {
      if (this.childHost === null) {
        return;
      }

      const children = this.blockApi.getChildren();

      // A slotless child's own children live in this slot too. Decoration and
      // the mounted event stay per DIRECT child.
      mountChildBlocks(this.childHost, withSlotlessDescendants(children, id => this.api.blocks.getChildren(id)), this.previousChildHost);
      this.decorateChildren(children);
      this.watchDecorators();
      this.watchChildOrder(this.childHost);
      emitChildrenMounted(this.api, this.blockApi.id, children);
    }

    /** Core reorders the holders on its own, and Angular draws nothing then. */
    private watchChildOrder(host: HTMLElement): void {
      this.childOrder?.disconnect();
      this.childOrder = null;

      if (this.childAttributes === undefined && this.childContentAttributes === undefined) {
        return;
      }

      this.childOrder = new MutationObserver(() => this.decorateChildren(this.blockApi.getChildren()));
      this.childOrder.observe(host, { childList: true });
    }

    private decorateChildren(children: BlockAPI[]): void {
      applyChildDecoration(this.childLedger, children, {
        childAttributes: this.childAttributes,
        childContentAttributes: this.childContentAttributes,
      });
    }

    /** Decorates again when a signal the decorators read changes. */
    private watchDecorators(): void {
      if (this.watchesDecorators || (this.childAttributes === undefined && this.childContentAttributes === undefined)) {
        return;
      }

      this.watchesDecorators = this.registry?.watch(this.blockApi.id, () => {
        this.decoratorsVersion();
        this.decorateChildren(this.blockApi.getChildren());
      }) ?? false;
    }

    /**
     * The only data write path. Merges the patch into the frozen mirror, swaps
     * the reactive snapshot, flushes CD, and fires dispatchChange EXACTLY once —
     * deferring it while a pointer drag is active (core would otherwise silently
     * drop it).
     */
    private readonly commit = (patch: Partial<Data>): void => {
      const next = fillDefaults<Data>(spec.propSchema, {
        ...(untracked(this.dataSig) as Record<string, unknown>),
        ...(patch as Record<string, unknown>),
      });

      // Idempotent: a patch that changes nothing is a full no-op — no signal
      // swap, no CD flush, no dispatchChange — so an effect echoing the current
      // value back through commit can never loop.
      if (deepEqual(next, this.mirror)) {
        return;
      }

      this.mirror = Object.freeze(clonePlain(next));
      this.dataSig.set(next);
      this.registry?.flush(this.blockApi.id);
      this.remountChildren();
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

    Object.defineProperty(AngularBlockTool, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  // An authored describe wins; otherwise agents get the propSchema shape.
  if (spec.statics?.describe === undefined) {
    Object.defineProperty(AngularBlockTool, 'describe', {
      value: () => describeFromPropSchema({
        type: spec.type,
        title: spec.toolbox !== undefined && !Array.isArray(spec.toolbox) && typeof spec.toolbox.title === 'string'
          ? spec.toolbox.title
          : undefined,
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
    Reflect.set(AngularBlockTool.prototype.isReadOnly, Symbol.for('blok.never-read-only'), true);
  }

  return AngularBlockTool;
}
