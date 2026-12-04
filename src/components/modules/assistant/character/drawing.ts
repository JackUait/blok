/**
 * Blok, the Ask AI character: a rounded square with two tall eyes and a
 * doodle over his head. Drawn on the icon canvas (20 units, 1.25px line).
 * He has no mouth, in any state.
 */

export const EYE_WIDTH = 1.8;
export const EYE_HEIGHT = 3.4;
export const EYE_X = [7.9, 12.1] as const;
export const EYE_Y = 11.6;

/** Three hand-drawn loops with a loose end. His doodle at rest. */
export const LOOPS = 'M5.9 3.3c2 .5 2.9-2.8 1.4-2.6s-1 3.1 1.2 2.8c1.6-.2 2.2-2.2 1-2.2s-.7 2.5 1.3 2.3c1.6-.2 2.2-2.8 1-2.7s-.6 2.6 1 2.8c.6.1 1-.1 1.3-.5';

/** The line he writes while you type. */
export const LINE = 'M5.6 3.3c.5-1.5 1.1-1.5 1.5 0s1 1.5 1.5 0 1-1.5 1.5 0 1 1.5 1.5 0 1-1.5 1.5 0 1 1.5 1.5 0';

/** The same line in a knot, while he thinks. */
export const TANGLE = 'M6.3 3.7c.4-2.3 2.9-3.5 3.5-2.3.6 1.3-1.3 2.5-2.1 1.5-.9-1.2 1.8-3.1 3.2-2.1 1.3.9.3 2.8-.9 2.6-1.3-.2-.3-2.5 1.3-2.5 1.5 0 2.3 1.3 2.4 2.7';

const Z = 'm0-1.7h1.2l-1.2 1.7h1.2m.5 0';

/** Three z, centred over his head, while he sleeps. */
export const ZZZ = `M7.75 3.9${Z}${Z}${Z}`;

/** His doodle is drawn finer than his body: its tight loops clog at the body's line. */
export const DOODLE_PEN = 0.65;

/** Words are written with a finer pen than his loops, or the letters fill in. */
export const WORD_PEN = 0.62;

const SVG_NS = 'http://www.w3.org/2000/svg';

const PART = 'data-blok-character-part';

/** The copy of a face part inside the body's mask. */
const CUT = 'data-blok-character-cut';

const masks = { made: 0 };

const svgNode = (tag: string, attributes: Record<string, string>, children: SVGElement[] = []): SVGElement => {
  const node = document.createElementNS(SVG_NS, tag);

  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
  node.append(...children);

  return node;
};

/**
 * Builds his drawing.
 * @param size - the px he is shown at
 * @returns the svg, with every moving part marked by `data-blok-character-part`
 */
export const buildCharacter = (size: number): SVGSVGElement => {
  // The line stays 1.25px at any size.
  const line = String(Number((1.25 * 20 / size).toFixed(4)));
  // Happy and flat eyes are short strokes: thinner than 0.85 they vanish at 24px.
  const eyeLine = String(Math.max(Number(line), 0.85));
  const ink = { fill: 'none', stroke: 'currentColor', 'stroke-width': line, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  const eyeInk = { fill: 'none', stroke: 'currentColor', 'stroke-width': eyeLine, 'stroke-linecap': 'round', display: 'none' };
  const eyesMarked = (mark: string): SVGElement[] => EYE_X.flatMap((x) => [
    svgNode('rect', { [mark]: 'eye', x: String(x - EYE_WIDTH / 2), width: String(EYE_WIDTH), fill: 'currentColor' }),
    svgNode('path', { [mark]: 'joy', d: `M${x - 1.25} ${EYE_Y + 0.55}q1.25 -1.9 2.5 0`, ...eyeInk }),
    svgNode('path', { [mark]: 'flat', d: `M${x - 1.2} ${EYE_Y}h2.4`, ...eyeInk }),
  ]);

  masks.made += 1;

  // Several of him share a page, and a mask is found by id.
  const maskId = `blok-character-cut-${masks.made}`;
  const svg = document.createElementNS(SVG_NS, 'svg');

  Object.entries({
    'data-blok-character': 'rest',
    width: String(size),
    height: String(size),
    viewBox: '0 0 20 20',
    overflow: 'visible',
    'aria-hidden': 'true',
    focusable: 'false',
  }).forEach(([key, value]) => svg.setAttribute(key, value));
  svg.append(svgNode('g', { [PART]: 'all' }, [
    // pathLength 1: the pen's place on the line is a 0..1 dash offset.
    svgNode('path', { [PART]: 'doodle', d: LOOPS, pathLength: '1', ...ink, 'stroke-width': String(Number((Number(line) * DOODLE_PEN).toFixed(4))) }),
    // Black in a mask is a hole: a filled body (dark theme) shows his eyes cut out of it.
    // An outlined body has nothing there to cut, so the mask changes nothing.
    svgNode('mask', { id: maskId, maskUnits: 'userSpaceOnUse', x: '-10', y: '-10', width: '40', height: '40' }, [
      svgNode('rect', { x: '-10', y: '-10', width: '40', height: '40', fill: '#fff' }),
      svgNode('g', { [CUT]: 'face', color: '#000' }, eyesMarked(CUT)),
    ]),
    svgNode('g', { [PART]: 'body' }, [svgNode('rect', { x: '3.6', y: '5.9', width: '12.8', height: '12.8', rx: '3.6', mask: `url(#${maskId})`, ...ink })]),
    svgNode('g', { [PART]: 'face', 'data-blok-character-ink': '' }, eyesMarked(PART)),
  ]));

  return svg;
};
