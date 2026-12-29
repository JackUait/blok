/**
 * The list view matches the measured Notion values (research/07 "List").
 * jsdom has no CSS, so these read the authored source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveColor, resolveThemed } from './helpers/notion-color';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const database = read('database.css');

/** Every declaration block whose selector list contains `selector`, joined. */
const ruleBody = (css: string, selector: string): string =>
  [ ...css.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

// notion-motion.md Round 41 Part B List: in a page-wide editor Notion's "+ New page" row is 692 wide, the text column.
/** The opaque swatch fill each colour takes on a row or cell. */
const fillOf = (color: string): string => {
  if (color === 'default') return 'var(--blok-fill-page-overlay)';

  return color === 'gray' ? 'var(--blok-fill-strong)' : `var(--blok-${color}-fill-soft)`;
};

describe('list row cursor (r19 db-list-row-reorder)', () => {
  // Notion's title area reads `default`; the rest of the row reads `pointer`.
  it('shows the default cursor over the title area', () => {
    expect(ruleBody(database, '[data-blok-database-list-row-main]')).toContain('cursor: default');
    expect(ruleBody(database, '[data-blok-database-list-row]')).toContain('cursor: pointer');
  });
});

describe('list row buttons in a lasso (r19 db-list-box-select-gesture)', () => {
  it.each(['lassoing', 'resting'])('hides + ⋮⋮ and the pencil of the hovered row while the list is %s', (state) => {
    const row = `[data-blok-database-list][data-${state}] [data-blok-database-list-row]:hover`;

    expect(ruleBody(database, `${row} > [data-blok-database-list-row-gutter]`)).toContain('opacity: 0');
    expect(ruleBody(database, `${row} [data-blok-database-list-row-edit]`)).toContain('display: none');
  });
});

describe('list lasso cursor (r14 db-list-box-select-gesture)', () => {
  it('shows the default cursor over rows while a lasso runs', () => {
    expect(ruleBody(database, '[data-blok-database-list][data-lassoing] [data-blok-database-list-row]')).toContain('cursor: default');
  });
});

describe('list width (notion-spec-2 §21.8, side-by-side-3 #1, Round 41)', () => {
  it('starts rows at the text column and ends them with the view toolbar at the column\'s end', () => {
    const body = ruleBody(database, '[data-blok-database-list]');
    const lead = 'calc(max(0px, calc((100% - var(--blok-content-max-width, var(--max-width-content))) * var(--_blok-database-lead, 0.5))) + var(--blok-frame-inset))';
  const trail = 'calc(max(0px, calc((100% - var(--blok-content-max-width, var(--max-width-content))) * var(--_blok-database-trail, 0.5))) + var(--blok-frame-inset) + var(--_blok-database-end, var(--blok-space-1)))';

    expect(body).toContain(`padding-inline-start: ${lead}`);
    expect(body).toContain(`padding-inline-end: ${trail}`);
    expect(body).not.toMatch(/padding-(left|right)/);
  });

  // Notion's inline list rows end under New's right edge: 692 wide at 383..1075 (r8-audit-db db-list-row-reorder).
  it('ends an inline database\'s rows 8px further in, under New', () => {
    const trail = 'calc(max(0px, calc((100% - var(--blok-content-max-width, var(--max-width-content))) * var(--_blok-database-trail, 0.5))) + var(--blok-frame-inset) + var(--_blok-database-end, var(--blok-space-1)) + var(--blok-space-2))';

    expect(ruleBody(database, '[data-blok-database-wrapper]:not([data-blok-database-page]) [data-blok-database-list]'))
      .toContain(`padding-inline-end: ${trail}`);
  });
});

describe('list rows (research/07)', () => {
  it('draws each row 30px tall with a 1px margin (space-0-25), so rows sit on a 32px pitch with no divider', () => {
    const body = ruleBody(database, '[data-blok-database-list-row]');

    expect(body).toContain('height: 30px');
    expect(body).toContain('margin: var(--blok-space-0-25) 0');
    expect(body).toContain('padding-inline-start: var(--blok-space-1)');
    expect(body).not.toContain('border-bottom');
    expect(ruleBody(database, '[data-blok-database-list-row]:not(:last-child)')).toBe('');
  });

  it('sets the title 14px/21px at weight 500 in ink', () => {
    const body = ruleBody(database, '[data-blok-database-list-row-title]');

    expect(body).toContain('font-size: 14px');
    expect(body).toContain('line-height: 21px');
    expect(body).toContain('font-weight: 500');
    expect(body).toContain('color: var(--blok-text)');
  });

  it('gives each property a 30px slot padded 0 8px, with no fill of its own', () => {
    const body = ruleBody(database, '[data-blok-database-list-row-property]');

    expect(body).toContain('height: 30px');
    expect(body).toContain('padding: 0 var(--blok-space-2)');
    expect(body).not.toContain('background');
  });

  it('shrinks option pills in a list row to 18px, 0 8px, 13px/18px', () => {
    const body = ruleBody(database, '[data-blok-database-list-row-property] [data-blok-database-option-pill]');

    expect(body).toContain('height: 18px');
    expect(body).toContain('padding: 0 var(--blok-space-2)');
    expect(body).toContain('font-size: 13px');
    expect(body).toContain('line-height: 18px');
  });

  // findings-listgallery L17: a status pill takes the list size too, padded 0 11px 0 9px.
  it('draws a status pill in a list row 18px tall, 13px/18px, padded 0 11px 0 9px', () => {
    const body = ruleBody(database, '[data-blok-database-list-row-property] [data-blok-database-option-pill][data-status-group]');

    expect(body).toContain('padding-inline: var(--blok-space-2-25) var(--blok-space-2-75)');
    expect(ruleBody(database, '[data-blok-database-list-row-property] [data-blok-database-option-pill]:not([data-status-group])')).toBe('');
  });

  it('rings a focused row or property only after keyboard use', () => {
    expect(ruleBody(database, ':where(:root:not([data-blok-modality="pointer"])) :where([data-blok-focus-mark]):focus-visible:not(:not([data-blok-database-list-row]))'))
      .toContain('var(--blok-blue-line-focus)');
    expect(ruleBody(database, ':where(:root:not([data-blok-modality="pointer"])) :where([data-blok-focus-mark]):focus-visible:not(:not([data-blok-database-list-row-property][data-editable]))'))
      .toContain('var(--blok-blue-line-focus)');
    expect(ruleBody(database, '[data-blok-database-list-row]:focus')).toBe('');
  });

  // notion-motion.md Round 96 §1 #4: the ring comes with the row's hover fill (0.06 light, 0.055 dark).
  it('fills a keyboard-focused row with its hover fill', () => {
    const row = ruleBody(database, ':where(:root:not([data-blok-modality="pointer"])) :where([data-blok-focus-mark]):focus-visible:not(:not([data-blok-database-list-row]))');

    expect(row).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });

  it('rings a row with the shared focus ring blue', () => {
    const row = ruleBody(database, ':where(:root:not([data-blok-modality="pointer"])) :where([data-blok-focus-mark]):focus-visible:not(:not([data-blok-database-list-row]))');

    expect(row).toContain('0 0 0 4px var(--blok-blue-line-focus');
    expect(resolveThemed(Array<string>(3).fill('var(--blok-blue-line-focus)'))).toEqual(['rgb(35, 131, 226)', 'rgb(76, 159, 255)', 'rgb(76, 159, 255)']);
  });

  // notion-motion.md Round 95 §1 #8: the row's ring sits outside it: a 2px gap, a 2px blue line, then a faint 2px halo.
  it('rings a keyboard-focused row outside its edge, as Notion does', () => {
    const row = ruleBody(database, ':where(:root:not([data-blok-modality="pointer"])) :where([data-blok-focus-mark]):focus-visible:not(:not([data-blok-database-list-row]))');
    expect(row).toContain('box-shadow: 0 0 0 2px var(--blok-fill-page), 0 0 0 4px var(--blok-blue-line-focus), 0 0 0 6px var(--blok-fill-page)');
    expect(ruleBody(database, ':where(:root:not([data-blok-modality="pointer"])) :where([data-blok-focus-mark]):focus-visible:not(:not([data-blok-database-list-row-property][data-editable]))'))
      .toContain('inset 0 0 0 2px var(--blok-blue-line-focus)');
  });

  // findings-listgallery L19: only the row fills on hover; a property has no fill of its own.
  it('gives a hovered property no fill of its own', () => {
    expect(ruleBody(database, '[data-blok-database-list-row-property][data-editable]:hover')).toBe('');
  });
});

describe('list row widths (findings-listgallery L01)', () => {
  // The title box holds the title and the Edit pencil right after its text (L04).
  // listview.png: a long title gives way to the properties and stops at about 117px ("Beta is a very l…").
  // A zero basis means the title box only takes what the properties leave, never under 120px.
  it('keeps the title box at least 120px wide and gives the properties first claim on the row; the title hugs its text', () => {
    const box = ruleBody(database, '[data-blok-database-list-row-main]');

    expect(box).toContain('flex: 1 1 0');
    expect(box).toContain('min-width: 120px');
    expect(ruleBody(database, '[data-blok-database-list-row-title]')).toContain('flex: 0 1 auto');
    expect(ruleBody(database, '[data-blok-database-list-row-title]')).toContain('min-width: 0');
  });

  it('lets the properties shrink and clip inside the row', () => {
    const body = ruleBody(database, '[data-blok-database-list-row-properties]');

    expect(body).toContain('flex: 0 1 auto');
    expect(body).toContain('min-width: 0');
    expect(body).toContain('overflow: hidden');
    expect(body).not.toContain('flex-shrink: 0');
  });

  // notion-spec-2 §21.8 (list-row.png): values keep their size in one run, and the run is cut at the row's right edge.
  it('keeps each slot at its own size, clipped only by its cap, with Notion\'s caps per type', () => {
    const slot = ruleBody(database, '[data-blok-database-list-row-property]');

    expect(slot).toContain('flex: none');
    // notion-spec-2 §21.8: text-like values are 14/21 ink.
    expect(slot).toContain('line-height: 21px');
    expect(slot).not.toContain('flex: 0 1 auto');
    expect(slot).toContain('overflow: hidden');
    expect(ruleBody(database, '[data-blok-database-list-row-property] [data-blok-database-cell]')).toContain('flex-wrap: nowrap');
    expect(ruleBody(database, '[data-blok-database-list-row-property] [data-blok-database-cell] > *')).toContain('flex-shrink: 0');
    for (const type of ['multiSelect', 'select', 'files']) {
      expect(ruleBody(database, `[data-blok-database-list-row-property][data-type="${type}"]`)).toContain('max-width: max(200px, 14%)');
    }
    // notion-spec-2 §21.8: a person slot is capped at max(350px, 4%).
    for (const type of ['person', 'createdBy', 'lastEditedBy']) {
      expect(ruleBody(database, `[data-blok-database-list-row-property][data-type="${type}"]`)).toContain('max-width: max(350px, 4%)');
    }
    for (const type of ['date', 'number']) {
      expect(ruleBody(database, `[data-blok-database-list-row-property][data-type="${type}"]`)).toContain('max-width: max(150px, 14%)');
    }
  });
});

// notion-spec-2 §21.8: times are cut with an ellipsis. list-row.png row A: the time slot runs 756→906, 150 wide, "…" at 883–891.
describe('list row times', () => {
  it('caps a created or edited time at the date slot\'s 150px and ends it with an ellipsis', () => {
    for (const type of ['createdTime', 'lastEditedTime']) {
      expect(ruleBody(database, `[data-blok-database-list-row-property][data-type="${type}"]`)).toContain('max-width: max(150px, 14%)');

      const cell = ruleBody(database, `[data-blok-database-list-row-property][data-type="${type}"] > [data-blok-database-cell]`);

      expect(cell).toContain('display: block');
      expect(cell).toContain('min-width: 0');
      expect(cell).toContain('overflow: hidden');
      expect(cell).toContain('text-overflow: ellipsis');
    }
  });
});

// notion-spec-2 §21.8: a file chip's name in a list row is 13/20 and ends in an ellipsis.
describe('list row file chip', () => {
  it('draws the chip 20 tall with 13/20 text, cut with an ellipsis inside its slot', () => {
    const chip = ruleBody(database, '[data-blok-database-list-row-property] [data-blok-database-file-chip]');

    expect(chip).toContain('height: 20px');
    expect(chip).toContain('font-size: 13px');
    expect(chip).toContain('line-height: 20px');
    expect(chip).toContain('min-width: 0');

    const name = ruleBody(database, '[data-blok-database-list-row-property] [data-blok-database-file-chip] > [data-blok-database-cell-link]');

    expect(name).toContain('overflow: hidden');
    expect(name).toContain('text-overflow: ellipsis');
    expect(name).toContain('white-space: nowrap');
  });
});

// notion-spec-2 §21.8: a checkbox in a list row is a 14x14 box with no label.
describe('list row checkbox', () => {
  it('draws the box 14x14', () => {
    const body = ruleBody(database, '[data-blok-database-list-row-property] [data-blok-database-checkbox]');

    expect(body).toContain('width: 14px');
    expect(body).toContain('height: 14px');
  });
});

describe('list row hover chrome (findings-listgallery L03, L04)', () => {
  it('draws the gutter "+" 24px square beside the 18x24 ⋮⋮', () => {
    expect(ruleBody(database, '[data-blok-database-list-row-add]')).toContain('width: 24px');
    expect(ruleBody(database, '[data-blok-database-list-row-add]')).toContain('height: 24px');
  });

  // notion-motion.md Round 26 §4 (r26-list-off-hover.raw): "Edit" is 26x20, radius 6, a 16px pencilLine.
  // notion-motion.md Round 45 §1 List row hover: a 30x24 white frame with 2px padding holds the 26x20 button,
  // so the pencil sits at 621.9.
  it('shows the white 30x24 Edit frame, padded 2px around the pencil, only while the row is hovered', () => {
    const body = ruleBody(database, '[data-blok-database-list-row-edit]');

    expect(body).toContain('display: none');
    expect(body).toContain('width: 30px');
    expect(body).toContain('height: 24px');
    expect(body).toContain('padding: var(--blok-space-0-5)');
    expect(ruleBody(database, '[data-blok-database-list-row-edit] svg')).toContain('width: 16px');
    expect(body).toContain('border-radius: var(--blok-radius-control-sm)');
    expect(body).toContain('background: var(--blok-popover-fill)');
    expect(body).toContain('box-shadow: var(--blok-shadow-outline-md)');
    expect(ruleBody(database, '[data-blok-database-list-row]:hover [data-blok-database-list-row-edit]')).toContain('display: inline-flex');
  });

  // notion-motion.md Round 46 §C.3: on hover only the inner 26x20 fills, `background 0.1s ease-in-out`;
  // the 2px white frame stays white.
  it('fills only the inner 26x20 of the Edit frame on hover', () => {
    const inner = ruleBody(database, '[data-blok-database-list-row-edit]::before');

    expect(ruleBody(database, '[data-blok-database-list-row-edit]')).toContain('position: relative');
    expect(inner).toContain('inset: var(--blok-space-0-5)');
    // A 20px tall plate is a small control.
    expect(inner).toContain('border-radius: var(--blok-radius-control-sm)');
    expect(inner).toContain('transition: background-color 100ms ease-in-out');
    expect(ruleBody(database, '[data-blok-database-list-row-edit]:hover::before')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(ruleBody(database, '[data-blok-database-list-row-edit]:hover')).not.toContain('background');
  });

  // notion-live/listhover.png: "Alpha" ink ends at x 606 and the pencil box starts at 623.
  // Blok's title box ends ~1px past its ink, so 7px on top of the 8px gap lands the box 16px after the ink.
  it('sets the Edit pencil 16px after the title ink', () => {
    expect(ruleBody(database, '[data-blok-database-list-row-edit]')).toContain('margin-inline-start: var(--blok-space-1-75)');
  });

  // notion-motion.md Round 25 §6: with "Directly edit page name" on, the button is a 26x20 "Open in side peek", radius 4,
  // and the title takes a text cursor.
  it('makes the button a 26x20 Open in side peek, and the title a text field, when direct edit is on', () => {
    const body = ruleBody(database, '[data-blok-database-list][data-direct-edit] [data-blok-database-list-row-edit]');

    expect(body).toContain('width: 26px');
    expect(body).toContain('height: 20px');
    expect(body).toContain('padding: 0');
    expect(body).toContain('border-radius: var(--blok-radius-control-sm)');
    expect(ruleBody(database, '[data-blok-database-list][data-direct-edit] [data-blok-database-list-row-edit] svg')).toContain('height: 20px');
    expect(ruleBody(database, '[data-blok-database-list][data-direct-edit] [data-blok-database-list-row-title]')).toContain('cursor: text');
  });

  // notion-motion.md "View tabs, gallery, list": the gutter fades in over 200ms ease-out.
  it('fades the hovered row\'s gutter in over 200ms ease-out, and not under reduced motion', () => {
    expect(ruleBody(database, '[data-blok-database-list-row-gutter]')).toContain('transition: opacity 200ms ease-out');
    expect(ruleBody(database, '[data-blok-database-list-row-gutter]')).toContain('transition: none');
  });

  it('keeps no open or delete button styles for the list', () => {
    expect(database).not.toContain('[data-blok-database-list-row-open]');
    expect(database).not.toContain('[data-blok-database-list-row-properties] [data-blok-database-delete-row]');
  });
});

// notion-motion.md Round 26 §4 (r26-list-edit-ghost.raw, r26-list-ghost-text.raw): the "Add Date" ghost is a 30-tall slot,
// padding 0 8, no fill at rest or on hover, a 16.8 icon in rgb(142, 139, 134) and 14px text in the AA tertiary ink.
describe('list Add ghost', () => {
  const ghost = '[data-blok-database-list-row-ghost]';

  it('takes the property slot\'s box', () => {
    const body = ruleBody(database, '[data-blok-database-list-row-property]');
    const own = ruleBody(database, ghost);

    expect(body).toContain('height: 30px');
    expect(own).toContain('height: 30px');
    expect(own).toContain('padding: 0 var(--blok-space-2)');
    expect(own).toContain('border-radius: var(--blok-radius-control)');
    expect(own).toContain('color: var(--blok-text-faint)');
    expect(own).toContain('cursor: pointer');
    expect(own).not.toContain('background');
  });

  it('draws a 16px icon in the label icon ink', () => {
    const svg = ruleBody(database, `${ghost} svg`);

    expect(svg).toContain('width: 16px');
    expect(svg).toContain('height: 16px');
    expect(svg).toContain('color: var(--blok-icon-soft)');
  });
});

describe('list title edit (findings-listgallery L05)', () => {
  it('edits the title in place at its own type, with a gray placeholder', () => {
    const body = ruleBody(database, '[data-blok-database-list-title-input]');

    expect(body).toContain('flex: 1 1 auto');
    expect(body).toContain('font-size: max(14px, var(--blok-touch-text))');
    expect(body).toContain('line-height: 21px');
    expect(body).toContain('font-weight: 500');
    expect(body).toContain('border: none');
    expect(ruleBody(database, '[data-blok-database-list-title-input]::placeholder')).toContain('color: var(--blok-text-faint)');
  });

  it('keeps Open in side peek and the page glyph showing while the title is edited', () => {
    expect(ruleBody(database, '[data-blok-database-list-row][data-editing] [data-blok-database-list-row-edit]')).toContain('display: inline-flex');
    expect(ruleBody(database, '[data-blok-database-list-row] > [data-blok-database-page-icon-placeholder]')).toContain('width: 20px');
  });

  // notion-spec-2 §21.8 (list-row.png): a title after the page glyph starts where one after an emoji does.
  it('spaces the page glyph from the title as the emoji is', () => {
    expect(ruleBody(database, '[data-blok-database-list-row] > [data-blok-database-page-icon-placeholder]')).toContain('margin-inline-end: var(--blok-space-1)');
  });

  // notion-motion.md Round 95 §2 "Dark list row": Notion's page icon ink is 125 in dark.
  it('inks the page glyph 125 in dark', () => {
    expect(ruleBody(database, '[data-blok-database-list-row] > [data-blok-database-page-icon-placeholder]'))
      .toContain('color: var(--blok-icon-faint)');
    expect(resolveThemed(Array<string>(3).fill('var(--blok-icon-faint)')).slice(1)).toEqual(['rgb(125, 122, 117)', 'rgb(125, 122, 117)']);
  });

  // sweep9a/pixel-scans.txt (LIST ROW): Notion's glyph ink starts 8px into the row and its title 31px; Blok's were 6 and 34.
  it('moves the glyph or emoji 2px in and the title 3px back', () => {
    expect(ruleBody(database, '[data-blok-database-list-row] > :is([data-blok-database-page-icon], [data-blok-database-page-icon-placeholder])')).toContain('margin-inline: var(--blok-space-0-5) -1px');
  });
});

describe('grouped list (findings-listgallery L08, L10)', () => {
  it('draws the caret as a 24px ink button and the "…" and "+" as 24px buttons shown while the pointer is in the group', () => {
    const toggle = ruleBody(database, '[data-blok-database-list-group-toggle]');

    expect(toggle).toContain('width: 24px');
    expect(toggle).toContain('height: 24px');
    expect(toggle).toContain('color: var(--blok-icon)');
    expect(ruleBody(database, '[data-blok-database-list-group-actions] button')).toContain('width: 24px');
    expect(ruleBody(database, '[data-blok-database-list-group-actions] button')).toContain('height: 24px');
    expect(ruleBody(database, '[data-blok-database-list-group-actions]')).toContain('opacity: 0');
    expect(ruleBody(database, '[data-blok-database-list-group]:hover > [data-blok-database-list-group-header] [data-blok-database-list-group-actions]')).toContain('opacity: 1');
  });

  it('puts the first row 37px below the header top and 28px between groups, with no indent', () => {
    const header = ruleBody(database, '[data-blok-database-list-group-header]');

    expect(header).toContain('height: 24px');
    expect(header).toContain('margin-bottom: var(--blok-space-3)');
    expect(ruleBody(database, '[data-blok-database-list-group]')).toContain('margin-bottom: calc(var(--blok-space-6) + var(--blok-space-1))');
    expect(ruleBody(database, '[data-blok-database-list-rows]')).not.toContain('padding-inline-start');
  });

  // notion-motion.md Round 52 §1 Drag: the cursor is `default` over the list while a row drags.
  it('shows the default cursor over the list while a row drags', () => {
    expect(ruleBody(database, '[data-blok-database-list][data-blok-database-list-row-dragging] *')).toContain('cursor: default');
  });

  // notion-motion.md Round 64 §6 Row 3: "+ New page" bottom to the next group's label is 31.5 (Blok 30.5).
  it('puts one more pixel between groups, and none after the last', () => {
    expect(ruleBody(database, '[data-blok-database-list-group] + [data-blok-database-list-group]')).toContain('margin-top: var(--blok-space-0-25)');
    expect(ruleBody(database, '[data-blok-database-list-group]')).toContain('margin-bottom: calc(var(--blok-space-6) + var(--blok-space-1))');
  });
});

// notion-motion.md Round 45 §1 List grouped (r45-n-listg-txt.raw, r45-n-listg-svg.raw).
describe('grouped list (Round 45)', () => {
  it('drops the first group 8px, so its header text sits at Notion\'s 320.7, not 312.5', () => {
    expect(ruleBody(database, '[data-blok-database-list-group]:first-child')).toContain('margin-top: var(--blok-space-2)');
  });

  it('steps the rows in a group 31px, while the ungrouped list keeps 32', () => {
    expect(ruleBody(database, '[data-blok-database-list-group] [data-blok-database-list-row] + [data-blok-database-list-row]')).toContain('margin-top: 0');
    expect(ruleBody(database, '[data-blok-database-list-row] + [data-blok-database-list-row]')).toBe('');
  });

  it('draws the group caret as the table\'s filled caret, turned down', () => {
    const body = ruleBody(database, '[data-blok-database-list-group-toggle] svg');

    expect(body).toContain('width: 20px');
    expect(body).toContain('rotate: 90deg');
  });

  it('puts the group\'s "+ New page" plus at x 546, in line with the row icons', () => {
    expect(ruleBody(database, '[data-blok-database-list-group] > [data-blok-database-add-row] > span[aria-hidden="true"]')).toContain('margin-inline-start: var(--blok-space-0-25)');
  });
});

describe('list "+ New page" (findings-listgallery L18)', () => {
  const rule = (suffix = ''): string => ruleBody(database, `[data-blok-database-list] > [data-blok-database-add-row]${suffix}`);

  it('is a 30px row padded 0 8px 0 6px in 14px/21px muted ink, right under the last row', () => {
    const body = rule();

    expect(body).toContain('height: 30px');
    expect(body).toContain('padding: 0 var(--blok-space-2) 0 var(--blok-space-1-5)');
    expect(body).toContain('font-size: 14px');
    expect(body).toContain('line-height: 21px');
    expect(body).toContain('color: var(--blok-text-faint)');
    expect(body).not.toContain('margin-top');
  });

  // notion-motion.md Round 24 §4 List (motion-r24-list-newhover.json): the hover fill comes in over 20ms ease-in.
  // The ink stays Blok's AA muted text, not Notion's rgb(161,158,153).
  it('fills over 20ms ease-in', () => {
    expect(rule()).toContain('transition: background-color 20ms ease-in');
  });

  it('draws a 16px gray plus with a 1px 8px margin', () => {
    expect(ruleBody(database, '[data-blok-database-add-row] > span[aria-hidden="true"]')).toContain('margin: var(--blok-space-0-25) var(--blok-space-2)');
    expect(ruleBody(database, '[data-blok-database-add-row] > span[aria-hidden="true"]')).toContain('color: var(--blok-icon-faint)');
    expect(ruleBody(database, '[data-blok-database-add-row] > span[aria-hidden="true"] svg')).toContain('width: 16px');
  });

  it('fills on hover and keeps its muted ink', () => {
    const hover = rule(':hover');

    expect(hover).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(hover).not.toMatch(/(^|[;\s])color:/);
  });
});

describe('list file thumbnail (findings-listgallery L02)', () => {
  it('draws an image file 30x20, rounded 4px, cropped to fill', () => {
    const body = ruleBody(database, '[data-blok-database-list-file-thumb]');

    expect(body).toContain('width: 30px');
    expect(body).toContain('height: 20px');
    expect(body).toContain('border-radius: var(--blok-radius-control-sm)');
    expect(body).toContain('object-fit: cover');
  });
});

describe('conditional color on calendar, timeline and feed (research/05 §6.2)', () => {
  const PAINTED = ':is([data-blok-database-calendar-event], [data-blok-database-timeline-bar], [data-blok-database-feed-card])[data-blok-database-color]';

  it('lets the rule color beat the item\'s own fill, which these rules declare after the color rules', () => {
    expect(ruleBody(database, PAINTED)).toContain('background-color: var(--_blok-database-rule-bg)');
    expect(database.lastIndexOf(PAINTED)).toBeGreaterThan(database.indexOf('[data-blok-database-feed-card] {'));
    expect(ruleBody(database, '[data-blok-database-color="green"]')).toContain('--_blok-database-rule-bg: var(--blok-green-fill-strong-overlay)');
  });
});

describe('conditional color fill on a table (notion-motion.md Round 20 §4)', () => {
  /** The opaque swatch fills Notion paints on a row or cell, light theme. */
  const LIGHT: Record<string, string> = {
    brown: 'rgb(245, 237, 233)',
    orange: 'rgb(251, 235, 222)',
    yellow: 'rgb(249, 243, 220)',
    purple: 'rgb(243, 235, 249)',
    pink: 'rgb(250, 233, 241)',
    red: 'rgb(252, 233, 231)',
  };
  const COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];

  it('paints a table row or cell with the opaque swatch fill, not the option tag colour', () => {
    for (const color of COLORS) {
      expect(ruleBody(database, `[data-blok-database-table] [data-blok-database-color="${color}"]`), color)
        .toContain(`--_blok-database-rule-bg: ${fillOf(color)}`);
    }
    for (const [color, fill] of Object.entries(LIGHT)) {
      expect(resolveColor(fillOf(color), 'light'), color).toBe(fill);
    }
    expect(resolveColor(fillOf('default'), 'light')).toBe('rgba(255, 255, 255, 0)');
  });

  // notion-motion.md Round 21 §2 (r21-board-cards.raw, r21-list-rows.raw): a board card and a list row take the
  // same opaque fill, green rgb(232, 241, 236). Default stays as before: an unmatched card is white.
  it('paints a board card and a list row with the opaque swatch fill too', () => {
    for (const color of COLORS.filter((c) => c !== 'default')) {
      for (const scope of ['[data-blok-database-board] [data-blok-database-card]', '[data-blok-database-list] [data-blok-database-list-row]']) {
        expect(ruleBody(database, `${scope}[data-blok-database-color="${color}"]`), `${scope} ${color}`)
          .toContain(`--_blok-database-rule-bg: ${fillOf(color)}`);
      }
    }
    expect(resolveColor(fillOf('green'), 'light')).toBe('rgb(232, 241, 236)');
  });

  it('has a dark fill for every colour, in both dark blocks', () => {
    for (const color of COLORS.filter((c) => c !== 'default')) {
      const [, systemDark, dark] = resolveThemed(Array<string>(3).fill(fillOf(color)));

      expect(systemDark, color).toBe(dark);
      expect(systemDark, color).not.toBe(resolveColor(fillOf(color), 'light'));
    }
  });
});

describe('conditional color card lines (notion-motion.md Round 20 §4)', () => {
  it('sets the label in the ink and the value button in the value ink with a 16px chevron', () => {
    expect(ruleBody(database, '[data-blok-database-color-setting]')).toContain('display: flex');
    expect(ruleBody(database, '[data-blok-database-color-setting-label]')).toContain('color: var(--blok-text)');
    const value = ruleBody(database, '[data-blok-database-color-setting-value]');

    expect(value).toContain('color: var(--blok-text-faint)');
    expect(value).toContain('font-size: 14px');
    expect(ruleBody(database, '[data-blok-database-color-setting-value] svg')).toContain('width: 16px');
  });

  // Menu width rules: a row never widens the card. "Page background · Match option ›" is 253px in a 248px row.
  it('cuts a long label with "…" and keeps the value whole, so the line fits its card', () => {
    const label = ruleBody(database, '[data-blok-database-color-setting-label]');

    expect(label).toContain('min-width: 0');
    expect(label).toContain('overflow: hidden');
    expect(label).toContain('text-overflow: ellipsis');
    expect(label).toContain('white-space: nowrap');
    expect(ruleBody(database, '[data-blok-database-color-setting-value]')).toContain('flex-shrink: 0');
    expect(ruleBody(database, '[data-blok-database-color-setting]')).toContain('gap: var(--blok-space-2)');
  });
});

// Menu geometry: the text box sits on the 12 content edge, as "New color setting".
describe('conditional color intro text', () => {
  it('drops the note padding and takes the button\'s side margins', () => {
    const body = ruleBody(database, '[data-blok-database-panel-note][data-blok-database-color-blurb]');

    expect(body).toContain('padding: 0');
    expect(body).toContain('margin-inline: var(--blok-menu-plate-pad)');
  });

  // Round 104 §1 #5 (r104-n-cc-empty-light.raw): Notion's wrapper has margin 16px 0, so the button sits 16 under the text.
  it('leaves 16 between the text and the New color setting button', () => {
    expect(ruleBody(database, '[data-blok-database-panel-note][data-blok-database-color-blurb]')).toContain('margin-block-end: var(--blok-space-4)');
  });

  // Round 107 §1 #3 (r107-b-cc-empty.raw): the note's 4px bottom padding made that gap 20.
  it('drops the note\'s bottom padding, so the margin alone is the gap', () => {
    expect(ruleBody(database, '[data-blok-database-panel-note][data-blok-database-color-blurb]')).toContain('padding: 0');
  });
});

// notion-motion.md Round 20 §4 (r20-cc-is-parts.raw): a 16x16 ⌄ in rgb(173, 169, 163) at the "Select..." field's end.
describe('conditional color value chevron', () => {
  it('lays the field out as a row whose text truncates before a 16px chevron in the gutter icon ink', () => {
    expect(ruleBody(database, 'button[data-blok-database-color-rule-value] > [data-blok-database-color-rule-field]')).toContain('display: flex');
    const text = ruleBody(database, '[data-blok-database-color-rule-text]');

    expect(text).toContain('min-width: 0');
    expect(text).toContain('text-overflow: ellipsis');
    expect(ruleBody(database, '[data-blok-database-color-rule-chevron]')).toContain('color: var(--blok-icon-faint)');
    const svg = ruleBody(database, '[data-blok-database-color-rule-chevron] svg');

    expect(svg).toContain('width: 16px');
    expect(svg).toContain('height: 16px');
  });
});

// notion-motion.md Round 104 §2 (r104-n-cc-rule-relation-contains-light.raw): "Select..." is 200 wide; the ⌄ is level
// with its top and ends 8 in from the inner box, 2 after the text.
describe('conditional color value chevron place (Round 104)', () => {
  it('tops the text and the chevron together and keeps the chevron 8 in from the field end', () => {
    const field = ruleBody(database, 'button[data-blok-database-color-rule-value] > [data-blok-database-color-rule-field]');

    expect(field).toContain('align-items: flex-start');
    expect(field).toContain('padding-inline-end: var(--blok-space-2)');
    expect(field).toContain('gap: var(--blok-space-0-5)');
  });
});

describe('conditional color rule handle (notion-motion.md Round 20 §4)', () => {
  const HANDLE = '[data-blok-database-color-rules] [data-blok-database-panel-handle]';

  it('is a 12x22 hover handle straddling the card\'s left edge, in the icon ink', () => {
    const body = ruleBody(database, HANDLE);

    expect(body).toContain('position: absolute');
    expect(body).toContain('inset-inline-start: -8px');
    expect(body).toContain('width: 12px');
    expect(body).toContain('height: 22px');
    expect(body).toContain('opacity: 0');
    expect(body).toContain('color: var(--blok-icon-soft)');
    expect(ruleBody(database, '[data-blok-database-color-rules] [data-blok-database-panel-list-item]:hover > [data-blok-database-panel-handle]')).toContain('opacity: 1');
    // shots/notion db-conditional-color-rule-reorder.json: a 12x22 plate, 7 under the card's top, on a 2px rim in the card's fill.
    expect(body).toContain('inset-block-start: 7px');
    expect(body).toContain('background-color: var(--blok-fill-strong)');
    expect(body).toContain('box-shadow: 0 0 0 2px var(--blok-fill-soft)');
    expect(body).toContain('border-radius: var(--blok-radius-control-sm)');
  });
});

describe('conditional color swatches (notion-motion.md Round 20 §4, r20-cc-swatches.raw)', () => {
  const COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];

  it('lays 10 swatches in 2 rows of 5: 30x30 buttons holding 26x26 chips, radius 6 and 4', () => {
    const grid = ruleBody(database, '[data-blok-database-color-swatches]');

    expect(grid).toContain('grid-template-columns: repeat(5, 30px)');
    expect(grid).toContain('gap: var(--blok-space-2) var(--blok-space-1)');
    expect(grid).toContain('padding: var(--blok-space-2)');
    const swatch = ruleBody(database, '[data-blok-database-color-swatch]');

    expect(swatch).toContain('width: 30px');
    expect(swatch).toContain('height: 30px');
    expect(swatch).toContain('padding: var(--blok-space-0-5)');
    expect(swatch).toContain('border-radius: var(--blok-radius-control)');
    const chip = ruleBody(database, '[data-blok-database-color-swatch] > [data-blok-database-color-chip]');

    expect(chip).toContain('width: 26px');
    // 2px inside the 6px swatch.
    expect(chip).toContain('border-radius: var(--blok-radius-control-sm)');
  });

  it('fills each chip with the row fill and rings it with the option colour; Default rings gray', () => {
    for (const color of COLORS) {
      const body = ruleBody(database, `[data-blok-database-color-chip][data-color="${color}"]`);

      expect(body, color).toContain(`background-color: ${fillOf(color)}`);
      expect(body, color).toContain(`--_blok-database-chip-ring: var(--blok-${color === 'default' ? '' : `${color}-`}line-overlay)`);
    }
  });

  it('marks the current swatch with a neutral ring, never blue', () => {
    expect(ruleBody(database, '[data-blok-database-color-swatch][aria-pressed="true"]')).toContain('box-shadow: inset 0 0 0 2px var(--blok-icon)');
  });

  it('shows a 16x16 chip, radius 4, before the picked colour name', () => {
    const chip = ruleBody(database, '[data-blok-database-color-setting-value] > [data-blok-database-color-chip]');

    expect(chip).toContain('width: 16px');
    expect(chip).toContain('height: 16px');
    expect(chip).toContain('border-radius: var(--blok-radius-control-sm)');
  });
});

