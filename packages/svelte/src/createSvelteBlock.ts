import { flushSync, untrack } from 'svelte';
import type { Attachment } from 'svelte/attachments';
import {
  createChildDecorationLedger,
  deepEqual,
  describeFromPropSchema,
  fillDefaults,
} from '@bloklabs/core/adapters';
import type {
  API,
  BlockAPI,
  BlockOrigin,
  BlockTool,
  BlockToolConstructorOptions,
  BlockToolData,
  MoveEvent,
  NavigationStep,
  ToolboxConfig,
} from '@/types';
import BlockChildren from './BlockChildren.svelte';
import { BlockEntry, type BlockComponent, type BlockPortalRegistry } from './block-portal-registry.svelte.js';
import type {
  BlockToolStatics,
  CreateSvelteBlockSpec,
  SvelteBlockMountedContext,
  SvelteBlockRenderProps,
  SvelteBlockToolContext,
} from './block-types.js';
import { BLOK_PORTAL_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY, publicConfigOf } from './keys.js';
import { snapshot } from './plain.svelte.js';
import { buildPortalToolbox, createToolboxReader } from './svelte-toolbox.js';

/**
 * The origins of a block that was just made. No origin counts too: then a host
 * built the options by hand.
 */
const CREATION_ORIGINS: ReadonlySet<BlockOrigin | undefined> = new Set<BlockOrigin | undefined>([
  undefined,
  'user',
  'api',
  'convert',
]);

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
] as const;

type OptionalHook = (typeof OPTIONAL_HOOKS)[number];

/** The factory owns these; `statics` cannot replace them. */
const RESERVED_STATICS: readonly string[] = [
  'toolbox',
  'isReadOnlySupported',
  '__isBlokSvelteBlock',
  '__buildPortalToolbox',
];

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
} & Pick<BlockTool, OptionalHook>) &
  BlockToolStatics & {
    readonly __isBlokSvelteBlock: true;
    readonly toolbox: ToolboxConfig | undefined;
    readonly isReadOnlySupported: boolean;
    __buildPortalToolbox(registry: BlockPortalRegistry, toolName: string): ToolboxConfig | undefined;
  };

/**
 * Make a block tool from a Svelte component.
 *
 * Each block is a `mount()` of its own with the contexts of the component that
 * shows the editor. Core owns the element around it, which is marked
 * `data-blok-mutation-free`, so what Svelte draws is not taken for typing.
 * @param spec - see {@link CreateSvelteBlockSpec}
 */
