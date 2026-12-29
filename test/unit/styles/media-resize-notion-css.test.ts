import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const read = (file: string): postcss.Root => postcss.parse(readFileSync(resolve(__dirname, '../../..', file), 'utf8'));

const normalize = (selector: string): string => selector.replace(/\s+/g, ' ').trim();

/** The last rule that lists `selector`, and its value for `prop`. */
const valueOf = (root: postcss.Root, selector: string, prop: string): string | undefined => {
  let value: string | undefined;

  root.walkRules((rule) => {
    if (postcss.list.comma(rule.selector).map(normalize).includes(selector)) {
      rule.walkDecls(prop, (d) => {
        value = d.value;
      });
    }
  });

  return value;
};

const embed = read('src/styles/embed.css');
const video = read('src/styles/video.css');
const cue = read('src/styles/resize-cue.css');

describe('media resize, as Notion', () => {
  it('gives the video side strip the shared 15px width, as Notion', () => {
    expect(valueOf(cue, ':is([data-blok-tool="image"], [data-blok-tool="video"], [data-blok-tool="embed"]) [data-role="resize-handle"]', 'width')).toBe('15px');
    expect(valueOf(video, '[data-blok-tool="video"] .blok-video-inner [data-role="resize-handle"]', 'width')).toBeUndefined();
  });

  it('hides the embed and video handles during a side drag', () => {
    expect(valueOf(embed, '[data-blok-tool="embed"] [data-role="embed-figure"][data-resize-fade] [data-role="resize-handle"]', 'opacity')).toBe('0');
    expect(valueOf(video, '[data-blok-tool="video"] .blok-video-inner[data-resize-fade] [data-role="resize-handle"]', 'opacity')).toBe('0');
  });

  it('lets the pointer through the faded embed handles, as Notion', () => {
    expect(valueOf(embed, '[data-blok-tool="embed"] [data-role="embed-figure"][data-resize-fade] [data-role="resize-handle"]', 'pointer-events')).toBe('none');
  });

  // Notion reads the text cursor beside a side-dragged embed or video. The resizer marks the holder itself:
  // a :has() whose subject is every holder restyles them all on each block insert.
  it('reads the text cursor beside a side-dragged embed or video, keyed on the holder\'s own mark', () => {
    expect(valueOf(cue, '[data-blok-element][data-blok-side-resizing]', 'cursor')).toBe('text');
    expect(readFileSync(resolve(__dirname, '../../../src/styles/embed.css'), 'utf8')).not.toContain('[data-blok-element]:has(');
    expect(readFileSync(resolve(__dirname, '../../../src/styles/video.css'), 'utf8')).not.toContain('[data-blok-element]:has(');
  });


  it('hides the embed toolbar while the frame is resized', () => {
    expect(valueOf(embed, '[data-blok-tool="embed"] [data-role="embed-figure"][data-resizing] .blok-embed-toolbar', 'opacity')).toBe('0');
  });

  // Notion's svg: a 16-unit path across the whole 20px corner, round ends, and a 1.5 rim over the fill.
  it('draws the embed corner as Notion\'s path: a fill a step darker than the pill under a half-clear rim', () => {
    const corner = '[data-blok-tool="embed"] [data-role="resize-handle"][data-edge="corner"]';
    const fill = valueOf(cue, `${corner}::before`, 'mask') ?? '';
    const rim = valueOf(cue, `${corner}::after`, 'mask') ?? '';

    expect(valueOf(cue, `${corner}::before`, 'background')).toBe('hsl(from var(--blok-embed-block-resizer-inner-bg) h s l / calc(alpha + 0.05))');
    expect(valueOf(cue, `${corner}::after`, 'background')).toBe('color-mix(in srgb, var(--blok-icon-on-accent) 50%, transparent)');
    expect(fill).toContain("viewBox='0 0 16 16'");
    expect(fill).toContain("d='M14 0C12.8955 0 12 .8954 12 2V12H2");
    expect(rim).toContain("stroke-width='1.5'");
    expect(valueOf(cue, `${corner}::before`, 'clip-path')).toBeUndefined();
  });
});

describe('column gutter line, as Notion', () => {
  const columns = read('src/styles/columns.css');

  it('runs the full column list, through its 12px padding', () => {
    expect(valueOf(columns, '[data-blok-column-resizer]::before', 'inset-block')).toBe('calc(-1 * var(--blok-gap-columns-padding))');
  });

  it('goes away when Escape cancels the resize, though the pointer is still over the gutter', () => {
    expect(valueOf(columns, '[data-blok-column-resizer][data-resize-cancelled]::before', 'opacity')).toBe('0');
  });
});

describe('a dragged page row, as Notion', () => {
  const main = read('src/styles/main.css');

  // Notion's row dragged by itself measures 232: its hover fill pressed (alpha x2). Dragged by the ⋮⋮ it is plain.
  it('keeps its pressed fill while it is carried by itself', () => {
    expect(valueOf(main, '[data-blok-element][data-blok-drag-source="surface"] > [data-blok-element-content] > [data-blok-tool="page"] a[data-blok-page-state]', 'background-color'))
      .toBe('hsl(from var(--blok-fill-row-hover-overlay) h s l / calc(alpha * 2))');
  });
});