describe('conditional color page (notion-motion.md Round 20 §4, r20-cc-intro.raw, r20-cc-list-style.raw)', () => {
  it('fills a rule card, borders it in the same colour, radius 10, 12px apart', () => {
    const card = ruleBody(database, '[data-blok-database-color-rule]');

    expect(card).toContain('background-color: var(--blok-fill-soft)');
    expect(card).toContain('border: 1px solid var(--blok-fill-soft)');
    expect(card).toContain('border-radius: var(--blok-radius-surface)');
    expect(ruleBody(database, '[data-blok-database-color-rules]')).toContain('gap: var(--blok-space-3)');
  });

  it('gives the header a 24x24 trash with a 16px icon', () => {
    const trash = ruleBody(database, '[data-blok-database-color-rule-delete]');

    expect(trash).toContain('width: 24px');
    expect(trash).toContain('height: 24px');
    expect(trash).toContain('color: var(--blok-icon-soft)');
    expect(ruleBody(database, '[data-blok-database-color-rule-delete] svg')).toContain('width: 16px');
  });

  // notion-motion.md Round 75 §1 (r75-n-ccfocus.raw): the trash ends 25 in from the 290 panel's right, 4 more than the card's own inset.
  it('keeps the trash 4px in from the rule card\'s end', () => {
    expect(ruleBody(database, '[data-blok-database-color-rule-delete]')).toContain('margin-inline-end: var(--blok-space-1)');
  });

  it('draws the value as a 30-tall field with a 1px ring', () => {
    const field = ruleBody(database, '[data-blok-database-color-rule-field]');

    expect(field).toContain('height: 30px');
    expect(field).toContain('background-color: var(--blok-fill-soft-overlay)');
    expect(field).toContain('box-shadow: inset 0 0 0 1px var(--blok-line-overlay)');
  });

  // notion-motion.md Round 21 §1: name outside the button, 4 from name text to operator text, 6 between two buttons.
  it('pads the rule head\'s operator 0 2px and starts it 2px after the name', () => {
    const op = ruleBody(database, '[data-blok-database-color-rule-header] [data-blok-database-chip-operator]');

    expect(op).toContain('padding-inline: var(--blok-space-0-5)');
    expect(op).toContain('margin-inline-start: var(--blok-space-0-5)');
    expect(op).toContain('gap: var(--blok-space-1)');
    expect(ruleBody(database, '[data-blok-database-color-rule-header] [data-blok-database-chip-operator] + [data-blok-database-chip-operator]')).toContain('margin-inline-start: var(--blok-space-1-5)');
    expect(ruleBody(database, '[data-blok-database-color-rule-header][data-blok-database-color-rule-plain-date]')).toContain('padding-block-start: var(--blok-space-1)');
    // Notion's name is lighter than the operator (400 rgb(161, 158, 153)); Blok keeps its AA step of that ink.
    expect(ruleBody(database, '[data-blok-database-color-rule-name]')).toContain('color: var(--blok-text-faint)');
  });

  // notion-motion.md Round 74 §4 (r74-n-rollup-rule.raw): the card starts 49 under Back, not 38; "any" is 400, "=" stays 500.
  it('drops the first rule card 11px lower and draws a rollup\'s "any" at 400', () => {
    expect(ruleBody(database, '[data-blok-database-color-rules]')).toContain('padding: calc(var(--blok-space-1) + var(--blok-space-2-75)) var(--blok-space-3) var(--blok-space-3)');
    expect(ruleBody(database, '[data-blok-database-color-rule-quantifier] [data-blok-database-chip-operator-label]')).toContain('font-weight: 400');
  });

  // notion-motion.md Round 21 §1 (r21-cc-num-field.raw): a 232x28 box, padding 3px 6px; Number's "=" before the input.
  it('types Text and Number values into a 28-tall box padded 3px 6px', () => {
    const box = ruleBody(database, 'label[data-blok-database-color-rule-box]');

    expect(box).toContain('height: 28px');
    expect(box).toContain('padding: var(--blok-space-0-75) var(--blok-space-1-5)');
    expect(box).toContain('gap: var(--blok-space-1-5)');
    expect(ruleBody(database, 'label[data-blok-database-color-rule-box]:has([data-blok-database-color-rule-prefix])')).toContain('margin-block-end: calc(var(--blok-space-0-75) + var(--blok-space-1))');
    expect(ruleBody(database, '[data-blok-database-color-rule-box] > [data-blok-database-panel-input]')).toContain('height: 20px');
  });

  it('makes "New color setting" a blue button and "Add another" a bordered one, both 28 tall', () => {
    const fresh = ruleBody(database, '[data-blok-database-panel-row][data-blok-database-color-new]');

    expect(fresh).toContain('background-color: var(--blok-blue-fill-button)');
    expect(fresh).toContain('color: var(--blok-blue-text-on-accent)');
    expect(fresh).toContain('font-weight: 500');
    expect(ruleBody(database, '[data-blok-database-panel-row][data-blok-database-color-add-another]')).toContain('border: 1px solid var(--blok-line-soft)');
  });
});

