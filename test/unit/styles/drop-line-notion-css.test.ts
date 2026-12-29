import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

/*
 * Notion's block drop paint, measured live (dnd-lab blocks-core / blocks-containers):
 * - the line runs from the block's left edge to its right edge, no overhang;
 * - it sits fully outside the edge (a bottom line below it, a top line above it);
 * - line, onto fill and parent halo fade in over 200ms;
 * - the parent halo sits 2px inside the container, not past it;
 * - a side bar is the block's height.
 */

const read = (file: string): postcss.Root => postcss.parse(readFileSync(resolve(__dirname, '../../..', file), 'utf8'));

const main = read('src/styles/main.css');
const colors = read('src/styles/colors.css');
const image = read('src/styles/image.css');

const normalize = (selector: string): string => selector.replace(/\s+/g, ' ').trim();

const rulesWith = (root: postcss.Root, selector: string): postcss.Rule[] => {
  const found: postcss.Rule[] = [];

  root.walkRules((rule) => {
    if (rule.parent?.type === 'atrule') {
      return;
    }
    if (postcss.list.comma(rule.selector).map(normalize).includes(selector)) {
      found.push(rule);
    }
  });

  return found;
};

const declOf = (root: postcss.Root, selector: string, prop: string): string | undefined => {
  let value: string | undefined;

  for (const rule of rulesWith(root, selector)) {
    rule.walkDecls(prop, (d) => {
      value = d.important ? `${d.value} !important` : d.value;
    });
  }

  return value;
};

const token = (name: string): string | undefined => {
  let value: string | undefined;

  colors.walkDecls(name, (d) => {
    value ??= d.value;
  });

  return value;
};

