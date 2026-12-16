import { SanitizerConfig, ConversionConfig } from '../configs';
import { BlockTool, BlockToolConstructorOptions } from './block-tool';
import { BlockToolData } from './block-tool-data';
import { ToolboxConfig } from './tool-settings';

/**
 * Block equation data: the TeX source, as typed, without `$$` around it.
 */
export interface MathData extends BlockToolData {
  latex: string;
}

/**
 * Block equation constructor options
 */
export type BlockEquationConstructorOptions = BlockToolConstructorOptions<MathData>;

/**
 * Block equation, as in Notion: a TeX source drawn with KaTeX in display
 * mode. A click on it, or Enter while it is selected, opens a LaTeX field.
 * Register it as `math`.
 */
export declare class BlockEquation implements BlockTool {
  static toolbox: ToolboxConfig;
  static sanitize: SanitizerConfig;
  static conversionConfig: ConversionConfig<MathData>;
  static isReadOnlySupported: boolean;
  static acceptsChildren: boolean;
  static blockMenu: { titled: boolean };
  static clipboardHtml(data: Partial<MathData>): string;

  constructor(options: BlockEquationConstructorOptions);

  render(): HTMLElement;
  rendered(): void;
  save(): MathData;
  validate(): boolean;
  setData(data: Partial<MathData>): boolean;
  setReadOnly(state: boolean): void;
  onNavigationEnter(): boolean;
  onNavigationActivate(): boolean;
  removed(): void;
  destroy(): void;
}