// notion-motion.md Round 32 §3 List: Notion's "+ New page" icon is at x 546 and its text at 570, 7px left of Blok's 553/577.
describe('list "+ New page" in line with the row titles (Round 32)', () => {
  it('starts the plus 1px into the row, so the text lines up with the titles', () => {
    expect(ruleBody(database, '[data-blok-database-list] > [data-blok-database-add-row] > span[aria-hidden="true"]')).toContain('margin-inline-start: var(--blok-space-0-25)');
  });
});

// notion-motion.md Round 81 §2 "Grouped list header" (r81-n-glist.raw).
describe('grouped list header (Round 81)', () => {
  it('inks the "…" and "+" glyphs rgb(142, 139, 134), the block control grey', () => {
    expect(ruleBody(database, '[data-blok-database-list-group-actions] button')).toContain('color: var(--blok-icon-soft)');
  });

  it('sets the group label in weight 500', () => {
    expect(ruleBody(database, '[data-blok-database-list-group-label]')).toContain('font-weight: 500');
  });
});

// notion-motion.md Round 84b §5 (r84-n-list-pill.raw): grouped by Status, the pill text is 14/400; R81's 500 was a Select pill.
describe('grouped list Status pill (Round 84b)', () => {
  it('sets a Status group pill in weight 400', () => {
    expect(ruleBody(database, '[data-blok-database-list-group-label] [data-status-group]')).toContain('font-weight: 400');
  });
});

// notion-motion.md Round 81 §2 / Round 84b §5 (r81-n-glist.raw, r84-n-list-pill.raw): Notion's pill starts 3 after
// the 24px caret (x 566), and its "…" starts 6 after the pill's end (609.6 − 603.6).
describe('grouped list header (Round 82, Round 84b)', () => {
  it('starts the pill 3px after the caret', () => {
    expect(ruleBody(database, '[data-blok-database-list-group-header]')).toContain('gap: var(--blok-space-0-75)');
  });

  it('starts the "…" and "+" 6px after the pill', () => {
    expect(ruleBody(database, '[data-blok-database-list-group-actions]')).toContain('margin-inline-start: var(--blok-space-0-75)');
  });
});
