import type { Component } from 'svelte';
import type { Attachment } from 'svelte/attachments';
import type { PropSchema } from '@bloklabs/core/adapters';
import type {
  API,
  BlockAPI,
  BlockOrigin,
  BlockToolConstructable,
  BlockToolData,
  MenuConfig,
  MoveEvent,
  NavigationStep,
  PageHeaderAction,
  PasteEvent,
  ToolboxConfigEntry,
} from '@/types';

export type { PropSchema, PropSchemaEntry } from '@bloklabs/core/adapters';

/**
 * Attributes for one child block. `null` and `undefined` remove the attribute;
 * `false` writes `"false"`, so CSS can select it.
 */
export type ChildAttributes = Record<string, string | number | boolean | null | undefined>;

/** Props of `BlockChildren`. Signals read in the two functions are followed. */
export interface BlockChildrenProps {
  /** Attributes for the holder of each child: its outer box. One it stops returning is removed. */
  childAttributes?: (child: BlockAPI, index: number) => ChildAttributes;
  /** The same, one level in: where the text box of the child begins. */
  childContentAttributes?: (child: BlockAPI, index: number) => ChildAttributes;
}

/** Props of a block's `component`. */
export interface SvelteBlockRenderProps<Data, Config = Record<string, unknown>> {
  /** The block's data, frozen. To edit a list, copy it: `let rows = $state(data.rows)`. */
  data: Readonly<Data>;
  /**
   * The only way to write data. Merges the patch and records one change. A patch
   * that changes nothing does nothing.
   */
  commit: (patch: Partial<Data>) => void;
  /** This block. */
  block: BlockAPI;
  /** The editor. It is not reactive; `useBlocks` is. */
  api: API;
  /** Follows the editor's read-only mode in place. A block that ignores it stays editable. */
  readOnly: boolean;
  /** The tool's options from your `tools` map. A changed value reaches mounted blocks. */
  config: Readonly<Partial<Config>>;
  /** The place for child blocks. Render it once in a container block. */
  BlockChildren: Component<BlockChildrenProps>;
  /**
   * Marks the element the block toolbar centers on: `<div {@attach toolbarAnchor}>`.
   * It wins over the spec's `getToolbarAnchorElement`. A container whose own part
   * is not editable needs one, or the toolbar sits next to its first child.
   */
  toolbarAnchor: Attachment<HTMLElement>;
}

/** Props of a block's `viewComponent`. */
export type SvelteBlockViewProps<Data, Config = Record<string, unknown>> = Omit<
  SvelteBlockRenderProps<Data, Config>,
  'commit' | 'readOnly'
>;

/** Second argument of `onMounted` and `onCreated`. */
export interface SvelteBlockMountedContext {
  /**
   * Why the block was built. `user`, `api` and `convert`: it is new. `load`,
   * `replay` and `paste`: the document already says what its children are.
   */
  origin: BlockOrigin;
  /**
   * Set only with `origin: 'replay'`: `'history'` is this client's own undo or
   * redo, `'remote'` is a peer's change. Work only the acting client should do
   * belongs to `'history'`.
   */
  replaySource?: 'history' | 'remote';
  /** The editor. */
  api: API;
}

/**
 * First argument of the hooks core calls outside the component (`onPaste`,
 * `merge`, `renderSettings` and so on). Made for each call, so do not keep it.
 */
export type SvelteBlockToolContext<Data, Config = Record<string, unknown>> = Pick<
  SvelteBlockRenderProps<Data, Config>,
  'data' | 'commit' | 'block' | 'api' | 'readOnly' | 'config'
>;

/**
 * Static members of core's block tool contract, such as `ownsChildren`,
 * `conversionConfig` and `pasteConfig`. The factory owns the two left out.
 */
export type BlockToolStatics = Omit<BlockToolConstructable, 'toolbox' | 'isReadOnlySupported'>;

/** A toolbox entry. `icon` and `title` may be components. */
export type SvelteToolboxConfigEntry = Omit<ToolboxConfigEntry, 'icon' | 'title'> & {
  /** Markup, or a component without props. It is drawn once, as markup. */
  icon?: string | Component;
  /**
   * Text that core translates, or a component without props that stays live, so
   * it can follow your own i18n. Set `titleKey` with it, for search. Needs
   * `useBlok` or `BlokEditor`.
   */
  title?: string | Component;
};

export type SvelteToolboxConfig = SvelteToolboxConfigEntry | SvelteToolboxConfigEntry[];

