import { computed, inject, InjectionToken, signal, untracked, type Signal, type Type } from '@angular/core';
import { markSanitizerConfig } from '@bloklabs/core';

import type { API, MarkSnapshot, MarkSpec, SanitizerConfig } from '@/types';
import type {
  InlineTool,
  InlineToolConstructable,
  InlineToolConstructorOptions,
  MenuConfig,
} from '@/types/tools';

import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  BLOK_TOOL_NAME_CONFIG_KEY,
  publicToolConfig,
  type BlockPortalRegistry,
} from './block-portal-registry';

const INLINE_STATICS = [
  'describe',
  'allowCaretShortcut',
  'replacesToolbar',
  'tetheredMenu',
  'nativeCaretShortcut',
  'hydrate',
] as const;

/** Static members of core's inline tool contract. The rest have a field of their own in the spec. */
export type InlineToolStatics = Pick<InlineToolConstructable, 'describe' | 'allowCaretShortcut' | 'replacesToolbar' | 'tetheredMenu' | 'nativeCaretShortcut' | 'hydrate'>;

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

/** What {@link injectInlineTool} returns. */
export interface AngularInlineToolContext<Config = Record<string, unknown>, State = void> {
  /** Whether the selection has the format. */
  readonly active: Signal<boolean>;
  /** The tool's options from your `tools` map. A changed value reaches an open toolbar. */
  readonly config: Signal<Readonly<Partial<Config>>>;
  /** The editor. */
  readonly api: API;
  /** Null when the spec has no `mark`. */
  readonly mark: InlineToolMarkOps<State> | null;
}

/** What {@link createAngularInlineTool} takes. */
export interface CreateAngularInlineToolSpec<State = void> {
  /** The tool's name, used when the class runs outside `<blok-editor>` and `[blokContent]`. */
  type: string;
  /** Its label in the toolbar. */
  title?: string;
  /** Its key in `toolNames` of your i18n messages. The default is `type`. */
  titleKey?: string;
  /** For example `CMD+SHIFT+H`. */
  shortcut?: string;
  /** The standalone component that draws the icon. It calls {@link injectInlineTool}. */
  component: Type<unknown>;
  /** The format, as data. It gives the action, the active state and the sanitizer rules. */
  mark?: MarkSpec<State>;
  /** Your own action. It wins over `mark`. */
  surround?: (range: Range, api: API) => void;
  /** Your own active state. It wins over `mark`. */
  checkState?: (selection: Selection | null, api: API) => boolean;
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

/** What {@link createAngularInlineTool} returns: a class for the `tools` map. */
export type AngularInlineTool<State = void> = (new (options: InlineToolConstructorOptions) => InlineTool) &
  InlineToolStatics & {
    readonly __isBlokAngularInlineTool: true;
    readonly isInline: true;
    readonly type: string;
    readonly title: string | undefined;
    readonly titleKey: string;
    readonly shortcut: string | undefined;
    readonly mark: MarkSpec<State> | undefined;
    readonly sanitize: SanitizerConfig | undefined;
    readonly isReadOnlySupported: boolean;
  };

const BLOK_INLINE_TOOL = new InjectionToken<AngularInlineToolContext>('BLOK_INLINE_TOOL');

/**
 * The inline tool around this component. Call it in the `component` of
 * {@link createAngularInlineTool}, or in any component inside it.
 */
export function injectInlineTool<Config = Record<string, unknown>, State = void>(): AngularInlineToolContext<Config, State> {
  const context = inject(BLOK_INLINE_TOOL, { optional: true });

  if (context === null) {
    throw new Error('[Blok] injectInlineTool() works only in a component of createAngularInlineTool.');
  }

  return context as unknown as AngularInlineToolContext<Config, State>;
}

// An inline tool has no block id, and two of one kind can live at once.
const serial = { last: 0 };

const nextKey = (toolName: string): string => {
  serial.last += 1;

  return `inline-tool:${toolName}:${serial.last}`;
};

const bindMark = <State>(api: API, mark: MarkSpec<State> | undefined): InlineToolMarkOps<State> | null =>
  mark === undefined
    ? null
    : {
      has: () => api.marks.has(mark),
      toggle: (state) => api.marks.toggle(mark, state),
      apply: (state) => api.marks.apply(mark, state),
      remove: () => api.marks.remove(mark),
      read: () => api.marks.read(mark),
    };

/**
 * Makes an inline tool whose toolbar icon is an Angular component. Core destroys
 * the tool when the toolbar closes, and that destroys the component.
 * @param spec - see {@link CreateAngularInlineToolSpec}
 */
export function createAngularInlineTool<State = void>(
  spec: CreateAngularInlineToolSpec<State>
): AngularInlineTool<State> {
  const AngularInlineToolClass = class AngularInlineTool implements InlineTool {
    public static readonly __isBlokAngularInlineTool = true as const;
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

    private readonly api: API;
    private readonly registry: BlockPortalRegistry | undefined;
    private readonly toolName: string;
    private readonly key: string;
    private readonly active = signal(false);
    private readonly context: AngularInlineToolContext<Record<string, unknown>, State>;

    public constructor(options: InlineToolConstructorOptions) {
      const config = (options.config ?? {}) as Record<string, unknown>;
      const toolName = config[BLOK_TOOL_NAME_CONFIG_KEY];
      const builtConfig = publicToolConfig(config);

      this.api = options.api;
      this.registry = config[BLOK_PORTAL_REGISTRY_CONFIG_KEY] as BlockPortalRegistry | undefined;
      this.toolName = typeof toolName === 'string' ? toolName : spec.type;
      this.key = nextKey(this.toolName);

      const changedConfig = this.registry?.toolConfig(this.toolName);

      this.context = {
        active: this.active.asReadonly(),
        config: computed(() => changedConfig?.() ?? builtConfig),
        api: this.api,
        mark: bindMark(this.api, spec.mark),
      };
    }

    public render(): MenuConfig {
      const host = document.createElement('div');

      host.setAttribute('data-blok-mutation-free', 'true');
      this.registry?.register(this.key, {
        hostEl: host,
        component: spec.component,
        providers: [{ provide: BLOK_INLINE_TOOL, useValue: this.context }],
      });

      return {
        name: this.toolName,
        title: spec.title,
        icon: host,
        onActivate: () => this.activate(),
        isActive: () => this.refreshActive(),
      };
    }

    public destroy(): void {
      this.registry?.unregister(this.key);
    }

    private activate(): void {
      if (spec.surround === undefined) {
        this.context.mark?.toggle();

        return;
      }
      // The range of now: the selection may have changed since `render`.
      const selection = window.getSelection();

      if (selection !== null && selection.rangeCount > 0) {
        spec.surround(selection.getRangeAt(0), this.api);
      }
    }

    private refreshActive(): boolean {
      const active = spec.checkState === undefined
        ? this.context.mark?.has() === true
        : spec.checkState(window.getSelection(), this.api);

      if (active !== untracked(this.active)) {
        this.active.set(active);
        this.registry?.flush(this.key);
      }

      return active;
    }
  };

  for (const name of INLINE_STATICS) {
    const value = spec.statics?.[name];

    if (value !== undefined) {
      Object.defineProperty(AngularInlineToolClass, name, { value, writable: true, enumerable: true, configurable: true });
    }
  }

  return AngularInlineToolClass;
}
