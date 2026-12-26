import { isFunction } from '../utils';

import type { SanitizerConfig, API as ApiMethods, ToolConfig } from '@/types';
import type { Tool, ToolConstructable, ToolSettings } from '@/types/tools';
import type { BaseToolAdapter as BaseToolAdapterInterface } from '@/types/tools/adapters/base-tool-adapter';
import type { BlockToolAdapter as BlockToolAdapterInterface } from '@/types/tools/adapters/block-tool-adapter';
import type { BlockTuneAdapter as BlockTuneAdapterInterface } from '@/types/tools/adapters/block-tune-adapter';
import type { InlineToolAdapter as InlineToolAdapterInterface } from '@/types/tools/adapters/inline-tool-adapter';
import { ToolType } from '@/types/tools/adapters/tool-type';

/**
 * Keys that are Blok-level settings (not passed to tool constructor)
 */
const BLOK_SETTINGS_KEYS = new Set([
  'class',
  'inlineToolbar',
  'tunes',
  'shortcut',
  'toolbox',
  'config',
  'isInternal',
]);

/**
 * Enum of Tool options provided by user
 */
export enum UserSettings {
  /**
   * Shortcut for Tool
   */
  Shortcut = 'shortcut',
  /**
   * Toolbox config for Tool
   */
  Toolbox = 'toolbox',
  /**
   * Enabled Inline Tools for Block Tool
   */
  EnabledInlineTools = 'inlineToolbar',
  /**
   * Enabled Block Tunes for Block Tool
   */
  EnabledBlockTunes = 'tunes',
  /**
   * Tool configuration
   */
  Config = 'config',
}

/**
 * Enum of Tool options provided by Tool
 */
export enum CommonInternalSettings {
  /**
   * Shortcut for Tool
   */
  Shortcut = 'shortcut',
  /**
   * Sanitize configuration for Tool
   */
  SanitizeConfig = 'sanitize',

}

/**
 * Enum of Tool options provided by Block Tool
 */
