import { ToolConfig } from './tool-config';
import { ToolConstructable, BlockToolData, MenuConfig, MenuConfigItem } from './index';

/**
 * Permissive type for tool class - accepts any constructor.
 * Runtime validation ensures the tool has required methods.
 */
export type ToolClass = new (...args: any[]) => any;

/**
 * Tool may specify its toolbox configuration
 * It may include several entries as well
 */
export type ToolboxConfig = ToolboxConfigEntry | ToolboxConfigEntry[];

/**
 * Known toolbox sections. When at least one displayed entry declares a
 * section, the toolbox groups entries under labeled section headers rendered
 * in this fixed order: basic → media → database → advanced. Entries without
 * a section are appended after the labeled sections behind a plain separator.
 */
export type ToolboxSection = 'basic' | 'media' | 'database' | 'advanced';

/**
 * Tool's Toolbox settings
 */
export interface ToolboxConfigEntry {
  /**
   * Tool title for Toolbox (human-readable fallback), translated via
   * {@link titleKey}/the `toolNames.*` namespace.
   */
  title?: string;

  /**
   * A live host element rendered in place of the string {@link title} in the
   * toolbox — a mutation-free node an adapter renders its own label into (e.g.
   * a React portal driven by the host's i18n). Used as-is and NOT sent through
   * the `toolNames.*` translation; pair it with {@link titleKey} so multilingual
   * search still has an English term to match.
   */
  titleEl?: HTMLElement;

  /**
   * Translation key for the title (e.g., 'text', 'heading', 'bulletedList').
   * Used to look up translations in the toolNames.* namespace.
   * If provided, the translated value is used; otherwise falls back to title.
   */
  titleKey?: string;

  /**
   * HTML string with an icon for Toolbox
   */
  icon?: string;

  /**
   * May contain overrides for tool default data
   */
  data?: BlockToolData;

  /**
   * Unique name for the toolbox entry, used for data-blok-item-name attribute.
   * If not provided, falls back to the tool name.
   * Useful when a tool has multiple toolbox entries (e.g., list with ordered/unordered/checklist variants).
   */
  name?: string;

  /**
   * Additional search terms for the tool (e.g., ['h1', 'title', 'header']).
   * Users can search by these aliases in addition to the displayed title.
   * Terms are matched case-insensitively.
   */
  searchTerms?: string[];

  /**
   * Translation keys for localized search aliases (e.g., ['divider', 'separator']).
   * Each key is resolved via `searchTerms.{key}` in the i18n system.
   * The translated strings are added to searchTerms at runtime for multilingual search.
   */
  searchTermKeys?: string[];

  /**
   * Shortcut hint to display in the toolbox (e.g., '#', '##', '-', '1.', '[]').
   * This is displayed as a secondary label next to the tool title.
   * Unlike tool-level shortcuts, these are per-entry hints for tools with multiple variants.
   */
  shortcut?: string;

  /**
   * Toolbox section this entry is grouped under (per-entry, so one tool can
   * spread entries across sections — e.g. headings in 'basic', toggle
   * headings in 'advanced'). Omit it to keep the entry in the trailing
   * unlabeled group; when NO displayed entry declares a section the toolbox
   * stays a flat list.
   */
  section?: ToolboxSection;

  /**
   * Leaves this entry out of the plain list; typing in the menu still finds it.
   * For rarer variants, such as heading levels 5 and 6. Ignored for a level
   * the host names in its `levels` config.
   */
  searchOnly?: boolean;

  /**
   * Card shown beside this entry while it is hovered or keyboard-focused in
   * the toolbox: a small drawing of the block and a one-line caption.
   * Entries without it show no card.
   */
  preview?: ToolboxPreviewConfig;
}

/**
 * Toolbox hover preview for one entry.
 */
