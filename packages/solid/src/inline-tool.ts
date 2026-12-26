import type { API, MarkSnapshot, MarkSpec, SanitizerConfig } from '@/types';
import type { InlineTool, InlineToolConstructable, InlineToolConstructorOptions } from '@/types/tools';
import { inlineToolContext } from './contexts';
import type { Component } from './runtime-contract';

/** Props of an inline tool's `component`: its icon in the toolbar. */
export interface SolidInlineToolRenderProps<Config = Record<string, unknown>> {
  /** Whether the selection has the format. Updated in place. */
  readonly active: boolean;
  /** The tool's options from your `tools` map. A changed value reaches the component. */
  readonly config: Readonly<Partial<Config>>;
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

/** What `createSolidInlineTool` takes. */
export interface CreateSolidInlineToolSpec<Config = Record<string, unknown>, State = void> {
  /** The tool's name, used when the class runs outside `createBlok` and `BlokEditor`. */
  type: string;
  /** Its label in the toolbar. */
  title?: string;
  /** Its key in `toolNames` of your i18n messages. The default is `type`. */
  titleKey?: string;
  /** For example `CMD+SHIFT+H`. */
  shortcut?: string;
  /** Draws the icon. */
  component: Component<SolidInlineToolRenderProps<Config>>;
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

/** What `createSolidInlineTool` returns: a class for the `tools` map. */
export type SolidInlineTool<State = void> = (new (options: InlineToolConstructorOptions) => InlineTool) &
  InlineToolStatics & {
    readonly __isBlokSolidInlineTool: true;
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
 * The inline tool around this component. Call it in the `component` of
 * `createSolidInlineTool`, or in any component inside it.
 */
export function useInlineTool<Config = Record<string, unknown>, State = void>(): InlineToolHandle<Config, State> {
  const handle = inlineToolContext.use();

  if (handle === null) {
    throw new Error('[Blok] useInlineTool() works only in a component of createSolidInlineTool.');
  }

  // The context has one type for every tool. The caller names the types of its own.
  return handle as unknown as InlineToolHandle<Config, State>;
}