export enum InternalBlockToolSettings {
  /**
   * Is line breaks enabled for Tool
   */
  IsEnabledLineBreaks = 'enableLineBreaks',
  /**
   * Tool Toolbox config
   */
  Toolbox = 'toolbox',
  /**
   * Tool conversion config
   */
  ConversionConfig = 'conversionConfig',
  /**
   * Is readonly mode supported for Tool
   */
  IsReadOnlySupported = 'isReadOnlySupported',
  /**
   * Tool paste config
   */
  PasteConfig = 'pasteConfig',
  /**
   * Tool exclusively manages its own child blocks (table cells, column_list
   * columns) — no user gesture may nest an arbitrary block into it
   */
  OwnsChildren = 'ownsChildren',
  /**
   * Which block tools may be DIRECT children of this Tool's block
   * (`{ allow?, deny? }`). The generic form of the Table tool's cell
   * restrictions: any container can declare it, and core enforces it on insert,
   * move and in the toolbox.
   */
  ChildTools = 'childTools',
  /**
   * False when this Tool's block never has children (a page whose body lives
   * in another document). Core refuses every path that would nest a block in it.
   */
  AcceptsChildren = 'acceptsChildren',
  /**
   * False when a click on the block's box off its text never selects it
   * (a table, a database). Unset: the default in BlockToolAdapter.
   */
  ClickSelects = 'clickSelects',
  /**
   * The link a copy carries instead of the block (a page must exist once).
   * Copy, Duplicate and Alt-drag insert it; a paste turns the block into it.
   */
  CopyAsLink = 'copyAsLink',
  /**
   * The html a copy of the block writes for other apps, instead of the
   * rendered block with its buttons and labels.
   */
  ClipboardHtml = 'clipboardHtml',
  /**
   * The data a duplicate gets instead of a copy or a link (a page copied by
   * its host). Duplicate and Alt-drag only; copy and paste still use the link.
   */
  DuplicateData = 'duplicateData',
  /**
   * Async data a toolbox insert waits for (a page id from the host's backend).
   */
  PrepareInsert = 'prepareInsert',
  /**
   * Data the user picks after choosing the tool in the toolbox (the page a
   * link points to). Toolbox only.
   */
  PickInsert = 'pickInsert',
  /**
   * Drops toolbox entries the tool's config does not support (an entry that
   * needs a host hook the host did not opt into).
   */
  FilterToolbox = 'filterToolbox',
  /**
   * The block menu layout: `{ titled, trash }`. Titled heads the menu with the
   * tool's name and puts Turn into first; trash reads Delete as "Move to Trash".
   */
  BlockMenu = 'blockMenu',
  /**
   * A copy of this Tool's block rebuilds its children from its own data (a
   * table's cells), so Duplicate and Alt-drag must not copy them again
   */
  CopiesOwnChildren = 'copiesOwnChildren',
  /**
   * Enter on this Tool's empty LAST child stays INSIDE the container instead of
   * escaping it (a column, a card) — per-tool policy the DOM cannot express,
   * since a callout renders the same nested-blocks slot yet wants the escape
   */
  KeepsChildrenOnEnter = 'keepsChildrenOnEnter',
  /**
   * Deleting this Tool's block deletes its whole subtree instead of promoting
   * its children (a column, a tab: the children make no sense outside it)
   */
  DeletesChildren = 'deletesChildren',
  /**
   * Data fields that, when all match a block's data, make a delete take the
   * subtree like `deletesChildren` (a header with `isToggleable: true`)
   */
  DeletesChildrenWhen = 'deletesChildrenWhen',
  /**
   * The block is a pure layout piece (a column, a tab): no hover toolbar, never
   * a selection unit, and its descendants take no depth indent
   */
  IsLayout = 'isLayout',
  /**
   * The block is not page content (a comment thread): hidden, and skipped by
   * keyboard moves, select-all, copy, Duplicate, find and every export
   */
  IsAnnotation = 'isAnnotation',
  /**
   * Tool stores a host-uploaded asset URL at `data.url` (image, video, audio,
   * file). Lets consumers discover the media-bearing tool set for orphaned-CDN
   * cleanup without hardcoding each tool's data shape.
   */
  AssetKind = 'assetKind',
  /**
   * CSS radius of the rounded frame at the Tool's edge. Core writes it on the
   * block's content wrapper as `--blok-radius-frame`. While the Tool's root
   * carries `data-blok-frame-spans`, the selection plate adds its gap to it
   */
  FrameRadius = 'frameRadius',
  /**
   * Per-tool data-migration hook: upgrades a stored block's `data` from a
   * legacy shape the tool once wrote into the shape it reads today. Runs at load
   * (block composition), before the tool is constructed.
   */
  UpgradeData = 'upgradeData',
  /**
   * The data fields that hold inline rich text. Only these are converted
   * between HTML and segments.
   */
  RichTextFields = 'richTextFields'
}

/**
 * A tool class's `static richTextFields`, or none. The one reader: the block
 * adapter and the database card body both use it, so they agree on which
 * fields convert.
 * @param constructable - the tool class
 */
export const declaredRichTextFields = (constructable: unknown): string[] => {
  const declared: unknown = constructable === null || constructable === undefined
    ? undefined
    : Reflect.get(Object(constructable), InternalBlockToolSettings.RichTextFields);

  return Array.isArray(declared) ? declared.filter((field): field is string => typeof field === 'string') : [];
};

/**
 * Enum of Tool options provided by Inline Tool
 */
export enum InternalInlineToolSettings {
  /**
   * Flag specifies Tool is inline
   */
  IsInline = 'isInline',
}

/**
 * Enum of Tool options provided by Block Tune
 */
export enum InternalTuneSettings {
  /**
   * Flag specifies Tool is Block Tune
   */
  IsTune = 'isTune',
}

export type ToolOptions = Omit<ToolSettings, 'class'>;

type ToolPreparePayload = {
  toolName: string;
  config: ToolConfig;
};

export interface ConstructorOptions<Constructable extends ToolConstructable = ToolConstructable> {
  name: string;
  constructable: Constructable;
  config: ToolOptions;
  api: ApiMethods;
  isDefault: boolean;
  isInternal: boolean;
  defaultPlaceholder?: string | false;
}

/**
 * Base abstract class for Tools
 */
export abstract class BaseToolAdapter<
  Type extends ToolType = ToolType,
  ToolClass extends Tool = Tool,
  Constructable extends ToolConstructable = ToolConstructable
