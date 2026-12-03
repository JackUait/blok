import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildIconColumnsCount,
  IconBoard20,
  IconCalendar20,
  IconCallout20,
  IconColumns20,
  IconDatabase20,
  IconEmojiFlag20,
  IconEmojiLightbulb20,
  IconEmojiSmile20,
  IconEmojiStar20,
  IconGallery20,
  IconHeaderColumn20,
  IconHeaderRow20,
  IconImage20,
  IconMergeCells20,
  IconPageLayout20,
  IconPaintRoller20,
  IconPreview20,
  IconSelect20,
  IconSpacer20,
  IconSplitCell20,
  IconSplitView20,
  IconTable20,
  IconTableOfContents20,
  IconTabs16,
  IconTabs20,
  IconTabsSide16,
  IconTabsSide20,
  IconTimeline20,
  IconUpload20,
} from '../../../../src/components/icons';

const layoutIcons = {
  IconBoard20, IconCalendar20, IconCallout20, IconColumns20, IconDatabase20,
  IconEmojiFlag20, IconEmojiLightbulb20, IconEmojiSmile20, IconEmojiStar20, IconGallery20,
  IconHeaderColumn20, IconHeaderRow20, IconImage20, IconMergeCells20,
  IconPageLayout20, IconPaintRoller20, IconPreview20, IconSelect20,
  IconSpacer20, IconSplitCell20, IconSplitView20, IconTable20, IconTabs20, IconUpload20,
};

const svgOf = (icon: string): Document => new DOMParser().parseFromString(icon, 'image/svg+xml');

const required = (root: ParentNode, selector: string): Element => {
  const element = root.querySelector(selector);

  if (element === null) {
    throw new Error(`Missing ${selector}`);
  }

  return element;
};

const numberOf = (element: Element, attribute: string): number => {
  const value = element.getAttribute(attribute);

  if (value === null) {
    throw new Error(`Missing ${attribute}`);
  }

  return Number(value);
};

const frameOf = (icon: string): number[] => {
  const frame = required(svgOf(icon), 'rect');

  return ['x', 'y', 'width', 'height', 'rx'].map(attribute => numberOf(frame, attribute));
};

type Point = [number, number];

// Keyline's landscape panel: x, y, width, height, rx.
const PANEL = [3, 4.5, 14, 11, 2.5];

const linePoints = (path: Element): Point[][] => {
  const commands = path.getAttribute('d')?.match(/[MLHVmlhv][^MLHVmlhv]*/g) ?? [];
  const contours: Point[][] = [];
  let x = 0;
  let y = 0;
  let current: Point[] = [];

  commands.forEach(command => {
    const letter = command.charAt(0);
    const values = command.slice(1).match(/-?(?:\d*\.)?\d+/g)?.map(Number) ?? [];
    const relative = letter === letter.toLowerCase();

    if (letter.toLowerCase() === 'm') {
      current = [];
      contours.push(current);
    }

    for (let i = 0; i < values.length;) {
      if (letter.toLowerCase() === 'h') {
        x = (relative ? x : 0) + values[i++];
      } else if (letter.toLowerCase() === 'v') {
        y = (relative ? y : 0) + values[i++];
      } else {
        x = (relative ? x : 0) + values[i++];
        y = (relative ? y : 0) + values[i++];
      }
      current.push([x, y]);
    }
  });

  return contours;
};

/** Path vertices, including arc end points (absolute and relative M/L/H/V/A). */
const arcAwarePoints = (path: Element): Point[] => {
  const commands = path.getAttribute('d')?.match(/[MLHVAZmlhvaz][^MLHVAZmlhvaz]*/g) ?? [];
  const points: Point[] = [];
  let x = 0;
  let y = 0;

  commands.forEach(command => {
    const letter = command.charAt(0);
    const lower = letter.toLowerCase();
    const values = command.slice(1).match(/-?(?:\d*\.)?\d+/g)?.map(Number) ?? [];
    const relative = letter === lower;
    const step = { a: 7, h: 1, v: 1 }[lower] ?? 2;

    for (let i = 0; i + step <= values.length; i += step) {
      const chunk = values.slice(i, i + step);

      if (lower === 'h') {
        x = (relative ? x : 0) + chunk[0];
      } else if (lower === 'v') {
        y = (relative ? y : 0) + chunk[0];
      } else {
        x = (relative ? x : 0) + chunk[step - 2];
        y = (relative ? y : 0) + chunk[step - 1];
      }
      points.push([x, y]);
    }
  });

  return points;
};