/** What `createSvelteBlock` takes. */
export interface CreateSvelteBlockSpec<Data = BlockToolData, Config = Record<string, unknown>> {
  /** The tool's name. Use the same key in `tools`. */
  type: string;
  /** Its entry, or entries, in the toolbox. */
  toolbox?: SvelteToolboxConfig;
  /** The data shape with its defaults. `save()` returns exactly these keys. */
  propSchema: PropSchema;
  /** Draws the block. */
  component: Component<SvelteBlockRenderProps<Data, Config>>;
  /**
   * Draws the block instead of `component` while the editor is read-only. A
   * switch replaces the component, so its local state is lost.
   */
  viewComponent?: Component<SvelteBlockViewProps<Data, Config>>;
  /**
   * Static members core reads off the tool class.
   * @example
   * ```ts
   * statics: { ownsChildren: true, conversionConfig: { export: 'text', import: 'text' } }
   * ```
   */
  statics?: BlockToolStatics;
  /**
   * The element the block toolbar centers on. Return nothing for core's choice.
   * Inside the component, prefer `{@attach toolbarAnchor}`.
   */
  getToolbarAnchorElement?: (host: HTMLElement, block: BlockAPI) => HTMLElement | null | undefined;
  /** Enter on the selected block. Return true when you handled it; else the caret goes into the block. */
  onNavigationEnter?: (event: KeyboardEvent, block: BlockAPI) => boolean;
  /** Cmd/Ctrl+Enter on the selected block. Without it, `onNavigationEnter` is called. */
  onNavigationActivate?: (event: KeyboardEvent, block: BlockAPI) => boolean;
  /** Space with only this block selected. Return true when a full-screen view opened. */
  onNavigationFullScreen?: (block: BlockAPI) => boolean;
  /** Up and Down in rows this block draws itself. See `BlockTool.onNavigationStep` in core. */
  onNavigationStep?: (move: NavigationStep, block: BlockAPI) => boolean;
  /** True while nobody may edit this block and its children. A throw counts as true. */
  isReadOnly?: (block: BlockAPI) => boolean;
  /** True while only this block's own data is frozen. A throw counts as true. */
  isDataReadOnly?: (block: BlockAPI) => boolean;
  /**
   * Fills the block from pasted content that `statics.pasteConfig` claimed. Write
   * the data with `context.commit`. Without this hook core ignores `pasteConfig`.
   */
  onPaste?: (context: SvelteBlockToolContext<Data, Config>, event: PasteEvent) => void;
  /**
   * Backspace at the start of the next block joins it to this one. Commit the
   * joined data before you return. Without this hook nothing can be joined.
   */
  merge?: (context: SvelteBlockToolContext<Data, Config>, data: Partial<Data>) => void;
  /** Return false to leave the block out of the saved document. */
  validate?: (context: SvelteBlockToolContext<Data, Config>, data: Data) => boolean;
  /** This block's own items in the block menu. Called each time the menu opens. */
  renderSettings?: (context: SvelteBlockToolContext<Data, Config>) => HTMLElement | MenuConfig;
  /** How far the content under the pointer is inset from the block's edges, in px. */
  getContentOffset?: (
    context: SvelteBlockToolContext<Data, Config>,
    hoveredElement: Element
  ) => { left: number; right?: number } | undefined;
  /** Escape with the caret in a block inside this one. Return true to take the key. */
  onNavigationEscape?: (context: SvelteBlockToolContext<Data, Config>, event: KeyboardEvent) => boolean;
  /** Buttons for the row over the page title. Asked only of the first block of a page. */
  pageHeaderActions?: (context: SvelteBlockToolContext<Data, Config>) => PageHeaderAction[];
  /**
   * Asked before a user deletes the block. Return false to keep it. A throw or a
   * rejection deletes it. `blockIds` are the top blocks the delete removes.
   */
  confirmDelete?: (context: SvelteBlockToolContext<Data, Config>, blockIds: string[]) => boolean | Promise<boolean>;
  /** Ids of the blocks under this one that "Duplicate without content" leaves out. */
  contentBlockIds?: (context: SvelteBlockToolContext<Data, Config>) => string[];
  /** True while the user has locked this block. A throw counts as true. */
  isLocked?: (context: SvelteBlockToolContext<Data, Config>) => boolean;
  /** Core put the block in the document. The component may not be drawn yet: see `onMounted`. */
  onRendered?: (block: BlockAPI) => void;
  /** Called once, when the component is drawn and the child blocks are in place. */
  onMounted?: (block: BlockAPI, context: SvelteBlockMountedContext) => void;
  /**
   * Like `onMounted`, but only for a block that was just made: by the user, by
   * the API or by turn-into. Add default children here.
   * @example
   * ```ts
   * onCreated: (block, { api }) => {
   *   if (block.getChildren().length === 0) {
   *     api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id });
   *   }
   * }
   * ```
   */
  onCreated?: (block: BlockAPI, context: SvelteBlockMountedContext) => void;
  /** `event` tells where the block came from and whether it moved with a group. */
  onMoved?: (block: BlockAPI, event: MoveEvent) => void;
  /** `removal.deleted` is true when a local edit deleted the block. */
  onRemoved?: (block: BlockAPI, removal?: { deleted: boolean }) => void;
}
