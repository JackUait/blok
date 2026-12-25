import { markSanitizerConfig } from '@bloklabs/core/adapters';
import type { API, MarkSpec, SanitizerConfig } from '@/types';
import type { InlineTool, InlineToolConstructorOptions, MenuConfig } from '@/types/tools';
import { BlockEntry, type BlockRegistry } from './block-registry';
import { inlineToolContext } from './contexts';
import type {
  CreateSolidInlineToolSpec,
  InlineToolHandle,
  InlineToolMarkOps,
  SolidInlineTool,
  SolidInlineToolRenderProps,
} from './inline-tool';
import { BLOK_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY, publicConfigOf } from './keys';
import type { Component } from './runtime-contract';
import { solid } from './solid-runtime';

interface RootProps extends SolidInlineToolRenderProps {
  component: Component<SolidInlineToolRenderProps>;
  api: InlineToolHandle['api'];
  mark: InlineToolHandle['mark'];
}

/** The icon, with the tool in its context. */
const InlineToolRoot = (props: RootProps): unknown => {
  // Only `active` and `config` change after the first draw.
  const { component, api, mark } = solid.untrack(() => ({ component: props.component, api: props.api, mark: props.mark }));
  const live: SolidInlineToolRenderProps = {
    get active() {
      return props.active;
    },
    get config() {
      return props.config;
    },
  };
  const handle: InlineToolHandle = {
    get active() {
      return props.active;
    },
    get config() {
      return props.config;
    },
    api,
    mark,
  };

  return inlineToolContext.provide(handle, () => solid.component(component, live));
};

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

const bindMark = <State>(
  api: API | undefined,
  mark: MarkSpec<State> | undefined,
  onChange: () => void
): InlineToolMarkOps<State> | null => {
  // A unit test may pass an `api` without marks.
  const marks = api?.marks;

  if (mark === undefined || marks === undefined) {
    return null;
  }
  const changed = <T>(result: T): T => {
    onChange();

    return result;
  };

  return {
    has: () => marks.has(mark),
    toggle: (state) => changed(marks.toggle(mark, state)),
    apply: (state) => changed(marks.apply(mark, state)),
    remove: () => changed(marks.remove(mark)),
    read: () => marks.read(mark),
  };
};

/**
 * Make an inline tool whose toolbar icon is a Solid component.
 *
 * The icon gets `active` and `config` as props. Everything else is in
 * `useInlineTool()`. Core destroys the tool when the toolbar closes, and that
 * ends the icon.
 * @param spec - see {@link CreateSolidInlineToolSpec}
 */
export function createSolidInlineTool<Config = Record<string, unknown>, State = void>(
  spec: CreateSolidInlineToolSpec<Config, State>
): SolidInlineTool<State> {
  const SolidInlineToolClass = class SolidInlineTool implements InlineTool {
    public static readonly __isBlokSolidInlineTool = true as const;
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
    private readonly registry: BlockRegistry | undefined;
    private readonly toolName: string;
    private readonly toolConfig: Record<string, unknown>;
    private readonly key: string;
    private readonly mark: InlineToolMarkOps<State> | null;
    private active = false;

    public constructor(options: InlineToolConstructorOptions) {
      const config: Record<string, unknown> = options?.config ?? {};
      const toolName = config[BLOK_TOOL_NAME_CONFIG_KEY];

      this.api = options?.api;
      this.registry = config[BLOK_REGISTRY_CONFIG_KEY] as BlockRegistry | undefined;
      this.toolName = typeof toolName === 'string' ? toolName : spec.type;
      this.toolConfig = publicConfigOf(config);
      this.key = nextKey(this.toolName);
      // Core asks for the state on its own click handler. On Solid 1 that runs before the icon's `onClick`.
      this.mark = bindMark(this.api, spec.mark, () => this.refreshActive());
    }

    public render(): MenuConfig {
      const host = document.createElement('div');

      host.setAttribute('data-blok-mutation-free', 'true');
      this.registry?.register(
        this.key,
        new BlockEntry({
          hostEl: host,
          component: InlineToolRoot,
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
      Object.defineProperty(SolidInlineToolClass, name, { value, writable: true, enumerable: true, configurable: true });
    }
  }

  return SolidInlineToolClass;
}
