import type {
  API,
  Blok,
  BlockRenderedPayload,
  BlocksRenderedPayload,
  BlokConfig,
  BreadcrumbsOptions,
  EditorWidth,
  LooseOutputData,
  OutputData,
} from '@/types';
import type { BlocksToHtmlOptions } from '@/types/view';
import type { HTMLAttributes } from 'svelte/elements';

/** What a save is of. */
export interface SaveInfo {
  /**
   * The `recreateKey` the saving editor was built with. The last save of a closed
   * editor can arrive after your own variables moved to the next document, so take
   * the document id from here.
   */
  readonly recreateKey: unknown;
}

/**
 * `BlokConfig` without `holder`, which `BlokContent` owns, plus `width`.
 *
 * `hideToolbar`, `toolbarPosition`, `inlineToolbar`, `theme`, `contrast`, `width`
 * and `style.tokens` go back to the default when they are taken away.
 * `placeholder` keeps its last text; pass `false` to clear it.
 */
export interface UseBlokConfig extends Omit<BlokConfig, 'holder' | 'onSave'> {
  /** Called with the document after an edit. */
  onSave?(data: OutputData, api: API, info: SaveInfo): void;
  /** Content width. Goes through `editor.width.set()`. */
  width?: EditorWidth;
}

/** Div attributes without `children`: the div belongs to Blok. */
export type ContainerAttributes = Omit<HTMLAttributes<HTMLDivElement>, 'children'>;

export interface BlokContentProps extends ContainerAttributes {
  /** The editor, or null while it is not ready. */
  editor: Blok | null;
}

export type BlokTitleProps = BlokContentProps;

export type BreadcrumbsProps = Omit<BreadcrumbsOptions, 'holder'> & ContainerAttributes;

/** `BlokConfig` without `holder`, the div of `BlokEditor`, and its own props. */
export interface BlokEditorProps
  extends Omit<UseBlokConfig, 'onReady'>,
    Omit<ContainerAttributes, keyof UseBlokConfig> {
  /** When this changes, a new editor replaces the old one. Use it for the document id. */
  recreateKey?: unknown;
  /** Called once per editor, when it is ready. `bind:this` is set by then. */
  onReady?: (editor: Blok) => void;
  /** Short for `i18n={{ locale }}`, and wins over it. */
  locale?: string;
  /** Called after a whole document was drawn. */
  onBlocksRendered?: (payload: BlocksRenderedPayload) => void;
  /** Called for each block that was drawn. */
  onBlockRendered?: (payload: BlockRenderedPayload) => void;
}

/** What `bind:this` on `BlokEditor` gives. */
export interface BlokEditorExports {
  instance(): Blok | null;
  focus(atEnd?: boolean): boolean;
  save(): Promise<OutputData | null>;
  render(data: OutputData | LooseOutputData): Promise<void>;
  clear(): Promise<void>;
  setReadOnly(state?: boolean): Promise<boolean>;
  confirmLeave(): Promise<boolean>;
}

/** The options of `blocksToHtml`, plus div attributes. `root` is left out: the div is the root. */
export interface BlokViewProps extends Omit<BlocksToHtmlOptions, 'root' | 'title'>, Omit<ContainerAttributes, 'title'> {
  data: OutputData | LooseOutputData | null | undefined;
  /** `true` draws the page title first. A string is the `title` attribute of the div. */
  title?: boolean | string | null;
}

export type { Blok, BlockRenderedPayload, BlocksRenderedPayload, LooseOutputData, OutputData };