describe('block drop line follows Notion', () => {
  it('spans the block box: the content box plus 6px each side (USER 2026-12-15)', () => {
    expect(token('--blok-dnd-drop-indicator-overhang')).toBe('6px');
  });

  // --drop-line-shift moves a line from the holder's edge to the block box's (list rows overlap their holders).
  it('a bottom line hangs fully below the block edge', () => {
    expect(declOf(main, '[data-drop-indicator="bottom"]::before', 'transform')).toBe('translateY(calc(100% + var(--drop-line-shift, 0px)))');
  });

  it('a top line sits fully above the block edge', () => {
    expect(declOf(main, '[data-drop-indicator="top"]::before', 'transform')).toBe('translateY(calc(-100% + var(--drop-line-shift, 0px)))');
  });

  it('the fade-out keyframes the drag-end copy uses exist', () => {
    const frames: string[] = [];

    main.walkAtRules('keyframes', (rule) => {
      frames.push(rule.params);
    });
    expect(frames).toContain('blok-drop-fade-out');
  });

  it('line, fill and bar fade in over 200ms ease', () => {
    expect(declOf(main, '[data-drop-indicator]::before', 'animation')).toBe('blok-drop-fade-in 200ms ease');
  });

  it('the parent halo sits 2px inside the container block box and fades over 200ms', () => {
    expect(token('--blok-dnd-drop-parent-bleed')).toBe('4px');
    expect(declOf(main, '[data-blok-drop-parent]::after', 'animation')).toBe('blok-drop-parent-in 200ms ease');
    expect(declOf(main, '[data-blok-drop-parent="leaving"]::after', 'animation')).toBe('blok-drop-parent-out 200ms ease');
  });

  it('a side bar is placed by its offsets, not a transform, so its box reads where it paints', () => {
    // Centre 12px out of the content edge: the bar's near edge is the offset minus half its width.
    expect(declOf(main, '[data-drop-indicator="left"]::before', 'transform')).toBeUndefined();
    expect(declOf(main, '[data-drop-indicator="right"]::before', 'transform')).toBeUndefined();
    expect(declOf(main, '[data-drop-indicator="left"]::before', 'left')).toBe(
      'calc(var(--drop-indicator-side-left, 0px) - var(--blok-dnd-drop-indicator-side-offset) - var(--blok-dnd-drop-indicator-thickness-vertical) / 2)'
    );
    expect(declOf(main, '[data-drop-indicator="right"]::before', 'right')).toBe(
      'calc(var(--drop-indicator-side-right, 0px) - var(--blok-dnd-drop-indicator-side-offset) - var(--blok-dnd-drop-indicator-thickness-vertical) / 2)'
    );
  });

  it('the parent halo has the selection plate\'s box: Notion draws both 2px inside the block box', () => {
    // --drop-parent-top/-bottom: a nested toggle's own box, where its plate takes no inset.
    expect(declOf(main, '[data-blok-drop-parent]::after', 'top')).toBe('var(--drop-parent-top, calc(var(--_blok-plate-top) + var(--_blok-plate-pull-top)))');
    expect(declOf(main, '[data-blok-drop-parent]::after', 'bottom')).toBe(
      'var(--drop-parent-bottom, calc(var(--_blok-plate-bottom) + max(0px, var(--_blok-plate-pull-bottom) - var(--_blok-plate-nest)) + var(--_blok-plate-seam) * min(0px, var(--_blok-plate-pull-bottom) - var(--_blok-plate-nest)) - var(--drop-parent-extend, 0px)))'
    );
    expect(declOf(main, '[data-blok-drop-parent]::after', '--_blok-plate-pull-top')).toBe('inherit');
  });

  it('a drop into a block fills its block box: the plate without its inset', () => {
    expect(declOf(main, '[data-drop-indicator="into"]::before', 'top')).toBe('var(--_blok-plate-pull-top)');
    expect(declOf(main, '[data-drop-indicator="into"]::before', 'bottom')).toBe('max(0px, var(--_blok-plate-pull-bottom) - var(--_blok-plate-nest))');
    expect(declOf(main, '[data-drop-indicator="into"]::before', '--_blok-plate-pull-bottom')).toBe('inherit');
  });

  it('a side bar spans the block box: the holder without what a list sibling overlaps', () => {
    expect(declOf(main, '[data-drop-indicator="left"]::before', 'top')).toBe('var(--drop-indicator-side-top, var(--_blok-plate-pull-top))');
    expect(declOf(main, '[data-drop-indicator="left"]::before', 'bottom')).toBe('var(--drop-indicator-side-bottom, max(0px, var(--_blok-plate-pull-bottom) - var(--_blok-plate-nest)))');
    expect(declOf(main, '[data-drop-indicator="left"]::before', '--_blok-plate-pull-bottom')).toBe('inherit');
  });

  it('a side bar beside the last row of a toggle ends on that row', () => {
    const bar = '[data-blok-plate-bottom="row"][data-drop-indicator="right"]::before';

    expect(declOf(main, bar, '--_blok-plate-bottom')).toBe('inherit');
    expect(declOf(main, bar, 'bottom')).toBe('var(--drop-indicator-side-bottom, var(--_blok-plate-bottom))');
  });

  it('shallower depths show blue hint lines, not a grey lead-in', () => {
    expect(declOf(main, '[data-drop-indicator-lead]::after', 'background')).toBe('var(--drop-hint-layers, none)');
    expect(declOf(main, '[data-drop-indicator-lead]::after', 'left')).toBe('calc(-1 * var(--drop-hint-reach, 0px))');
    expect(declOf(main, '[data-drop-indicator-lead]::after', 'right')).toBe('calc(-1 * var(--drop-hint-end-reach, 0px))');
    expect(declOf(main, '[data-drop-indicator-lead][data-drop-indicator="bottom"]::after', 'transform')).toBe('translateY(calc(100% + var(--drop-line-shift, 0px)))');
    // Its top is the line's top: the box is --drop-hint-tail taller, the root line under the nested ones.
    expect(declOf(main, '[data-drop-indicator-lead][data-drop-indicator="top"]::after', 'transform')).toBe('translateY(calc(-1 * var(--blok-dnd-drop-indicator-thickness) + var(--drop-line-shift, 0px)))');
    expect(declOf(main, '[data-drop-indicator-lead]::after', 'height')).toBe('calc(var(--blok-dnd-drop-indicator-thickness) + var(--drop-hint-tail, 0px))');
  });

  // Notion: a file over a filled picture, a 0.14 plate exactly over it, no line.
  // Flush on the frame, so it takes the frame's corner (ui-look.md corner rules).
  it('a file that replaces a picture plates the picture itself, with its corner', () => {
    const sel = '[data-blok-plate-hug][data-blok-drop-plate]::before';

    expect(declOf(main, sel, 'background-color')).toBe('var(--blok-blue-fill-selection-overlay)');
    expect(declOf(main, sel, 'inset')).toBe('0');
    expect(declOf(main, sel, 'border-radius')).toBe('var(--blok-radius-frame)');
    expect(declOf(main, sel, 'pointer-events')).toBe('none');
  });

  it('the replace plate is square on a square picture', () => {
    expect(declOf(image, '[data-blok-tool="image"][data-rounded="off"]', '--blok-radius-frame')).toBe('0');
    expect(declOf(image, '[data-blok-tool="image"] .blok-image-inner[data-full-width][data-blok-drop-plate]::before', 'border-radius')).toBe('0');
  });

  it('the cursor reads grabbing everywhere in the editor while a block is dragged', () => {
    expect(declOf(main, '[data-blok-interface][data-blok-dragging="true"]', 'cursor')).toBe('grabbing !important');
    expect(declOf(main, '[data-blok-drag-cursor]', 'cursor')).toBe('grabbing !important');
    expect(declOf(main, '[data-blok-drag-cursor] *', 'cursor')).toBe('grabbing !important');
  });

  // Moving a selected block makes the browser recheck whatever this rule names in every later block.
  it('joined corners of selected cell lines name the selected content only', () => {
    const joined: string[] = [];

    read('src/styles/tables.css').walkRules((rule) => {
      joined.push(...rule.selectors.filter((selector) => selector.includes('+ [data-blok-selected="true"]')));
    });
    expect(joined).toHaveLength(2);
    joined.forEach((selector) => expect(selector.endsWith('> [data-blok-plate="in"]')).toBe(true));
  });

  it('no drag rule covers every element of the editor: that restyles the whole document', () => {
    const everything: string[] = [];

    main.walkRules((rule) => {
      everything.push(...rule.selectors.filter((selector) => selector.includes('[data-blok-dragging="true"]') && selector.includes('*')));
    });
    expect(everything).toEqual([]);
    expect(declOf(main, '[data-blok-interface][data-blok-dragging="true"] [data-blok-element]:not([data-blok-drag-cursor])', 'cursor')).toBe('auto');
  });
});
