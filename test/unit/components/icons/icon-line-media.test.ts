import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Icons from '../../../../src/components/icons';

const svgOf = (icon: string): SVGSVGElement => {
  const document = new DOMParser().parseFromString(icon, 'image/svg+xml');
  const svg = document.querySelector('svg');

  if (svg === null || document.querySelector('parsererror') !== null) {
    throw new Error('Invalid SVG');
  }

  return svg;
};

const required = (element: Element, attribute: string): string => {
  const value = element.getAttribute(attribute);

  if (value === null) {
    throw new Error(`Missing ${attribute} on ${element.tagName}`);
  }

  return value;
};

type Point = [number, number];

interface Segment {
  cmd: string;
  from: Point;
  points: Point[];
  arc?: { rx: number; ry: number; large: number; sweep: number };
}

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

// Every command made absolute: H/V become L, S/T get their reflected control point.
const segmentsOf = (d: string): Segment[] => {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+)(?:e-?\d+)?/g) ?? [];
  const out: Segment[] = [];
  let pen: Point = [0, 0];
  let start: Point = [0, 0];
  let cmd = '';
  let index = 0;

  while (index < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[index])) {
      cmd = tokens[index];
      index += 1;
    }
    const upper = cmd.toUpperCase();
    const relative = cmd !== upper;
    const args = tokens.slice(index, index + ARITY[upper]).map(Number);

    index += ARITY[upper];
    const at = (x: number, y: number): Point => relative ? [pen[0] + x, pen[1] + y] : [x, y];
    const previous = out[out.length - 1];
    const reflect = (): Point => {
      const control = previous !== undefined && ['C', 'Q'].includes(previous.cmd) ? previous.points[previous.points.length - 2] : pen;

      return [2 * pen[0] - control[0], 2 * pen[1] - control[1]];
    };
    let segment: Segment;

    switch (upper) {
      case 'M': segment = { cmd: 'M', from: pen, points: [at(args[0], args[1])] }; start = segment.points[0]; cmd = relative ? 'l' : 'L'; break;
      case 'L': segment = { cmd: 'L', from: pen, points: [at(args[0], args[1])] }; break;
      case 'H': segment = { cmd: 'L', from: pen, points: [[relative ? pen[0] + args[0] : args[0], pen[1]]] }; break;
      case 'V': segment = { cmd: 'L', from: pen, points: [[pen[0], relative ? pen[1] + args[0] : args[0]]] }; break;
      case 'C': segment = { cmd: 'C', from: pen, points: [at(args[0], args[1]), at(args[2], args[3]), at(args[4], args[5])] }; break;
      case 'S': segment = { cmd: 'C', from: pen, points: [reflect(), at(args[0], args[1]), at(args[2], args[3])] }; break;
      case 'Q': segment = { cmd: 'Q', from: pen, points: [at(args[0], args[1]), at(args[2], args[3])] }; break;
      case 'T': segment = { cmd: 'Q', from: pen, points: [reflect(), at(args[0], args[1])] }; break;
      case 'A': segment = { cmd: 'A', from: pen, points: [at(args[5], args[6])], arc: { rx: args[0], ry: args[1], large: args[3], sweep: args[4] } }; break;
      default: segment = { cmd: 'Z', from: pen, points: [start] };
    }
    out.push(segment);
    pen = segment.points[segment.points.length - 1];
  }

  return out;
};

const subpathsOf = (path: Element): Point[][] => segmentsOf(required(path, 'd')).reduce<Point[][]>((all, segment) => {
  if (segment.cmd === 'M') {
    all.push([]);
  }
  if (segment.cmd !== 'Z') {
    all[all.length - 1].push(segment.points[segment.points.length - 1]);
  }

  return all;
}, []);

const boxOf = (rect: Element): number[] => ['x', 'y', 'width', 'height', 'rx'].map((attribute) => Number(required(rect, attribute)));

const imageFrame = (): Element => {
  const frame = svgOf(Icons.IconImage20).querySelector('rect');

  if (frame === null) {
    throw new Error('Missing image frame');
  }

  return frame;
};

