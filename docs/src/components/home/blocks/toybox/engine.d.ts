/** One block: its name, the width and height of its plain piece, and that piece's color. */
export type ToyPiece = [label: string, width: number, height: number, fill: string];

export interface ToyBoxConfig {
  /** The look of the blocks. The site uses "slim". */
  look: 'soft' | 'now' | 'slim' | 'tiles' | 'pebbles' | 'keys';
  /** Blocks stand back up after a knock. */
  upright: boolean;
  /** Blocks have eyes. */
  eyes: boolean;
  pieces: ToyPiece[];
  /** The font of a piece that has no shape of its own and shows its name instead. */
  font: string;
}

export interface ToyBoxScene {
  /** Stops the loop and frees the WebGL context. The canvas cannot be used again. */
  destroy: () => void;
}

/**
 * Starts the toy box in a canvas that fills the tile.
 * @returns null when the canvas has no WebGL
 */
export function createToyBox(box: HTMLElement, canvas: HTMLCanvasElement, cfg: ToyBoxConfig): ToyBoxScene | null;
