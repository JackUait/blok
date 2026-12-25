import type { JSX } from '@solidjs/web';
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

/** Which editor made a save. */
export interface SaveInfo {
  /** The `recreateKey` that editor was built with. */
  readonly recreateKey: unknown;
}

/** `BlokConfig` without `holder`, which `BlokContent` owns, plus `width`. */
export interface CreateBlokConfig extends Omit<BlokConfig, 'holder' | 'onSave'> {
  /** Content width. Goes through `editor.width.set()`. */
  width?: EditorWidth;
  onSave?: (data: OutputData, api: API, info: SaveInfo) => void;
}

/** Div attributes without the ones that write content: the div belongs to Blok. */
export type ContainerAttributes = Omit<
  JSX.IntrinsicElements['div'],
  'children' | 'innerHTML' | 'innerText' | 'textContent'
>;

export interface BlokContentProps extends ContainerAttributes {
  /** The editor, or null while it is not ready. */
  editor: Blok | null;
}

export type BlokTitleProps = BlokContentProps;

export type BreadcrumbsProps = Omit<BreadcrumbsOptions, 'holder'> & ContainerAttributes;

/** What the `ref` of `BlokEditor` gets. */
export interface BlokEditorHandle {
  /** Reactive. Null before ready and after destroy. */
  instance(): Blok | null;
  /** False before ready. */
  focus(atEnd?: boolean): boolean;
  /** Null before ready. */
  save(): Promise<OutputData | null>;
  render(data: OutputData | LooseOutputData): Promise<void>;
  clear(): Promise<void>;
  /** False before ready. */
  setReadOnly(state?: boolean): Promise<boolean>;
  /** True before ready. */
  confirmLeave(): Promise<boolean>;
}

/** `CreateBlokConfig`, the div of `BlokEditor`, and its own props. */
export interface BlokEditorProps
  extends Omit<CreateBlokConfig, 'onReady'>,
    Omit<ContainerAttributes, keyof CreateBlokConfig | 'ref'> {
  ref?: BlokEditorHandle | ((handle: BlokEditorHandle) => void);
  /** When this changes, a new editor replaces the old one. Use it for the document id. */
  recreateKey?: unknown;
  /** Called once per editor, when it is ready. `ref` is set by then. */
  onReady?: (editor: Blok) => void;
  /** Short for `i18n={{ locale }}`, and wins over it. */
  locale?: string;
  /** Called after a whole document was drawn. */
  onBlocksRendered?: (payload: BlocksRenderedPayload) => void;
  /** Called for each block that was drawn. */
  onBlockRendered?: (payload: BlockRenderedPayload) => void;
}

export interface BlokProviderProps {
  defaults: Partial<CreateBlokConfig>;
  children?: JSX.Element;
}

/** The options of `blocksToHtml`. `root` is left out: the page around it is the root. */
export interface BlokViewContentProps extends Omit<BlocksToHtmlOptions, 'root' | 'title'> {
  data: OutputData | LooseOutputData | null | undefined;
  /** Draws the page title first. */
  documentTitle?: boolean;
}

export interface BlokViewProps extends BlokViewContentProps, Omit<ContainerAttributes, keyof BlokViewContentProps> {}