export function createSvelteBlock<Data = BlockToolData, Config = Record<string, unknown>>(
  spec: CreateSvelteBlockSpec<Data, Config>
): SvelteBlockTool {
  type ToolContext = SvelteBlockToolContext<Data, Config>;

  const readToolbox = createToolboxReader(spec.toolbox);

  const SvelteBlock = class SvelteBlock {
    public static readonly __isBlokSvelteBlock = true as const;

    // On the prototype: core looks for `onPaste` there, before it builds a block.
    static {
      for (const name of OPTIONAL_HOOKS) {
        const hook = spec[name] as ((context: ToolContext, ...args: unknown[]) => unknown) | undefined;

        if (hook === undefined) {
          continue;
        }

        Object.defineProperty(this.prototype, name, {
          value(this: SvelteBlock, ...args: unknown[]): unknown {
            return hook(this.toolContext(), ...args);
          },
          writable: true,
          configurable: true,
        });
      }
    }

    public static get toolbox(): ToolboxConfig | undefined {
      return readToolbox();
    }

    public static get isReadOnlySupported(): boolean {
      return true;
    }

    public static __buildPortalToolbox(registry: BlockPortalRegistry, toolName: string): ToolboxConfig | undefined {
      return buildPortalToolbox(spec.toolbox, registry, toolName);
    }

    private readonly blockApi: BlockAPI;
    private readonly api: API;
    private readonly registry: BlockPortalRegistry | undefined;
    private readonly toolName: string | undefined;
    private readonly toolConfig: Readonly<Partial<Config>>;
    private readonly origin: BlockOrigin;
    private readonly replaySource: 'history' | 'remote' | undefined;
    private mirror: Readonly<Data>;
    private readOnly: boolean;
    private hostEl: HTMLElement | null = null;
    private entry: BlockEntry | null = null;
    private anchorEl: HTMLElement | null = null;
    private mountSignalled = false;
    private pendingDispatch = false;
    private dispatchFrame: number | null = null;

    public constructor(options: BlockToolConstructorOptions) {
      const config = (options.config ?? {}) as Record<string, unknown>;
      const toolName = config[BLOK_TOOL_NAME_CONFIG_KEY];

      this.blockApi = options.block;
      this.api = options.api;
      this.registry = config[BLOK_PORTAL_REGISTRY_CONFIG_KEY] as BlockPortalRegistry | undefined;
      this.toolName = typeof toolName === 'string' ? toolName : undefined;
      this.toolConfig = publicConfigOf(config) as Readonly<Partial<Config>>;
      this.mirror = fillDefaults<Data>(spec.propSchema, (options.data ?? {}) as Record<string, unknown>);
      this.readOnly = options.readOnly;
      this.origin = options.origin ?? 'api';
      this.replaySource = options.replaySource;
    }

    public render(): HTMLElement {
      const host = document.createElement('div');

      host.setAttribute('data-blok-mutation-free', 'true');
      this.hostEl = host;

      // Core never destroys a probe, so a component in it would live forever.
      if (this.registry === undefined || this.origin === 'probe') {
        return host;
      }

      this.entry = new BlockEntry({
        hostEl: host,
        component: spec.component as unknown as BlockComponent,
        viewComponent: spec.viewComponent as unknown as BlockComponent | undefined,
        props: this.buildProps(),
        toolName: this.toolName,
        scope: {
          block: this.blockApi,
          api: this.api,
          lastSlot: { current: null },
          ledger: createChildDecorationLedger(),
          childWatch: this.registry.childWatch,
        },
        onMounted: () => this.notifyMounted(),
      });
      this.registry.register(this.blockApi.id, this.entry);

      return host;
    }

    public rendered(): void {
      // A document render places the children after the container was drawn.
      this.registry?.childWatch.refresh(this.blockApi.id);
      spec.onRendered?.(this.blockApi);
    }

    public save(): BlockToolData {
      return this.mirror;
    }

    /** Returning true tells core that the block took the data, so it is not built again. */
    public async setData(newData: BlockToolData): Promise<boolean> {
      const next = fillDefaults<Data>(spec.propSchema, newData ?? {});

      if (deepEqual(next, this.mirror)) {
        return true;
      }
      this.mirror = next;
      this.entry?.patch({ data: next });

      // Core ignores DOM changes only until this promise settles, so draw before
      // that. A microtask first: core may call this from inside a host's effect,
      // where `flushSync` does nothing in Svelte's async mode.
      await Promise.resolve();
      flushSync();

      return true;
    }

    /** A method, not a field: core looks for it on the prototype. */
    public setReadOnly(state: boolean): void {
      this.readOnly = state;
      this.entry?.patch({ readOnly: state });
    }

    public getToolbarAnchorElement(): HTMLElement | undefined {
      // A detached element would put the toolbar at 0,0.
      if (this.anchorEl !== null && this.anchorEl.isConnected) {
        return this.anchorEl;
      }

      if (this.hostEl === null) {
        return undefined;
      }

      return spec.getToolbarAnchorElement?.(this.hostEl, this.blockApi) ?? undefined;
    }

    public onNavigationEnter(event: KeyboardEvent): boolean {
      return spec.onNavigationEnter?.(event, this.blockApi) === true;
    }

    public onNavigationActivate(event: KeyboardEvent): boolean {
      if (spec.onNavigationActivate !== undefined) {
        return spec.onNavigationActivate(event, this.blockApi);
      }

      // Same rule as in core for a tool without this hook: `onNavigationEnter` opens an editor.
      return !this.readOnly && this.onNavigationEnter(event);
    }

    public onNavigationFullScreen(): boolean {
      return spec.onNavigationFullScreen?.(this.blockApi) === true;
    }

    public onNavigationStep(move: NavigationStep): boolean {
      return spec.onNavigationStep?.(move, this.blockApi) === true;
    }

    /** No catch: core counts a throw as read-only. */
    public isReadOnly(): boolean {
      return spec.isReadOnly?.(this.blockApi) === true;
    }

    public isDataReadOnly(): boolean {
      return spec.isDataReadOnly?.(this.blockApi) === true;
    }

    public moved(event: MoveEvent): void {
      spec.onMoved?.(this.blockApi, event);
    }

    public removed(removal?: { deleted: boolean }): void {
      this.destroy();
      spec.onRemoved?.(this.blockApi, removal);
    }

    public destroy(): void {
      // With the host: core builds a replacement under the same id before it ends this one.
      this.registry?.unregister(this.blockApi.id, this.hostEl ?? undefined);
      this.cancelPendingDispatch();
    }

    private buildProps(): Record<string, unknown> {
      const props: SvelteBlockRenderProps<Data, Config> = {
        data: this.mirror,
        commit: this.commit,
        block: this.blockApi,
        api: this.api,
        readOnly: this.readOnly,
        config: this.toolConfig,
        BlockChildren,
        toolbarAnchor: this.toolbarAnchor,
      };

      return { ...props };
    }

    private toolContext(): ToolContext {
      // The entry has the config the host passed last.
      const live = untrack(() => this.entry?.props.config) as Readonly<Partial<Config>> | undefined;

      return {
        data: this.mirror,
        // Core reads the DOM right after `merge` and `onPaste`.
        commit: (patch) => {
          this.commit(patch);
          flushSync();
        },
        block: this.blockApi,
        api: this.api,
        readOnly: this.readOnly,
        config: live ?? this.toolConfig,
      };
    }

    private readonly toolbarAnchor: Attachment<HTMLElement> = (element) => {
      this.anchorEl = element;

      return () => {
        // A new anchor may be attached before the old one is cleaned up.
        if (this.anchorEl === element) {
          this.anchorEl = null;
        }
      };
    };

    /** Once per block: hiding the editor mounts its components again. */
    private notifyMounted(): void {
      if (this.mountSignalled) {
        return;
      }
      this.mountSignalled = true;

      const context: SvelteBlockMountedContext = {
        origin: this.origin,
        ...(this.replaySource === undefined ? {} : { replaySource: this.replaySource }),
        api: this.api,
      };

      spec.onMounted?.(this.blockApi, context);
      if (CREATION_ORIGINS.has(this.origin)) {
        spec.onCreated?.(this.blockApi, context);
      }
    }

    private readonly commit = (patch: Partial<Data>): void => {
      // A copy: the block may edit its own `$state` list in place and pass it again.
      const next = fillDefaults<Data>(spec.propSchema, {
        ...(this.mirror as Record<string, unknown>),
        ...(snapshot(patch) as Record<string, unknown>),
      });

      if (deepEqual(next, this.mirror)) {
        return;
      }
      this.mirror = next;
      this.entry?.patch({ data: next });
      this.dispatchChange();
    };

    /** Core drops a change made during a pointer drag, so wait for its end. */
    private dispatchChange(): void {
      if (!this.isPointerDragActive()) {
        this.cancelPendingDispatch();
        this.blockApi.dispatchChange();

        return;
      }

      if (this.pendingDispatch) {
        return;
      }
      this.pendingDispatch = true;

      const retry = (): void => {
        if (this.isPointerDragActive()) {
          this.dispatchFrame = requestAnimationFrame(retry);

          return;
        }
        this.dispatchFrame = null;
        this.pendingDispatch = false;
        this.blockApi.dispatchChange();
      };

      this.dispatchFrame = requestAnimationFrame(retry);
    }

    private isPointerDragActive(): boolean {
      const blocks = (this.api as Partial<API> | undefined)?.blocks;

      return blocks?.isPointerDragActive === true;
    }

    private cancelPendingDispatch(): void {
      if (this.dispatchFrame !== null) {
        cancelAnimationFrame(this.dispatchFrame);
        this.dispatchFrame = null;
      }
      this.pendingDispatch = false;
    }
  };

  const { toolbox, statics } = spec;
  const title = toolbox !== undefined && !Array.isArray(toolbox) ? toolbox.title : undefined;
  const allStatics: Record<string, unknown> = {
    describe: () =>
      describeFromPropSchema({
        type: spec.type,
        title: typeof title === 'string' ? title : undefined,
        propSchema: spec.propSchema,
        richTextFields: statics?.richTextFields,
      }),
    ...Object.fromEntries(
      Object.entries(statics ?? {}).filter(([key, value]) => value !== undefined && !RESERVED_STATICS.includes(key))
    ),
  };

  for (const [key, value] of Object.entries(allStatics)) {
    Object.defineProperty(SvelteBlock, key, { value, writable: true, enumerable: true, configurable: true });
  }

  // Core walks the blocks that can be read-only. The method stays callable, and an override in a subclass has no mark.
  if (spec.isReadOnly === undefined) {
    Reflect.set(SvelteBlock.prototype.isReadOnly, Symbol.for('blok.never-read-only'), true);
  }

  return SvelteBlock;
}
