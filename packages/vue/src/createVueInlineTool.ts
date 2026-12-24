import {
  defineComponent,
  inject,
  provide,
  shallowRef,
  type Component,
  type InjectionKey,
  type ShallowRef,
  type VNodeChild,
} from 'vue';
import { markSanitizerConfig } from '@bloklabs/core/adapters';
import type { API, MarkSnapshot, MarkSpec, SanitizerConfig } from '@/types';
import type {
  InlineTool,
  InlineToolConstructable,
  InlineToolConstructorOptions,
  MenuConfig,
} from '@/types/tools';
import { readBridge, type BlockPortalRegistry } from './block-portal-registry';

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

const INLINE_STATICS = [
  'describe',
  'allowCaretShortcut',
  'replacesToolbar',
  'tetheredMenu',
  'nativeCaretShortcut',
  'hydrate',
] as const satisfies readonly (keyof InlineToolStatics)[];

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

const BLOK_INLINE_TOOL: InjectionKey<InlineToolHandle> = Symbol('BLOK_INLINE_TOOL');

/**
 * The inline tool around this component. Call it in the `setup` of any
 * component inside the icon that `createVueInlineTool` draws.
 */
export function useInlineTool<Config = Record<string, unknown>, State = void>(): InlineToolHandle<Config, State> {
  const handle = inject(BLOK_INLINE_TOOL, undefined);

  if (handle === undefined) {
    throw new Error('[Blok] useInlineTool() works only in a component of createVueInlineTool.');
  }

  return handle as unknown as InlineToolHandle<Config, State>;
}

const bindMark = <State>(api: API | undefined, mark: MarkSpec<State> | undefined): InlineToolMarkOps<State> | null => {
  // A unit test may pass an `api` without marks.
  const marks = api?.marks as API['marks'] | undefined;

  if (mark === undefined || marks === undefined) {
    return null;
  }

  return {
    has: () => marks.has(mark),
    toggle: (state) => marks.toggle(mark, state),
    apply: (state) => marks.apply(mark, state),
    remove: () => marks.remove(mark),
    read: () => marks.read(mark),
  };
};

// An inline tool has no block id, and two of one kind can live at once.
const serial = { last: 0 };

const nextKey = (toolName: string): string => {
  serial.last += 1;

  return `inline-tool:${toolName}:${serial.last}`;
};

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
export function createVueInlineTool<Config = Record<string, unknown>, State = void>(
  spec: CreateVueInlineToolSpec<Config, State>
): VueInlineTool<State> {
  const VueInlineToolClass = class VueInlineTool implements InlineTool {
    public static readonly __isBlokVueInlineTool = true as const;
    public static readonly isInline = true as const;

    public static get type(): string {
      return spec.type;
    }

    public static get title(): string | undefined {
      return spec.title;
    }

    public static get titleKey(): string {
      return spec.titleKey ?? spec.type;
    }

    public static get shortcut(): string | undefined {
      return spec.shortcut;
    }

    public static get mark(): MarkSpec<State> | undefined {
      return spec.mark;
    }

    public static get sanitize(): SanitizerConfig | undefined {
      return spec.sanitize ?? (spec.mark === undefined ? undefined : markSanitizerConfig(spec.mark));
    }

    public static get isReadOnlySupported(): boolean {
      return spec.isReadOnlySupported ?? false;
    }

    private readonly api: API | undefined;
    private readonly registry: BlockPortalRegistry | undefined;
    private readonly toolName: string;
    private readonly key: string;
    private readonly active = shallowRef(false);
    private readonly mark: InlineToolMarkOps<State> | null;
    private readonly component: Component;

    public constructor(options: InlineToolConstructorOptions) {
      const { registry, toolName, config } = readBridge(options?.config);

      this.api = options?.api;
      this.registry = registry;
      this.toolName = toolName ?? spec.type;
      this.key = nextKey(this.toolName);
      this.mark = bindMark(this.api, spec.mark);

      const handle: InlineToolHandle<Config, State> = {
        active: this.active,
        config: config as InlineToolHandle<Config, State>['config'],
        api: this.api,
        mark: this.mark,
      };

      this.component = defineComponent({
        name: `VueInlineTool(${this.toolName})`,
        setup: () => {
          provide(BLOK_INLINE_TOOL, handle as unknown as InlineToolHandle);

          return spec.setup(handle);
        },
      });
    }

    public render(): MenuConfig {
      const hostEl = document.createElement('div');

      hostEl.setAttribute('data-blok-mutation-free', 'true');
      this.registry?.register(this.key, { hostEl, component: this.component, props: {} });

      return {
        name: this.toolName,
        title: spec.title,
        icon: hostEl,
        onActivate: () => this.activate(),
        isActive: () => this.refreshActive(),
      };
    }

    public destroy(): void {
      this.registry?.unregister(this.key);
    }

    private activate(): void {
      if (spec.surround === undefined) {
        this.mark?.toggle();

        return;
      }

      // The range of now: the selection may have changed since `render`.
      const selection = window.getSelection();

      if (selection !== null && selection.rangeCount > 0) {
        spec.surround(selection.getRangeAt(0), this.api);
      }
    }

    private refreshActive(): boolean {
      this.active.value =
        spec.checkState === undefined
          ? this.mark?.has() === true
          : Boolean(spec.checkState(window.getSelection(), this.api));

      return this.active.value;
    }
  };

  // Only what the spec gives: core reads a missing static as "no".
  for (const name of INLINE_STATICS) {
    const value = spec.statics?.[name];

    if (value !== undefined) {
      Object.defineProperty(VueInlineToolClass, name, { value, writable: true, enumerable: true, configurable: true });
    }
  }

  return VueInlineToolClass;
}
