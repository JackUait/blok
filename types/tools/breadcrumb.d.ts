import { SanitizerConfig } from '../configs';
import { BlockTool, BlockToolConstructorOptions } from './block-tool';
import { BlockToolData } from './block-tool-data';
import { PageConfig } from './page';
import { ToolboxConfig, ToolboxConfigEntry } from './tool-settings';

/**
 * Saved data of a Breadcrumb block: nothing. The trail is the page's place,
 * read from `PageConfig.trail` each time.
 */
export interface BreadcrumbData extends BlockToolData {}

export type BreadcrumbConstructorOptions = BlockToolConstructorOptions<BreadcrumbData, PageConfig>;

/**
 * Notion's Breadcrumb block: the pages from the top down to the current one.
 * Takes the page tool's config; it needs `trail`, and uses `href`, `open`
 * and `subscribe`. Past 4 pages it folds into "…", which lists the rest.
 */
export declare class Breadcrumb implements BlockTool {
  static sanitize?: SanitizerConfig;
  static isReadOnlySupported?: boolean;
  static acceptsChildren?: boolean;
  /** Its block menu is headed with its name, as in Notion. */
  static blockMenu?: { titled: boolean };
  /** A click beside the crumbs selects the block, as in Notion. */
  static selectsOnClick?: boolean;
  /** "Breadcrumb" in the "/" menu, in Advanced blocks. */
  static toolbox?: ToolboxConfig;
  /** Hides "Breadcrumb" unless the config has `trail`. */
  static filterToolbox(entries: ToolboxConfigEntry[], config: PageConfig): ToolboxConfigEntry[];
  /** A breadcrumb copies as nothing, as in Notion. */
  static clipboardHtml(): string;

  constructor(options: BreadcrumbConstructorOptions);

  render(): HTMLElement;
  rendered(): void;
  save(): BreadcrumbData;
  validate(): boolean;
  setReadOnly(state: boolean): void;
  onNavigationEnter(): boolean;
  removed(): void;
  destroy(): void;
}
