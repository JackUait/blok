/** One stroke: an SVG path, or a list of points whose y axis runs up from `flip`. */
type GuideStroke = string | [number, number][];

export interface StrokeOrder {
  flip: number;
  /** One list of strokes per sign of the word, in writing order. */
  glyphs: GuideStroke[][];
}

/**
 * Greetings written in a person's stroke order instead of one worked out from the letter shapes.
 * Empty on purpose: the known sets (Japanese, Chinese) come under share-alike licenses that are not cleared for this site.
 */
export const STROKE_ORDERS: Record<string, StrokeOrder> = {};