// Keyline: neighbouring strokes keep one unit of clear space between their ink.
const CLEAR = 1;

// These four carry no width/height: CSS sizes them.
const overlayIcons = {
  IconImageBroken20: Icons.IconImageBroken20,
  IconUploadFailed20: Icons.IconUploadFailed20,
  IconLinkExternal20: Icons.IconLinkExternal20,
  IconArrowDownLine20: Icons.IconArrowDownLine20,
};

describe('Blok Line media family', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(Object.entries(overlayIcons))('%s retains CSS sizing and uses the same optical stroke as menu icons', (_name, icon) => {
    const svg = svgOf(icon);

    expect(svg.getAttribute('viewBox')).toBe('0 0 20 20');
    expect(svg.hasAttribute('width')).toBe(false);
    expect(svg.hasAttribute('height')).toBe(false);

    for (const shape of Array.from(svg.children)) {
      const stroke = shape.getAttribute('stroke') ?? svg.getAttribute('stroke');

      if (stroke === null || stroke === 'none') {
        continue;
      }

      expect(shape.getAttribute('stroke')).toBe('currentColor');
      expect(Number(required(shape, 'stroke-width'))).toBe(1.25);
      expect(shape.getAttribute('stroke-linecap') ?? svg.getAttribute('stroke-linecap')).toBe('round');
      expect(shape.getAttribute('stroke-linejoin') ?? svg.getAttribute('stroke-linejoin')).toBe('round');
    }
  });

  it.each([
    ['video', Icons.IconVideo20],
  ])('%s uses the image family frame', (_name, icon) => {
    const frame = svgOf(icon).querySelector('rect');

    expect(frame).not.toBeNull();

    if (frame === null) {
      return;
    }

    expect(boxOf(frame)).toEqual(boxOf(imageFrame()));
  });

  it('floats a small window inside the image frame, clear of its inline-end and bottom edges', () => {
    const svg = svgOf(Icons.IconPlayerPip20);
    const [frame, window] = Array.from(svg.querySelectorAll('rect'));

    if (frame === undefined || window === undefined) {
      throw new Error('Missing picture-in-picture parts');
    }

    const [frameX, frameY, frameWidth, frameHeight] = boxOf(frame);
    const [x, y, width, height] = boxOf(window);
    const stroke = Number(required(frame, 'stroke-width'));

    expect(svg.children).toHaveLength(2);
    expect(boxOf(frame)).toEqual(boxOf(imageFrame()));
    expect(window.getAttribute('rx')).toBe('1.25');
    expect(window.getAttribute('stroke')).toBe('currentColor');
    expect(window.getAttribute('fill')).toBeNull();
    // The window sits in the bottom-right quarter, one Keyline gap inside the frame.
    expect(x + width / 2).toBeGreaterThan(frameX + frameWidth / 2);
    expect(y + height / 2).toBeGreaterThan(frameY + frameHeight / 2);
    expect(frameX + frameWidth - (x + width) - stroke).toBeGreaterThanOrEqual(CLEAR);
    expect(frameY + frameHeight - (y + height) - stroke).toBeGreaterThanOrEqual(CLEAR);
  });

  it('slides one outlined block between two text lines to show alignment', () => {
    const icons = [Icons.IconAlignLeft20, Icons.IconAlignCenter20, Icons.IconAlignRight20].map(icon => svgOf(icon));
    const stroke = 1.25;
    const blocks = icons.map((svg) => {
      const rects = Array.from(svg.querySelectorAll('rect'));

      expect(rects).toHaveLength(1);
      expect(rects[0].getAttribute('fill')).toBeNull();
      expect(required(rects[0], 'stroke')).toBe('currentColor');
      expect(Number(required(rects[0], 'stroke-width'))).toBe(stroke);

      return ['x', 'y', 'width', 'height', 'rx'].map(name => Number(required(rects[0], name)));
    });

    // Left edge, centre and right edge of the text lines (x 3.5 to 16.5).
    expect(blocks[0][0]).toBe(3.5);
    expect(blocks[1][0] + blocks[1][2] / 2).toBe(10);
    expect(blocks[2][0] + blocks[2][2]).toBe(16.5);
    blocks.forEach(block => expect(block.slice(1)).toEqual(blocks[0].slice(1)));

    icons.forEach((svg) => {
      expect(svg.querySelectorAll('[fill="currentColor"]')).toHaveLength(0);
      expect(Array.from(svg.querySelectorAll('path'), path => path.getAttribute('d'))).toEqual(['M3.5 3.5h13M3.5 16.5h13']);
    });

    const [, y, , height] = blocks[0];

    expect(y - stroke / 2 - (3.5 + stroke / 2)).toBeGreaterThanOrEqual(stroke);
    expect(16.5 - stroke / 2 - (y + height + stroke / 2)).toBeGreaterThanOrEqual(stroke);
  });

  it('points two mirrored theater arrows outward from the centre of the image frame', () => {
    const svg = svgOf(Icons.IconPlayerTheater20);
    const screen = svg.querySelector('rect');
    const arrows = svg.querySelector('path');

    if (screen === null || arrows === null) {
      throw new Error('Missing theater parts');
    }

    const [frameX] = boxOf(screen);
    const [leftShaft, leftHead, rightShaft, rightHead] = subpathsOf(arrows);
    const mirror = (points: Point[]): Point[] => points.map(([x, y]): Point => [20 - x, y]);

    expect(boxOf(screen)).toEqual(boxOf(imageFrame()));
    expect(subpathsOf(arrows)).toHaveLength(4);
    expect(rightShaft).toEqual(mirror(leftShaft));
    expect(rightHead).toEqual(mirror(leftHead));
    // The shaft runs along the centre line, away from the centre, and ends at the head's tip.
    expect(leftShaft.map(([, y]) => y)).toEqual([10, 10]);
    expect(leftShaft[1][0]).toBeLessThan(leftShaft[0][0]);
    expect(leftShaft[0][0]).toBeLessThan(10);
    expect(leftHead[1]).toEqual(leftShaft[1]);
    expect([leftHead[0][0], leftHead[2][0]]).toEqual([leftHead[1][0] + 1.75, leftHead[1][0] + 1.75]);
    expect([leftHead[0][1], leftHead[2][1]]).toEqual([10 - 1.75, 10 + 1.75]);
    expect(leftHead[1][0] - frameX - 1.25).toBeGreaterThanOrEqual(CLEAR);
  });

  it('cracks the IconImage20 frame from its top edge to its bottom edge, clear of the sun', () => {
    const broken = svgOf(Icons.IconImageBroken20);
    const frame = broken.querySelector('rect');
    const paths = Array.from(broken.querySelectorAll('path'));
    const sun = broken.querySelector('circle');
    const imageSun = svgOf(Icons.IconImage20).querySelector('circle');

    if (frame === null || sun === null || imageSun === null) {
      throw new Error('Missing broken image parts');
    }

    const [, top, , height] = boxOf(frame);
    const sunX = Number(required(sun, 'cx'));
    const sunY = Number(required(sun, 'cy'));
    const sunRadius = Number(required(sun, 'r'));

    expect(broken.children).toHaveLength(3);
    expect(boxOf(frame)).toEqual(boxOf(imageFrame()));
    expect(paths).toHaveLength(1);

    const [crack, ...extra] = subpathsOf(paths[0]);

    expect(extra).toHaveLength(0);
    expect(crack[0][1]).toBe(top);
    expect(crack[crack.length - 1][1]).toBe(top + height);
    // A zigzag: it always goes down, and turns the other way at every corner.
    const steps = crack.slice(1).map(([x, y], index) => [x - crack[index][0], y - crack[index][1]]);

    expect(steps.length).toBeGreaterThanOrEqual(3);
    steps.forEach(([, dy]) => expect(dy).toBeGreaterThan(0));
    steps.slice(1).forEach(([dx], index) => expect(Math.sign(dx)).toBe(-Math.sign(steps[index][0])));

    expect(sunRadius).toBe(Number(required(imageSun, 'r')));
    expect(sun.getAttribute('fill')).toBe(imageSun.getAttribute('fill'));
    steps.forEach(([dx, dy], index) => {
      const [startX, startY] = crack[index];
      const projection = Math.max(0, Math.min(1, ((sunX - startX) * dx + (sunY - startY) * dy) / (dx * dx + dy * dy)));
      const distance = Math.hypot(sunX - startX - projection * dx, sunY - startY - projection * dy);

      expect(distance - sunRadius - 1.25 / 2).toBeGreaterThanOrEqual(CLEAR);
    });
  });

  it('separates one left-aligned caption from a shorter image panel with one hill and no sun', () => {
    const svg = svgOf(Icons.IconCaption20);
    const frame = svg.querySelector('rect');
    const paths = Array.from(svg.querySelectorAll('path'));
    const imageRidge = svgOf(Icons.IconImage20).querySelector('path');

    expect(paths).toHaveLength(2);
    expect(svg.querySelector('circle')).toBeNull();

    if (frame === null || imageRidge === null) {
      throw new Error('Missing caption image');
    }

    const ridges = subpathsOf(paths[0]);
    const [[captionStart, captionEnd], ...extra] = subpathsOf(paths[1]);
    const [frameX, frameTop, frameWidth, frameHeight, frameRadius] = boxOf(frame);
    const [, , , imageHeight] = boxOf(imageFrame());
    const [imageHill] = subpathsOf(imageRidge);

    expect(extra).toHaveLength(0);
    expect(captionStart[0]).toBe(frameX);
    expect(captionStart[1]).toBe(captionEnd[1]);
    expect(captionStart[1] - (frameTop + frameHeight) - 1.25).toBeGreaterThanOrEqual(1.5);
    expect(captionEnd[0] - captionStart[0]).toBeLessThan(frameWidth);
    // A shorter IconImage20: same frame width and radius, same 45-degree hill from the same edge.
    expect([frameX, frameWidth, frameRadius]).toEqual([0, 2, 4].map((index) => boxOf(imageFrame())[index]));
    expect(frameHeight).toBeLessThan(imageHeight);
    expect(ridges).toHaveLength(1);
    expect(ridges[0]).toHaveLength(3);
    [ridges[0], imageHill].forEach((ridge) => {
      ridge.slice(1).forEach(([x, y], index) => {
        expect(Math.abs(x - ridge[index][0])).toBeCloseTo(Math.abs(y - ridge[index][1]), 5);
      });
    });
    expect(ridges[0][0][0]).toBe(imageHill[0][0]);
    // The hill ends on the panel's bottom edge and its peak stays clear of the top.
    expect(ridges[0][2][1]).toBe(frameTop + frameHeight);
    expect(ridges[0][1][1] - frameTop - 1.25).toBeGreaterThanOrEqual(CLEAR);
  });

  it('draws download as the Keyline arrow over a rounded tray, with clear bottom spacing', () => {
    const path = svgOf(Icons.IconDownload20).querySelector('path');

    if (path === null) {
      throw new Error('Missing download path');
    }

    const d = required(path, 'd');
    const [shaft, head, tray] = subpathsOf(path);
    const [, tip] = shaft;

    // src/tools/file/ui.ts splits this one path at the tray's move command.
    expect(d.split('M3.5 13')).toHaveLength(2);
    expect(tray[0]).toEqual([3.5, 13]);
    // Keyline arrowhead: 3.5 arms meeting at the shaft's end.
    expect(head).toEqual([[tip[0] - 3.5, tip[1] - 3.5], tip, [tip[0] + 3.5, tip[1] - 3.5]]);

    const trayBottomY = Math.max(...tray.map(([, y]) => y));

    expect(trayBottomY - tip[1] - Number(required(path, 'stroke-width'))).toBeGreaterThanOrEqual(2.5);
  });

  it('shares the page frame and fold between the generic file and document glyphs', () => {
    const pages = [Icons.IconFile20, Icons.IconFileDoc20].map((icon) =>
      Array.from(svgOf(icon).querySelectorAll('path'), (path) => required(path, 'd')));

    expect(pages[1].slice(0, 2)).toEqual(pages[0].slice(0, 2));

    const frame = svgOf(Icons.IconFile20).querySelector('path');

    if (frame === null) {
      throw new Error('Missing page frame');
    }

    const corners = segmentsOf(required(frame, 'd')).filter(({ cmd }) => cmd === 'A');

    expect(corners).toHaveLength(3);
    expect(corners.map(({ arc }) => [arc?.rx, arc?.ry])).toEqual([[2, 2], [2, 2], [2, 2]]);
  });

  const fileFrameOf = (icon: string): string[] =>
    Array.from(svgOf(icon).querySelectorAll('path'), (path) => required(path, 'd')).slice(0, 2);
  const filePaths = (): string[] => Array.from(svgOf(Icons.IconFile20).querySelectorAll('path'), (path) => required(path, 'd'));

  it('slides keeps the folded file frame and a family-cornered inset mark', () => {
    const svg = svgOf(Icons.IconFileSlides20);
    const rectangles = Array.from(svg.querySelectorAll('rect'));

    expect(fileFrameOf(Icons.IconFileSlides20)).toEqual(filePaths());
    expect(rectangles).toHaveLength(1);
    expect(rectangles[0].getAttribute('rx')).toBe('1');
  });

  it('sheet keeps the folded file frame and rules its lower part into two cells, like the 16', () => {
    const svg = svgOf(Icons.IconFileSheet20);
    const paths = Array.from(svg.querySelectorAll('path'));
    const [row, column] = subpathsOf(paths[2]);

    expect(fileFrameOf(Icons.IconFileSheet20)).toEqual(filePaths());
    expect(paths).toHaveLength(3);
    expect(svg.querySelectorAll('rect')).toHaveLength(0);
    // The row runs edge to edge across the page, below the middle.
    expect(row).toEqual([[4.5, row[0][1]], [15.5, row[0][1]]]);
    expect(row[0][1]).toBeGreaterThan(10);
    // The column drops from the row to the page's bottom edge, a third of the way in.
    expect(column).toEqual([[column[0][0], row[0][1]], [column[0][0], 17]]);
    expect(Math.abs(column[0][0] - (4.5 + 11 / 3))).toBeLessThanOrEqual(0.25);
  });

  it('archive keeps the folded file frame and one centred zipper tick, like the 16', () => {
    const svg = svgOf(Icons.IconFileArchive20);
    const paths = Array.from(svg.querySelectorAll('path'));
    const [tick] = subpathsOf(paths[2]);
    const stroke = Number(required(paths[2], 'stroke-width'));

    expect(fileFrameOf(Icons.IconFileArchive20)).toEqual(filePaths());
    expect(paths).toHaveLength(3);
    expect(svg.querySelectorAll('rect')).toHaveLength(0);
    expect(tick).toHaveLength(2);
    tick.forEach(([x]) => expect(x).toBe(10));
    // The tick stays a clear unit below the fold and above the bottom edge.
    expect(Math.min(tick[0][1], tick[1][1]) - stroke - 7.5).toBeGreaterThanOrEqual(1);
    expect(17 - stroke - Math.max(tick[0][1], tick[1][1])).toBeGreaterThanOrEqual(1);
  });

  it('theater retains its wide screen with the image frame corners', () => {
    const screen = svgOf(Icons.IconPlayerTheater20).querySelector('rect');

    expect(screen?.getAttribute('rx')).toBe(imageFrame().getAttribute('rx'));
  });

  it('keeps speaker outlines identical between audible and muted states', () => {
    const speakers = [Icons.IconPlayerVolume20, Icons.IconPlayerVolumeMute20].map((icon) =>
      svgOf(icon).querySelector('path'));

    expect(speakers[0]?.getAttribute('d')).toBe(speakers[1]?.getAttribute('d'));
    speakers.forEach((speaker) => {
      expect(speaker?.getAttribute('fill')).not.toBe('currentColor');
      expect(speaker?.getAttribute('stroke')).toBe('currentColor');
      expect(speaker?.getAttribute('stroke-width')).toBe('1.25');
    });
  });

  describe('player settings gear', () => {
    // Distance from the middle to a tooth's outer corners and to the corners between teeth.
    const TIP = 6.5;
    const ROOT = 4.75;
    const gear = (): { rim: Element; hub: Element } => {
      const svg = svgOf(Icons.IconPlayerSettings20);
      const [rim] = Array.from(svg.querySelectorAll('path'));
      const [hub] = Array.from(svg.querySelectorAll('circle'));

      return { rim, hub };
    };
    /** Where each straight or curved stroke of the rim ends, as distance and angle from the middle. */
    const corners = (): { radius: number; angle: number }[] =>
      segmentsOf(required(gear().rim, 'd'))
        // Z only closes the outline back to the first corner.
        .filter(({ cmd }) => cmd !== 'Z')
        .map(({ points }) => {
          const [x, y] = points[points.length - 1];

          return { radius: Math.hypot(x - 10, y - 10), angle: (Math.atan2(y - 10, x - 10) * 180 / Math.PI + 450) % 360 };
        });

    it('is one rim and one hub, nothing else', () => {
      const svg = svgOf(Icons.IconPlayerSettings20);

      expect(svg.querySelectorAll('path')).toHaveLength(1);
      expect(svg.querySelectorAll('circle')).toHaveLength(1);
      expect(svg.children).toHaveLength(2);
    });

    it('has six teeth: twelve corners on the tip circle and twelve on the root circle', () => {
      const tips = corners().filter(({ radius }) => Math.abs(radius - TIP) < 0.02);
      const roots = corners().filter(({ radius }) => Math.abs(radius - ROOT) < 0.02);

      expect(tips).toHaveLength(12);
      expect(roots).toHaveLength(12);
      expect(corners()).toHaveLength(24);
    });

    it('spaces the teeth evenly, a sixth of a turn apart, with one pointing straight up', () => {
      const tips = corners().filter(({ radius }) => Math.abs(radius - TIP) < 0.02).map(({ angle }) => angle).sort((a, b) => a - b);
      // Each tooth is 22 degrees wide at the tip, as in the 16: its two corners sit 11 either side of its middle.
      const middles = [0, 60, 120, 180, 240, 300];
      const expected = middles.flatMap((middle) => [(middle + 349) % 360, (middle + 11) % 360]).sort((a, b) => a - b);

      expect(tips).toHaveLength(expected.length);
      tips.forEach((angle, index) => {
        expect(Math.abs(angle - expected[index])).toBeLessThan(0.5);
      });
    });

    it('makes each tooth wider at the root than at the tip', () => {
      const widths = (radius: number): number[] => {
        const angles = corners().filter((corner) => Math.abs(corner.radius - radius) < 0.02).map(({ angle }) => angle);

        // The pair around 0 degrees wraps, so measure the pair around 60.
        return angles.filter((angle) => angle > 30 && angle < 90).sort((a, b) => a - b);
      };
      const [tipStart, tipEnd] = widths(TIP);
      const [rootStart, rootEnd] = widths(ROOT);

      expect(tipEnd - tipStart).toBeCloseTo(22, 0);
      expect(rootEnd - rootStart).toBeCloseTo(38, 0);
    });

    it('stays inside the 3 to 17 content box', () => {
      expect(corners()).toHaveLength(24);
      corners().forEach(({ radius }) => expect(radius).toBeLessThanOrEqual(7.01));
    });

    it('centres the hub and leaves a full stroke of clear space between it and the rim', () => {
      const { hub } = gear();
      const radius = Number(required(hub, 'r'));

      expect([required(hub, 'cx'), required(hub, 'cy')]).toEqual(['10', '10']);
      expect(radius).toBe(2);
      // Root circle and hub each lose half a stroke to their own line.
      expect(ROOT - radius - 1.25).toBeGreaterThanOrEqual(1.25);
    });
  });
});
