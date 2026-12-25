import { getContext } from 'svelte';
import type { Component } from 'svelte';
import type { API, MarkSnapshot, MarkSpec, SanitizerConfig } from '@/types';
import type { InlineToolConstructable } from '@/types/tools';
import { BLOK_INLINE_TOOL } from './keys.js';

/** Props of an inline tool's `component`: its icon in the toolbar. */
export interface SvelteInlineToolRenderProps<Config = Record<string, unknown>> {
  /** Whether the selection has the format. Updated in place. */
  active: boolean;
  /** The tool's options from your `tools` map. A changed value reaches the component. */
  config: Readonly<Partial<Config>>;
}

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

/** What {@link useInlineTool} returns. Read it as `tool.active`; do not destructure it. */
export interface InlineToolHandle<Config = Record<string, unknown>, State = void> {
  readonly active: boolean;
  readonly config: Readonly<Partial<Config>>;
  /** The editor. Undefined when a test builds the tool without one. */
  readonly api: API | undefined;
  /** Null when the spec has no `mark`. */
  readonly mark: InlineToolMarkOps<State> | null;
}

/** Static members of core's inline tool contract. The rest have a field of their own in the spec. */
export type InlineToolStatics = Pick<
  InlineToolConstructable,
  'describe' | 'allowCaretShortcut' | 'replacesToolbar' | 'tetheredMenu' | 'nativeCaretShortcut' | 'hydrate'
>;

/** What `createSvelteInlineTool` takes. */
export interface CreateSvelteInlineToolSpec<Config = Record<string, unknown>, State = void> {
  /** The tool's name, used when the class runs outside `useBlok` and `BlokEditor`. */
  type: string;
  /** Its label in the toolbar. */
  title?: string;
  /** Its key in `toolNames` of your i18n messages. The default is `type`. */
  titleKey?: string;
  /** For example `CMD+SHIFT+H`. */
  shortcut?: string;
  /** Draws the icon. */
  component: Component<SvelteInlineToolRenderProps<Config>>;
  /** The format, as data. It gives the action, the active state and the sanitizer rules. */
  mark?: MarkSpec<State>;
  /** Your own action. It wins over `mark`. */
  surround?: (range: Range, api?: API) => void;
  /** Your own active state. It wins over `mark`. */
  checkState?: (selection: Selection | null, api?: API) => boolean;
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
 * The inline tool around this component. Call it in the `component` of
 * `createSvelteInlineTool`, or in any component inside it.
 */
export function useInlineTool<Config = Record<string, unknown>, State = void>(): InlineToolHandle<Config, State> {
  const handle = getContext<InlineToolHandle<Config, State> | undefined>(BLOK_INLINE_TOOL);

  if (handle === undefined) {
    throw new Error('[Blok] useInlineTool() works only in a component of createSvelteInlineTool.');
  }

  return handle;
}