export interface ToolboxPreviewConfig {
  /**
   * Draws the block. Called each time the card shows the entry, so return a
   * fresh element. It is placed on a fixed-size page surface that clips overflow.
   */
  render: () => HTMLElement;

  /**
   * Caption under the drawing, used as-is when {@link descriptionKey} is absent.
   */
  description?: string;

  /**
   * Full i18n key of the caption (e.g. 'toolbox.preview.text').
   */
  descriptionKey?: string;

  /**
   * Values for `{placeholders}` in the translated caption.
   */
  descriptionParams?: Record<string, string | number>;
}

/**
 * Object passed to the Tool's constructor by {@link BlokConfig#tools}
 *
 * @template Config - the structure describing a config object supported by the tool
 */
export interface ExternalToolSettings<Config extends object = Record<string, unknown>> {

  /**
   * Tool's class - accepts any constructor, validated at runtime
   */
  class: ToolConstructable | ToolClass;

  /**
   * User configuration object that will be passed to the Tool's constructor
   */
  config?: ToolConfig<Config>;

  /**
   * Is need to show Inline Toolbar.
   * Can accept array of Tools for InlineToolbar or boolean.
   */
  inlineToolbar?: boolean | string[];

  /**
   * BlockTunes for Tool
   * Can accept array of tune names or boolean.
   */
  tunes?: boolean | string[];

  /**
   * Define shortcut that will render Tool, such as `CMD+SHIFT+H`.
   * `CMD` is Command on a Mac, iPad and iPhone, and Ctrl elsewhere.
   * `CTRL` also takes Control on a Mac, where the system uses Control to edit text.
   */
  shortcut?: string;

  /**
   * Tool's Toolbox settings
   * It will be hidden from Toolbox when false is specified.
   */
  toolbox?: ToolboxConfig | false;

  /**
   * Additional search terms for finding this tool in the toolbox.
   * Merged with any searchTerms defined in the tool's toolbox config.
   * Useful for adding locale-specific search terms.
   */
  searchTerms?: string[];
}

/**
 * For internal Tools 'class' property is optional
 */
export type InternalToolSettings<Config extends object = Record<string, unknown>> = Omit<ExternalToolSettings<Config>, 'class'> & Partial<Pick<ExternalToolSettings<Config>, 'class'>>;

/**
 * Keys that Blok extracts from tool settings (not passed to tool constructor)
 */
export type BlokToolSettingsKeys = 'class' | 'inlineToolbar' | 'tunes' | 'shortcut' | 'toolbox' | 'config';

/**
 * Flat tool settings - tool-specific options at top level.
 * Blok extracts known keys and passes the rest as `config` to the tool.
 */
export interface FlatToolSettings<Config extends object = Record<string, unknown>> {
  /**
   * Tool's class
   */
  class: ToolConstructable | ToolClass;

  /**
   * Is need to show Inline Toolbar.
   * Defaults to true for block tools.
   */
  inlineToolbar?: boolean | string[];

  /**
   * BlockTunes for Tool
   */
  tunes?: boolean | string[];

  /**
   * Define shortcut that will render Tool, such as `CMD+SHIFT+H`.
   * `CMD` is Command on a Mac, iPad and iPhone, and Ctrl elsewhere.
   * `CTRL` also takes Control on a Mac, where the system uses Control to edit text.
   */
  shortcut?: string;

  /**
   * Tool's Toolbox settings
   */
  toolbox?: ToolboxConfig | false;

  /**
   * Legacy nested config - merged with top-level tool options
   * @deprecated Use flat config instead
   */
  config?: ToolConfig<Config>;

  /**
   * Tool-specific options (placeholder, levels, etc.)
   * These are passed to the tool constructor as `config`
   */
  [key: string]: unknown;
}

/**
 * Union of all tool settings formats
 */
export type ToolSettings<Config extends object = Record<string, unknown>> =
  | InternalToolSettings<Config>
  | ExternalToolSettings<Config>
  | FlatToolSettings<Config>;
