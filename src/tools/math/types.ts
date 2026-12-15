import type { BlockToolData } from '../../../types/tools/block-tool-data';

/**
 * Block equation data: the TeX source, as typed. Rendered with KaTeX in
 * display mode each time the block is drawn.
 */
export interface MathData extends BlockToolData {
  latex: string;
}