> implements BaseToolAdapterInterface<ToolType, Tool> {
  /**
   * Tool type: Block, Inline or Tune
   */
  public abstract type: Type;

  /**
   * Tool name specified in Blok config
   */
  public name: string;

  /**
   * Flag show is current Tool internal (bundled with Blok core) or not
   */
  public readonly isInternal: boolean;

  /**
   * Flag show is current Tool default or not
   */
  public readonly isDefault: boolean;

  /**
   * Blok API for current Tool
   */
  protected api: ApiMethods;

  /**
   * Current tool user configuration
   */
  protected config: ToolOptions;

  /**
   * Tool's constructable blueprint
   */
  protected readonly constructable: Constructable;

  /**
   * Default placeholder specified in Blok user configuration
   */
  protected defaultPlaceholder?: string | false;

  /**
   * @class
   * @param {ConstructorOptions} options - Constructor options
   */
  constructor({
    name,
    constructable,
    config,
    api,
    isDefault,
    isInternal = false,
    defaultPlaceholder,
  }: ConstructorOptions<Constructable>) {
    this.api = api;
    this.name = name;
    this.constructable = constructable;
    this.config = config;
    this.isDefault = isDefault;
    this.isInternal = isInternal;
    this.defaultPlaceholder = defaultPlaceholder;
  }

  /** Keep class identity for built-in runtime matching. */
  public get toolClass(): Constructable {
    return this.constructable;
  }

  /**
   * Update the editor-level default placeholder. Used by the reactive
   * `editor.placeholder` API so blocks created AFTER the change use the new value.
   * @param value - new default placeholder, false to disable it, undefined for the tool's own
   */
  public setDefaultPlaceholder(value: string | false | undefined): void {
    // Empty text, not no text: without one the tool shows its own hint.
    this.defaultPlaceholder = value === false ? '' : value;
  }

  /**
   * Returns Tool user configuration.
   * Extracts tool-specific options from flat config and merges with nested config.
   */
  public get settings(): ToolConfig {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Internal: reading legacy config for backwards compatibility
    const nestedConfig = (this.config[UserSettings.Config] ?? {});

    // Extract non-Blok keys as tool-specific config
    const flatConfig: Record<string, unknown> = {};

    for (const key of Object.keys(this.config)) {
      if (!BLOK_SETTINGS_KEYS.has(key)) {
        flatConfig[key] = this.config[key as keyof typeof this.config];
      }
    }

    // Merge: nested config first, flat config overrides
    const config = { ...nestedConfig, ...flatConfig };

    if (this.isDefault && !('placeholder' in config) && typeof this.defaultPlaceholder === 'string') {
      config.placeholder = this.defaultPlaceholder;
    }

    return config;
  }

  /**
   * Calls Tool's reset method
   */
  public reset(): void | Promise<void> {
    if (isFunction(this.constructable.reset)) {
      return this.constructable.reset();
    }
  }

  /**
   * Calls Tool's prepare method
   */
  public prepare(): void | Promise<void> {
    const prepare = this.constructable.prepare;

    if (!isFunction(prepare)) {
      return;
    }

    const payload: ToolPreparePayload = {
      toolName: this.name,
      config: this.settings,
    };

    return (prepare as (data: ToolPreparePayload) => void | Promise<void>).call(this.constructable, payload);
  }

  /**
   * Returns shortcut for Tool (internal or specified by user)
   */
  public get shortcut(): string | undefined {
    const toolShortcut = this.constructable[CommonInternalSettings.Shortcut];
    const userShortcut = this.config[UserSettings.Shortcut];

    return userShortcut || toolShortcut;
  }

  /**
   * Returns Tool's sanitizer configuration
   */
  public get sanitizeConfig(): SanitizerConfig {
    return this.constructable[CommonInternalSettings.SanitizeConfig] || {};
  }

  /**
   * Returns true if Tools is inline
   */
  public isInline(): this is InlineToolAdapterInterface {
    return this.type === ToolType.Inline;
  }

  /**
   * Returns true if Tools is block
   */
  public isBlock(): this is BlockToolAdapterInterface {
    return this.type === ToolType.Block;
  }

  /**
   * Returns true if Tools is tune
   */
  public isTune(): this is BlockTuneAdapterInterface {
    return this.type === ToolType.Tune;
  }

  /**
   * Constructs new Tool instance from constructable blueprint
   * @param args
   */

  public abstract create(...args: unknown[]): ToolClass;
}