const distanceToSegment = ([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number => {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));

  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};

describe('Blok Line layout geometry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(Object.entries(layoutIcons))('%s keeps rounded, explicit house strokes on its 20-unit canvas', (_name, icon) => {
    const svg = required(svgOf(icon), 'svg');
    const shapes = Array.from(svg.querySelectorAll('[stroke="currentColor"]'));

    expect(svg.getAttribute('viewBox')).toBe('0 0 20 20');
    expect(svg.getAttribute('width')).toBe('20');
    expect(svg.getAttribute('height')).toBe('20');
    expect(svg.querySelectorAll('[stroke="currentColor"], [fill="currentColor"]').length).toBeGreaterThan(0);

    for (const shape of shapes) {
      expect(shape.getAttribute('stroke-width')).toBe('1.25');
      expect(shape.getAttribute('stroke-linecap')).toBe('round');
      expect(shape.getAttribute('stroke-linejoin')).toBe('round');
    }
  });

  it.each(Object.entries({ IconImage20, IconTable20, IconHeaderRow20, IconHeaderColumn20, IconColumns20, IconCallout20, IconSelect20 }))(
    '%s shares the panel keyline instead of changing size between menu rows',
    (_name, icon) => {
      expect(frameOf(icon)).toStrictEqual(PANEL);
    }
  );

  it('gives the table one centre row line and a narrow first column, and fills the header band in both header icons', () => {
    const contours = linePoints(required(svgOf(IconTable20), 'path[stroke="currentColor"]'));
    const [x, y, width, height] = PANEL;
    const [row, column] = contours;

    expect(contours).toHaveLength(2);
    // Grid lines stop 0.5 short of the frame; the row splits the panel in half, like the 16.
    expect(row).toStrictEqual([[x + 0.5, y + height / 2], [x + width - 0.5, y + height / 2]]);
    expect(column).toStrictEqual([[column[0][0], y + 0.5], [column[0][0], y + height - 0.5]]);
    expect(column[0][0] - x).toBeLessThan(width / 2);

    // A header is its band filled solid along the frame; the other grid line stops at it.
    const headerRow = svgOf(IconHeaderRow20);
    const headerColumn = svgOf(IconHeaderColumn20);
    const band = 8.75;

    expect(band).toBeLessThan(row[0][1]);
    expect(linePoints(required(headerRow, 'path[stroke="currentColor"]'))).toStrictEqual([[[column[0][0], band], column[1]]]);
    expect(required(headerRow, '[fill="currentColor"]').getAttribute('d')).toBe(`M${x + width} ${band}V7a2.5 2.5 0 0 0-2.5-2.5h-9A2.5 2.5 0 0 0 ${x} 7v${band - 7}Z`);
    expect(linePoints(required(headerColumn, 'path[stroke="currentColor"]'))).toStrictEqual([[[column[0][0], row[0][1]], row[1]]]);
    expect(required(headerColumn, '[fill="currentColor"]').getAttribute('d')).toBe(`M${column[0][0]} ${y}h-2A2.5 2.5 0 0 0 ${x} 7v6a2.5 2.5 0 0 0 2.5 2.5h2Z`);
    expect(svgOf(IconTable20).querySelectorAll('[fill="currentColor"]')).toHaveLength(0);
  });

  it('keeps a full pixel between the preview pupil and both eyelids at 16px', () => {
    const svg = svgOf(IconPreview20);
    const eyelid = required(svg, 'path');
    const pupil = required(svg, 'circle');
    // Two equal arcs over one chord: M x0 y A r r 0 0 1 x1 y A r r 0 0 1 x0 y Z.
    const lids = /^M([\d.]+) ([\d.]+)A([\d.]+) \3 0 0 1 ([\d.]+) \2A\3 \3 0 0 1 \1 \2Z$/.exec(eyelid.getAttribute('d') ?? '');

    expect(lids).not.toBeNull();
    const [x0, lidY, lidRadius, x1] = [lids?.[1], lids?.[2], lids?.[3], lids?.[4]].map(Number);
    const sagitta = lidRadius - Math.sqrt(lidRadius ** 2 - ((x1 - x0) / 2) ** 2);
    const upper = lidY - sagitta;
    const lower = lidY + sagitta;
    const cy = numberOf(pupil, 'cy');
    const radius = numberOf(pupil, 'r');
    const strokeClearance = (numberOf(eyelid, 'stroke-width') + numberOf(pupil, 'stroke-width')) / 2;

    expect((cy - radius - upper - strokeClearance) * 16 / 20).toBeGreaterThanOrEqual(1);
    expect((lower - cy - radius - strokeClearance) * 16 / 20).toBeGreaterThanOrEqual(1);
  });

  it('draws one hill from the left edge to the bottom edge and keeps the sun one unit clear of it', () => {
    const svg = svgOf(IconImage20);
    const sun = required(svg, 'circle');
    const center: Point = [numberOf(sun, 'cx'), numberOf(sun, 'cy')];
    const radius = numberOf(sun, 'r');
    const ridges = linePoints(required(svg, 'path'));
    const [hill] = ridges;
    const gaps = hill.slice(1).map((point, index) => distanceToSegment(center, hill[index], point) - radius - 1.25 / 2);

    // Keyline's accent dot, one clear unit from the ridge.
    expect(radius).toBe(1);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1);
    expect(ridges).toHaveLength(1);
    expect(hill).toHaveLength(3);
    // Both slopes run at 45 degrees.
    expect(hill[1][0] - hill[0][0]).toBe(hill[0][1] - hill[1][1]);
    expect(hill[2][0] - hill[1][0]).toBe(hill[2][1] - hill[1][1]);
    // The ridge starts under the left edge's stroke and ends on the straight part of the bottom edge.
    const [x, y, width, height, rx] = frameOf(IconImage20);

    expect(hill[0][0] - x).toBeGreaterThanOrEqual(0);
    expect(hill[0][0] - x).toBeLessThanOrEqual(1.25 / 2);
    expect(hill[2][1]).toBe(y + height);
    expect(hill[2][0]).toBeLessThanOrEqual(x + width - rx);
  });


  it.each([2, 3, 4, 5])('builds %i equal-width columns on the same rounded panel', count => {
    const icon = buildIconColumnsCount(count);
    const svg = svgOf(icon);
    const dividers = Array.from(svg.querySelectorAll('line'));
    const [x, y, width, height] = PANEL;
    const edges = [x, ...dividers.map(line => numberOf(line, 'x1')), x + width];

    expect(frameOf(icon)).toStrictEqual(PANEL);
    expect(dividers).toHaveLength(count - 1);
    dividers.forEach(line => {
      expect(numberOf(line, 'x1')).toBe(numberOf(line, 'x2'));
      expect(numberOf(line, 'y1')).toBe(y);
      expect(numberOf(line, 'y2')).toBe(y + height);
      expect(line.getAttribute('stroke')).toBe('currentColor');
      expect(line.getAttribute('stroke-width')).toBe('1.25');
    });
    edges.slice(1).forEach((edge, index) => {
      expect(Math.abs(edge - edges[index] - width / count)).toBeLessThanOrEqual(0.01);
    });
  });

  it('draws the timeline as two open pill bars, the lower one starting later, turned about the centre', () => {
    const bars = Array.from(svgOf(IconTimeline20).querySelectorAll('rect'));
    const at = (bar: Element, attribute: string): number => numberOf(bar, attribute);

    expect(bars).toHaveLength(2);
    bars.forEach(bar => {
      expect(at(bar, 'rx')).toBe(at(bar, 'height') / 2);
      // One clear unit inside keeps the bar open.
      expect(at(bar, 'height') - 1.25).toBeGreaterThanOrEqual(1);
      expect(at(bar, 'x')).toBeGreaterThanOrEqual(3);
      expect(at(bar, 'x') + at(bar, 'width')).toBeLessThanOrEqual(17);
    });
    const [upper, lower] = bars;

    expect(at(lower, 'x')).toBeGreaterThan(at(upper, 'x'));
    expect(at(lower, 'y') - at(upper, 'y') - at(upper, 'height') - 1.25).toBeGreaterThanOrEqual(1);
    // The bars overlap in time, and the pair is a half turn of itself about (10, 10).
    expect(at(lower, 'x')).toBeLessThan(at(upper, 'x') + at(upper, 'width'));
    expect(at(upper, 'x') + at(lower, 'x') + at(lower, 'width')).toBe(20);
    expect(at(upper, 'y') + at(lower, 'y') + at(lower, 'height')).toBe(20);
    expect(at(lower, 'width')).toBe(at(upper, 'width'));
  });

  it('draws the board as two open, top-aligned column cards of different heights', () => {
    const svg = svgOf(IconBoard20);
    const cards = Array.from(svg.querySelectorAll('rect'));
    const heights = cards.map(card => numberOf(card, 'height'));
    const [first, second] = cards;

    expect(cards).toHaveLength(2);
    expect(svg.querySelectorAll('[fill="currentColor"]')).toHaveLength(0);
    expect(new Set(heights).size).toBe(2);
    expect(numberOf(second, 'y')).toBe(numberOf(first, 'y'));
    expect(numberOf(second, 'width')).toBe(numberOf(first, 'width'));
    expect(numberOf(second, 'rx')).toBe(numberOf(first, 'rx'));
    cards.forEach(card => {
      expect(numberOf(card, 'width') - 1.25).toBeGreaterThanOrEqual(1.75);
    });
    const gap = numberOf(second, 'x') - numberOf(first, 'x') - numberOf(first, 'width') - 1.25;

    expect(gap * 16 / 20).toBeGreaterThanOrEqual(1);
    // The two columns sit centred on the canvas.
    expect(numberOf(first, 'x') + numberOf(second, 'x') + numberOf(second, 'width')).toBe(20);
  });

  it.each(Object.entries({ IconGallery20, IconPageLayout20, IconSplitView20 }))(
    '%s keeps miniature cards open and separated at 16px',
    (_name, icon) => {
      const cards = Array.from(svgOf(icon).querySelectorAll('rect'));

      expect(cards.length).toBeGreaterThanOrEqual(2);
      cards.forEach(card => {
        // Keyline's small inset rect.
        expect(numberOf(card, 'rx')).toBe(1.5);
        // The 16 tile is 3 tall; enlarged, its interior is 2.5.
        expect(numberOf(card, 'height') - 1.25).toBeGreaterThanOrEqual(2.5);
        expect(numberOf(card, 'width') - 1.25).toBeGreaterThanOrEqual(3);
      });
      for (const [index, card] of cards.entries()) {
        for (const other of cards.slice(index + 1)) {
          const gapX = Math.max(numberOf(other, 'x') - numberOf(card, 'x') - numberOf(card, 'width'),
            numberOf(card, 'x') - numberOf(other, 'x') - numberOf(other, 'width'));
          const gapY = Math.max(numberOf(other, 'y') - numberOf(card, 'y') - numberOf(card, 'height'),
            numberOf(card, 'y') - numberOf(other, 'y') - numberOf(other, 'height'));

          expect(Math.max(gapX, gapY) - 1.25).toBeGreaterThanOrEqual(1.25);
        }
      }
    }
  );

  it('sets the gallery tiles in two rows, at y 4.5 and 11.75, 3.75 tall', () => {
    const tiles = Array.from(svgOf(IconGallery20).querySelectorAll('rect'));

    tiles.forEach(tile => expect(numberOf(tile, 'height')).toBe(3.75));
    expect([...new Set(tiles.map(tile => numberOf(tile, 'y')))]).toStrictEqual([4.5, 11.75]);
  });

  it('keeps the smile on the circular category keyline', () => {
    const outline = required(svgOf(IconEmojiSmile20), 'circle[stroke="currentColor"]');

    expect(['cx', 'cy', 'r'].map(attribute => numberOf(outline, attribute))).toStrictEqual([10, 10, 7]);
  });

  it('cuts the open tab as a notch whose floor curves into its edge, unlike the calendar header', () => {
    const svg = svgOf(IconTabs20);
    const notch = required(svg, 'path');
    const points = arcAwarePoints(notch);
    const [start] = points;
    const end = points[points.length - 1];
    const [x, y, width] = PANEL;
    const calendarHeader = linePoints(required(svgOf(IconCalendar20), 'path'))[0];

    expect(frameOf(IconTabs20)).toStrictEqual(PANEL);
    expect(svg.querySelectorAll('path')).toHaveLength(1);
    expect(svg.querySelector('[fill="currentColor"]')).toBeNull();
    // The tab edge drops from the panel's top, turns, and the floor runs out to the right edge.
    expect(start[1]).toBe(y);
    expect(end[0]).toBe(x + width);
    expect(notch.getAttribute('d')).toMatch(/A/i);
    // It stops at the open tab, so it is not the calendar's line across its whole frame.
    const [calendarX, , calendarWidth] = frameOf(IconCalendar20);

    expect(calendarHeader.map(([px]) => px)).toStrictEqual([calendarX + 0.5, calendarX + calendarWidth - 0.5]);
    expect(Math.min(...points.map(([px]) => px))).toBeGreaterThan(x);
    // The open tab is at least a third of the panel wide.
    expect(start[0] - x).toBeGreaterThanOrEqual(width / 3);
    expect(Math.min(...points.map(([, py]) => py))).toBe(y);
  });

  it.each([
    ['20', IconTabs20, IconTabsSide20],
    ['16', IconTabs16, IconTabsSide16],
  ])('turns the tabs icon on its side on the same frame and line weight at %s', (_size, top, side) => {
    const svg = svgOf(side);
    const points = arcAwarePoints(required(svg, 'path'));
    const [start] = points;
    const end = points[points.length - 1];
    const [x, y, , height] = frameOf(top);
    const weights = (icon: string): Array<string | null> =>
      Array.from(svgOf(icon).querySelectorAll('[stroke]')).map(part => part.getAttribute('stroke-width'));

    expect(frameOf(side)).toStrictEqual(frameOf(top));
    expect(weights(side)).toStrictEqual(weights(top));
    expect(svg.querySelectorAll('path')).toHaveLength(1);
    // The line leaves the frame's left edge, turns, and runs down to its bottom edge.
    expect(start[0]).toBe(x);
    expect(end[1]).toBe(y + height);
    expect(required(svg, 'path').getAttribute('d')).toMatch(/A/i);
    expect(end[0]).toBeGreaterThan(x);
    expect(start[1]).toBeGreaterThan(y);
  });

  it('steps each table of contents row right by the same amount, as three equal rules', () => {
    const paths = Array.from(svgOf(IconTableOfContents20).querySelectorAll('path'));

    expect(paths).toHaveLength(1);

    const segments = linePoints(paths[0]).map(([[a, y], [b]]) => [Math.min(a, b), y, Math.max(a, b)]);
    const steps = segments.slice(1).map(([left], i) => left - segments[i][0]);
    const gaps = segments.slice(1).map(([, y], i) => y - segments[i][1]);

    expect(segments).toHaveLength(3);
    segments.forEach(([left, , right]) => expect(right - left).toBe(segments[0][2] - segments[0][0]));
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps[1]).toBe(steps[0]);
    expect(gaps[1]).toBe(gaps[0]);
    // The staircase is centred: it starts on 3.5 and ends on 16.5, top row to bottom row.
    expect(segments[0][0]).toBe(3.5);
    expect(segments[2][2]).toBe(16.5);
    expect(segments[0][1] + segments[2][1]).toBe(20);
  });

  // research/09 §1: Notion's `layout` glyph, a tall panel beside two squares. Its panel is the
  // split view's first panel and its squares are the gallery's right column.
  it('draws the page layout from the split view panel and the gallery column', () => {
    const rectsOf = (icon: string): string[] => Array.from(svgOf(icon).querySelectorAll('rect'))
      .map(rect => ['x', 'y', 'width', 'height', 'rx'].map(attribute => rect.getAttribute(attribute)).join(' '));
    const [panel, ...squares] = rectsOf(IconPageLayout20);

    expect(panel).toBe(rectsOf(IconSplitView20)[0]);
    const galleryXs = Array.from(svgOf(IconGallery20).querySelectorAll('rect')).map(rect => numberOf(rect, 'x'));

    expect(squares).toEqual(rectsOf(IconGallery20).filter(rect => rect.startsWith(`${Math.max(...galleryXs)} `)));
  });
});
