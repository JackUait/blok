import { markSanitizerConfig } from '@bloklabs/core/adapters';
import type { API, MarkSpec, SanitizerConfig } from '@/types';
import type { InlineTool, InlineToolConstructorOptions, MenuConfig } from '@/types/tools';
import { BlockEntry, type BlockComponent, type BlockPortalRegistry } from './block-portal-registry.svelte.js';
import type { CreateSvelteInlineToolSpec, InlineToolMarkOps, InlineToolStatics } from './inline-tool.js';
import InlineToolRoot from './InlineToolRoot.svelte';
import { BLOK_PORTAL_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY, publicConfigOf } from './keys.js';

// Unknown first: ESLint sees no type for a `.svelte` import, and svelte-check sees the real one.
const inlineToolRoot: unknown = InlineToolRoot;

const INLINE_STATICS = [
  'describe',
  'allowCaretShortcut',
  'replacesToolbar',
  'tetheredMenu',
  'nativeCaretShortcut',
  'hydrate',
] as const;

// An inline tool has no block id, and two of one kind can live at once.
const serial = { last: 0 };

const nextKey = (toolName: string): string => {
  serial.last += 1;

  return `inline-tool:${toolName}:${serial.last}`;
};

const bindMark = <State>(api: API | undefined, mark: MarkSpec<State> | undefined): InlineToolMarkOps<State> | null => {
  // A unit test may pass an `api` without marks.
  const marks = api?.marks;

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
 * Make an inline tool whose toolbar icon is a Svelte component.
 *
 * The icon gets `active` and `config` as props. Everything else is in
 * `useInlineTool()`. Core destroys the tool when the toolbar closes, and that
 * unmounts the icon.
 * @param spec - see {@link CreateSvelteInlineToolSpec}
 */
export function createSvelteInlineTool<Config = Record<string, unknown>, State = void>(
  spec: CreateSvelteInlineToolSpec<Config, State>
): SvelteInlineTool<State> {
  const SvelteInlineToolClass = class SvelteInlineTool implements InlineTool {
    public static readonly __isBlokSvelteInlineTool = true as const;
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
    private readonly toolConfig: Record<string, unknown>;
    private readonly key: string;
    private readonly mark: InlineToolMarkOps<State> | null;
    private active = false;

    public constructor(options: InlineToolConstructorOptions) {
      const config: Record<string, unknown> = options?.config ?? {};
      const toolName = config[BLOK_TOOL_NAME_CONFIG_KEY];

      this.api = options?.api;
      this.registry = config[BLOK_PORTAL_REGISTRY_CONFIG_KEY] as BlockPortalRegistry | undefined;
      this.toolName = typeof toolName === 'string' ? toolName : spec.type;
      this.toolConfig = publicConfigOf(config);
      this.key = nextKey(this.toolName);
      this.mark = bindMark(this.api, spec.mark);
    }

    public render(): MenuConfig {
      const host = document.createElement('div');

      host.setAttribute('data-blok-mutation-free', 'true');
      this.registry?.register(
        this.key,
        new BlockEntry({
          hostEl: host,
          component: inlineToolRoot as BlockComponent,
          props: {
            component: spec.component,
            active: this.active,
            config: this.toolConfig,
            api: this.api,
            mark: this.mark,
          },
          toolName: this.toolName,
        })
      );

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
      const active =
        spec.checkState === undefined
          ? this.mark?.has() === true
          : Boolean(spec.checkState(window.getSelection(), this.api));

      if (active !== this.active) {
        this.active = active;
        this.registry?.setProps(this.key, { active });
      }

      return active;
    }
  };

  for (const name of INLINE_STATICS) {
    const value = spec.statics?.[name];

    if (value !== undefined) {
      Object.defineProperty(SvelteInlineToolClass, name, { value, writable: true, enumerable: true, configurable: true });
    }
  }

  return SvelteInlineToolClass;
}
