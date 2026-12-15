import { ConversionConfig, PasteConfig, SanitizerConfig } from '../configs';
import { BlockTool, BlockToolConstructable, BlockToolConstructorOptions } from './block-tool';
import { BlockToolData } from './block-tool-data';
import { RichText } from '../rich-text';
import { ToolboxConfig } from './tool-settings';

/**
 * List styles enum
 */
export type ListStyle = 'unordered' | 'ordered' | 'checklist';

/**
 * A saved list item, as the editor hands it to the host.
 */
export interface ListData extends BlockToolData {
  text: RichText;
  /** List style: unordered, ordered, or checklist */
  style: ListStyle;
  /** Checked state for checklist items */
  checked?: boolean;
  /** Starting number for ordered lists (only applies to root items) */
  start?: number;
  /** Nesting depth level (0 = root, 1 = first indent, etc.) */
  depth?: number;
  /** A to-do's assignees, by person id (`people` in the editor config). Only a checklist item keeps them. */
  assignees?: Array<{ id: string }>;
  /** A to-do's due date, as the date picker stores it: "2026-12-24". Only a checklist item keeps it. */
  due?: string;
}

/**
 * The data the List tool class reads and writes (constructor, `merge`,
 * `validate`, `save`). The editor converts it to {@link ListData} on output.
 */
export interface ListToolData extends BlockToolData {
  /** Inline HTML. */
  text: string;
  /** List style: unordered, ordered, or checklist */
  style: ListStyle;
  /** Checked state for checklist items */
  checked?: boolean;
  /** Starting number for ordered lists (only applies to root items) */
  start?: number;
  /** Nesting depth level (0 = root, 1 = first indent, etc.) */
  depth?: number;
  /** A to-do's assignees, by person id (`people` in the editor config). Only a checklist item keeps them. */
  assignees?: Array<{ id: string }>;
  /** A to-do's due date, as the date picker stores it: "2026-12-24". Only a checklist item keeps it. */
  due?: string;
}

/**
 * List Tool's configuration
 */
export interface ListConfig {
  /** Default list style */
  defaultStyle?: ListStyle;
  /**
   * List styles a block may turn into.
   * When specified, "Turn into" offers only these styles.
   */
  styles?: ListStyle[];
  /**
   * List styles to show in the toolbox.
   * When specified, only these list types will appear as separate entries in the toolbox.
   * If not specified, all list types (unordered, ordered, checklist) will be shown.
   */
  toolboxStyles?: ListStyle[];
  /**
   * Custom color for list items.
   * Accepts any valid CSS color value (hex, rgb, hsl, named colors, etc.)
   */
  itemColor?: string;
  /**
   * Custom font size for list items.
   * Accepts any valid CSS font-size value (px, rem, em, etc.)
   */
  itemSize?: string;
  /** Index signature for additional tool options */
  [key: string]: unknown;
}

/**
 * List Tool constructor options
 */
export type ListConstructorOptions = BlockToolConstructorOptions<ListToolData, ListConfig>;

/**
 * List Tool for the Blok Editor
 * Provides Ordered, Unordered, and Checklist Blocks
 */
export declare class List implements BlockTool {
  /**
   * Tool's Toolbox settings
   */
  static toolbox?: ToolboxConfig;

  /**
   * Sanitizer rules description
   */
  static sanitize?: SanitizerConfig;

  /**
   * Paste substitutions configuration
   */
  static pasteConfig?: PasteConfig | false;

  /**
   * Rules that specified how this Tool can be converted into/from another Tool
   */
  static conversionConfig?: ConversionConfig;

  /**
   * Is Tool supports read-only mode
   */
  static isReadOnlySupported?: boolean;

  constructor(options: ListConstructorOptions);

  /**
   * Return Tool's view
   */
  render(): HTMLElement;

  /**
   * Method that specified how to merge two List blocks.
   * Called by Editor by backspace at the beginning of the Block
   */
  merge(data: ListToolData): void;

  /**
   * Validate List block data
   */
  validate(blockData: ListToolData): boolean;

  /**
   * Extract Tool's data from the view
   */
  save(): ListToolData;
}

/**
 * List Tool constructor
 * @deprecated Use `typeof List` and {@link ListConstructorOptions} instead
 */
export interface ListConstructable extends BlockToolConstructable {
  new(config: ListConstructorOptions): List;
}
