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
  BlockToolConstructorOptions,
  BlockToolData,
  MoveEvent,
  NavigationStep,
  ToolboxConfig,
} from '@/types';
import { BlockChildren } from './BlockChildren';
import { BlockEntry, type BlockRegistry } from './block-registry';
import type {
  CreateSolidBlockSpec,
  SolidBlockMountedContext,
  SolidBlockOptionalHook,
  SolidBlockRenderProps,
  SolidBlockTool,
  SolidBlockToolContext,
} from './block-types';
import { BLOK_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY, publicConfigOf } from './keys';
import { shareStructure, snapshot } from './plain';
import { solid } from './solid-runtime';
import { buildPortalToolbox, createToolboxReader } from './solid-toolbox';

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
] as const satisfies readonly SolidBlockOptionalHook[];

/** The factory owns these; `statics` cannot replace them. */
const RESERVED_STATICS: readonly string[] = [
  'toolbox',
  'isReadOnlySupported',
  '__isBlokSolidBlock',
  '__buildPortalToolbox',
];

/**
 * Make a block tool from a Solid component.
 *
 * Each block is a root of its own with the contexts of the component that shows
 * the editor. Core owns the element around it, which is marked
 * `data-blok-mutation-free`, so what Solid draws is not taken for typing.
 * @param spec - see {@link CreateSolidBlockSpec}
 */
export function createSolidBlock<Data = BlockToolData, Config = Record<string, unknown>>(
  spec: CreateSolidBlockSpec<Data, Config>
): SolidBlockTool {
  type ToolContext = SolidBlockToolContext<Data, Config>;

  const readToolbox = createToolboxReader(spec.toolbox);

  const SolidBlock = class SolidBlock {
    public static readonly __isBlokSolidBlock = true as const;

    // On the prototype: core looks for `onPaste` there, before it builds a block.
    static {
      for (const name of OPTIONAL_HOOKS) {
        const hook = spec[name] as ((context: ToolContext, ...args: unknown[]) => unknown) | undefined;

        if (hook === undefined) {
          continue;
        }

        Object.defineProperty(this.prototype, name, {
          value(this: SolidBlock, ...args: unknown[]): unknown {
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

    public static __buildPortalToolbox(registry: BlockRegistry, toolName: string): ToolboxConfig | undefined {
      return buildPortalToolbox(spec.toolbox, registry, toolName);
    }

    private readonly blockApi: BlockAPI;
    private readonly api: API;
    private readonly registry: BlockRegistry | undefined;
    private readonly toolName: string | undefined;
    private readonly toolConfig: Readonly<Partial<Config>>;
    private readonly origin: BlockOrigin;
    private readonly replaySource: 'history' | 'remote' | undefined;
    private mirror: Readonly<Data>;
    private readOnly: boolean;
    private hostEl: HTMLElement | null = null;
    private entry: BlockEntry | null = null;
    private anchorEl: HTMLElement | null = null;
    private pendingDispatch = false;
    private dispatchFrame: number | null = null;

    public constructor(options: BlockToolConstructorOptions) {
      const config = (options.config ?? {}) as Record<string, unknown>;
      const toolName = config[BLOK_TOOL_NAME_CONFIG_KEY];

      this.blockApi = options.block;
      this.api = options.api;
      this.registry = config[BLOK_REGISTRY_CONFIG_KEY] as BlockRegistry | undefined;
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
        component: spec.component,
        viewComponent: spec.viewComponent,
        ...this.buildProps(),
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
      this.mirror = shareStructure(this.mirror, next);

      // Core ignores DOM changes only until this promise settles, so draw before
      // that. A microtask first: core may call this from inside a host's effect,
      // where Solid 2 does not draw.
      await Promise.resolve();
      // The mirror, not `next`: the block may have committed in between.
      this.entry?.patch({ data: this.mirror });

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

    private buildProps(): { props: Record<string, unknown>; fixed: Record<string, unknown> } {
      type Live = 'data' | 'readOnly' | 'config';
      const props: Pick<SolidBlockRenderProps<Data, Config>, Live> = {
        data: this.mirror,
        readOnly: this.readOnly,
        config: this.toolConfig,
      };
      const fixed: Omit<SolidBlockRenderProps<Data, Config>, Live> = {
        commit: this.commit,
        block: this.blockApi,
        api: this.api,
        BlockChildren,
        toolbarAnchorRef: this.toolbarAnchorRef,
      };

      return { props: { ...props }, fixed: { ...fixed } };
    }

    private toolContext(): ToolContext {
      // The entry has the config the host passed last.
      const live = solid.untrack(() => this.entry?.props.config) as Readonly<Partial<Config>> | undefined;

      return {
        data: this.mirror,
        // Core reads the DOM right after `merge` and `onPaste`.
        commit: (patch) => {
          if (this.take(patch)) {
            this.entry?.patch({ data: this.mirror });
            this.dispatchChange();
          }
        },
        block: this.blockApi,
        api: this.api,
        readOnly: this.readOnly,
        config: live ?? this.toolConfig,
      };
    }

    /** No cleanup: Solid 2 refuses one in a ref. `getToolbarAnchorElement` looks if the element is still there. */
    private readonly toolbarAnchorRef = (element: HTMLElement): void => {
      this.anchorEl = element;
    };

    private notifyMounted(): void {
      const context: SolidBlockMountedContext = {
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
      if (this.take(patch)) {
        this.entry?.patchLater({ data: this.mirror });
        this.dispatchChange();
      }
    };

    /** Merge a patch into the mirror. False when it changes nothing. */
    private take(patch: Partial<Data>): boolean {
      const next = fillDefaults<Data>(spec.propSchema, {
        ...(this.mirror as Record<string, unknown>),
        // A copy: the block may edit its own list or store in place and pass it again.
        ...(solid.untrack(() => snapshot(patch)) as Record<string, unknown>),
      });

      if (deepEqual(next, this.mirror)) {
        return false;
      }
      this.mirror = shareStructure(this.mirror, next);

      return true;
    }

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
    Object.defineProperty(SolidBlock, key, { value, writable: true, enumerable: true, configurable: true });
  }

  // Core walks the blocks that can be read-only. The method stays callable, and an override in a subclass has no mark.
  if (spec.isReadOnly === undefined) {
    Reflect.set(SolidBlock.prototype.isReadOnly, Symbol.for('blok.never-read-only'), true);
  }

  return SolidBlock;
}
