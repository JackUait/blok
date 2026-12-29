/**
 * Database drag and selection paints match Notion (research/live-db-views-1.md).
 * jsdom has no CSS, so these read the authored source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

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

describe('cursor during a card or row drag', () => {
  // Notion shows the cursor of whatever is under the pointer: `pointer` over a card, `default` over a list row.
  it('does not force `grabbing` on a dragging board or gallery', () => {
    expect(ruleBody(database, '[data-blok-database-dragging] *')).not.toContain('grabbing');
    expect(ruleBody(database, '[data-blok-database-dragging]')).not.toContain('grabbing');
  });
});

describe('list row drag', () => {
  // Notion keeps the dragged row's 0.06 gray fill (pressed 0.16, then 0.06 while it drags).
  // Notion's hovered target row shows no Edit pencil while a row drags (r8-audit-db db-list-row-reorder).
  it('hides the Edit pencil on every row while a row drags', () => {
    expect(ruleBody(database, '[data-blok-database-list][data-blok-database-list-row-dragging] [data-blok-database-list-row-edit]'))
      .toContain('display: none');
  });

  // r11-notion.md §3: after a drop another row under the still pointer keeps its fill but shows no pencil
  // until the pointer moves. The dropped row (the one selected row) shows its pencil.
  it('hides the Edit pencil on a row other than the dropped one while the list rests', () => {
    const row = '[data-blok-database-list-row]:not([data-blok-database-row-selected])';

    expect(ruleBody(database, `[data-blok-database-board-container][data-resting] ${row}:hover [data-blok-database-list-row-edit]`))
      .toContain('display: none');
    expect(ruleBody(database, '[data-blok-database-board-container][data-resting] [data-blok-database-list-row]:hover [data-blok-database-list-row-edit]'))
      .toBe('');
  });

  it('keeps the hover fill on the row being dragged', () => {
    expect(ruleBody(database, '[data-blok-database-list-row][data-blok-database-drag-source]'))
      .toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });
});

describe('filter bar pill reorder (r8-audit-db db-filter-bar-pill-reorder)', () => {
  // Notion paints the press step while a pill is held: empty 0.051 -> 0.102, valued 0.141 -> 0.188.
  it('paints the press step on a held empty pill', () => {
    expect(ruleBody(database, '[data-blok-database-filter-pill]:not([data-active]):is(:active, [data-dragging])'))
      .toContain('background-color: rgb(from var(--blok-fill-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))');
  });

  it('paints the press step on a held pill with a value', () => {
    expect(ruleBody(database, '[data-blok-database-filter-pill][data-active]:is(:active, [data-dragging])'))
      .toContain('background-color: rgb(from var(--blok-fill-strong-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))');
  });

  // Notion's pill strip ends right against Reset, 0px apart.
  it('leaves no gap between the pill strip and Reset', () => {
    expect(ruleBody(database, '[data-blok-database-filter-bar]')).toContain('gap: 0');
  });
});

describe('frozen column copy (r19 db-table-column-reorder-frozen)', () => {
  // Notion's copy over a frozen table is faint: fill 249,249,249 and glyph 198,197,194 on white.
  it('draws the copy at 0.4 over the hover fill', () => {
    const body = ruleBody(database, '[data-blok-database-table-column-ghost][data-held]');

    expect(body).toContain('opacity: 0.4');
    expect(body).toContain('background-image: linear-gradient(var(--blok-fill-hover-overlay), var(--blok-fill-hover-overlay))');
  });
});

describe('table column headers', () => {
  it('show a grab cursor at rest', () => {
    expect(ruleBody(database, '[data-blok-database-table-column-header]')).toContain('cursor: grab');
  });

  // Notion's cursor over the dragged header is `pointer`: the header itself sits under the pointer.
  it('the dragged header copy takes the pointer and shows `pointer`', () => {
    const body = ruleBody(database, '[data-blok-database-table-column-ghost]');

    expect(body).toContain('pointer-events: auto');
    expect(body).toContain('cursor: pointer');
  });

  it('the table drop line has the 2px page-colour notch at its start', () => {
    expect(ruleBody(database, '[data-blok-database-table-drop-line]')).toContain('box-shadow: -2px 0 0 0 var(--blok-fill-page)');
  });
});

describe('board drag box', () => {
  // Notion darkens the card under the pointer and shows `pointer` on it, with no pill, property fill or hint.
  it('the card under a running drag box keeps its hover fill, and its parts take no pointer', () => {
    expect(ruleBody(database, '[data-blok-database-boxing] [data-blok-database-card]')).toBe('');
    expect(ruleBody(database, '[data-blok-database-boxing] [data-blok-database-card] > *')).toContain('pointer-events: none');
    expect(ruleBody(database, '[data-blok-database-boxing] [data-blok-database-card] [data-blok-database-card-actions]')).toContain('opacity: 0');
  });
});

describe('selection highlights are Notion blue', () => {
  // Cell range and fill handle paints: database-table-view-css.test.ts and database-look-parity-css.test.ts.

  // Notion: a selected list row gets the 0.14 plate, 2px in (688x26 on a 692x30 row).
  it('paints a selected list row with the selection plate, 2px in', () => {
    const body = ruleBody(database, '[data-blok-database-list-row][data-blok-database-row-selected]');

    expect(body).toContain('linear-gradient(var(--blok-blue-fill-selection-overlay), var(--blok-blue-fill-selection-overlay))');
    expect(body).toContain('background-size: calc(100% - 4px) calc(100% - 4px)');
  });

  // Notion: a box-selected card gets a 0.14 blue plate, 2px in, with the card's corner.
  // Highlight rule 7; a gallery card is the same plate (r19 db-gallery-card-reorder: 334x224.63 on 338x228.63, radius 10).
  it.each(['[data-blok-database-card]', '[data-blok-database-gallery-card]'])('paints a selected %s with the selection plate, 2px in', (card) => {
    const plate = ruleBody(database, `${card}[data-blok-database-row-selected]::after`);

    expect(plate).toContain('background-color: var(--blok-blue-fill-selection-overlay)');
    expect(plate).toContain('opacity: 1');
    expect(ruleBody(database, `${card}[data-blok-database-row-selected]`)).toContain('background-image: none');
    expect(ruleBody(database, `${card}::after`)).toContain('inset: var(--blok-space-0-5)');
  });
});

describe('table row drag (research/verify/db1.json)', () => {
  const hidden = [
    '[data-blok-database-table-grid][data-row-dragging] [data-blok-database-table-row] > [data-blok-database-table-gutter] > :is([data-blok-database-table-row-add], [data-blok-database-table-row-handle], [data-blok-database-table-row-checkbox])',
    '[data-blok-database-table-grid][data-row-dragging] [data-blok-database-table-header] > [data-blok-database-table-gutter] > [data-blok-database-table-select-all]',
  ];

  it('shows no + ⋮⋮ or checkbox on any row or the header while a row drags', () => {
    hidden.forEach((selector) => expect(ruleBody(database, selector)).toContain('opacity: 0'));
  });

  // Notion draws a checked row's box inside its copy; its + and ⋮⋮ stay hidden, being unhovered.
  it('keeps the gutter in a row copy', () => {
    expect(ruleBody(database, '[data-blok-database-table-row-ghost] > [data-blok-database-table-gutter]')).not.toContain('display: none');
  });

  // Notion presses a gutter button from 0.051 to 0.102.
  it.each([
    'table-row-add', 'table-row-handle', 'list-row-add', 'list-row-handle', 'timeline-table-row-add', 'timeline-table-row-handle',
  ])('paints the press step on a held %s', (part) => {
    expect(ruleBody(database, `[data-blok-database-${part}]:active`))
      .toContain('background-color: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))');
  });

  // Notion's row starts 8px before its first cell, and the line spans the row: 752 from x 375 on a table at 383.
  it('starts the drop line 8px before the first cell', () => {
    expect(ruleBody(database, '[data-blok-database-table-drop-line]')).toContain('inset-inline-start: calc(-1 * var(--blok-space-2))');
  });

  // Notion's row ends 6px past the header ⋯ (+ centred 16px and ⋯ 44px past the last cell), so its line is 752, not 746.
  it('leaves 6px after the header ⋯, as Notion\'s row does', () => {
    expect(ruleBody(database, '[data-blok-database-table-header] > [data-blok-database-table-property-visibility]')).toContain('margin-inline-end: var(--blok-space-1-5)');
  });

  // Notion's copy of the pressed row shows its OPEN; other copies show none.
  it('shows Open on the held row copy', () => {
    expect(ruleBody(database, '[data-blok-database-table-row-ghost][data-held] [data-blok-database-table-open]')).toContain('display: inline-flex');
  });
});

describe('board card drag (research/verify/db1.json)', () => {
  // Notion shows no edit/⋯ pill and no property fill on the card under a dragged card.
  it('hides the hovered card pill and its property fill while a card drags', () => {
    expect(ruleBody(database, '[data-blok-database-dragging] [data-blok-database-card]:hover [data-blok-database-card-actions]')).toContain('opacity: 0');
    expect(ruleBody(database, '[data-blok-database-dragging] [data-blok-database-card] [data-blok-database-card-property]:hover')).toContain('background-color: transparent');
  });

  // db-board-card-between-lanes: the target lane and column head show their ⋯ and +.
  it('shows the ⋯ and + of the target lane and column head', () => {
    expect(ruleBody(database, '[data-blok-database-column-header][data-drop-target] [data-blok-database-column-actions]')).toContain('opacity: 1');
    expect(ruleBody(database, '[data-blok-database-board-lane-header][data-drop-target] > [data-blok-database-board-lane-actions]')).toContain('opacity: 1');
  });

  // db-board-card-source-fill-blue: Notion's dropped card is one even blue under the pointer, with no property fill.
  it('gives the dropped card property no hover fill', () => {
    expect(ruleBody(database, '[data-blok-database-card][data-blok-database-row-landed] [data-blok-database-card-property]:hover')).toContain('background-color: transparent');
  });

  // db-board-card-between-lanes: after a drop another card under the still pointer shows only its hover fill.
  // db-board-card-between-columns: the dropped card itself keeps its pill, as Notion's does.
  it('shows no pill and no property fill on a card other than the dropped one while the board rests', () => {
    const card = '[data-blok-database-card]:not([data-blok-database-row-landed])';

    expect(ruleBody(database, `[data-blok-database-board-container][data-resting] ${card}:hover [data-blok-database-card-actions]`)).toContain('opacity: 0');
    expect(ruleBody(database, `[data-blok-database-board-container][data-resting] ${card} [data-blok-database-card-property]:hover`)).toContain('background-color: transparent');
    expect(ruleBody(database, '[data-blok-database-board-container][data-resting] [data-blok-database-card]:hover [data-blok-database-card-actions]')).toBe('');
  });

  // db-board-box-select-gesture: after a drag box the card under the still pointer shows no pill and no band.
  it('shows no pill and no property fill on a card while the board rests after a box', () => {
    const card = '[data-blok-database-card]:not([data-blok-database-row-landed])';

    expect(ruleBody(database, `[data-blok-database-board][data-resting] ${card}:hover [data-blok-database-card-actions]`)).toContain('opacity: 0');
    expect(ruleBody(database, `[data-blok-database-board][data-resting] ${card} [data-blok-database-card-property]:hover`)).toContain('background-color: transparent');
  });
});

describe('list row press and drag (research/verify/db1.json)', () => {
  it('darkens a pressed row by the press rule (alpha x2)', () => {
    expect(ruleBody(database, '[data-blok-database-list-row]:active')).toContain('calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2))');
  });

  // Notion hides the + ⋮⋮ of the row under a dragged row.
  it('hides the hovered row gutter while a row drags', () => {
    expect(ruleBody(database, '[data-blok-database-list][data-blok-database-list-row-dragging] [data-blok-database-list-row]:hover > [data-blok-database-list-row-gutter]')).toContain('opacity: 0');
  });
});

describe('board column reorder (research/verify/db1.json)', () => {
  // r19 db-board-column-reorder: the slot the moved header left is the page color, so the column's own tint starts under its header.
  it('starts the column tint under the header while a header drags', () => {
    expect(ruleBody(database, '[data-blok-database-column-reordering] [data-blok-database-column]:not([data-sub-group])'))
      .toContain('background: linear-gradient(var(--_blok-group-tint, var(--blok-fill-soft-overlay)), var(--_blok-group-tint, var(--blok-fill-soft-overlay))) 0 40px no-repeat');
    expect(ruleBody(database, '[data-blok-database-column-reordering] [data-blok-database-board-column-head]')).toContain('background-color: transparent');
  });

  // The strip is as wide as the column, which holds its header 8px in.
  it('paints every header with its own tint on the page fill, as wide as its column', () => {
    const strip = ruleBody(database, '[data-blok-database-column-reordering] [data-blok-database-column-header]::before');

    expect(strip).toContain('inset: 0 calc(-1 * var(--blok-space-2))');
    expect(strip).toContain('z-index: -1');
    expect(strip)
      .toContain('background: linear-gradient(var(--_blok-group-tint, var(--blok-fill-soft-overlay)), var(--_blok-group-tint, var(--blok-fill-soft-overlay))), var(--blok-fill-page)');
  });

  it('shows no header ⋯ and + while a column drags; the copy keeps its own', () => {
    expect(ruleBody(database, '[data-blok-database-column-reordering] [data-blok-database-column] [data-blok-database-column-header] [data-blok-database-column-actions]')).toContain('opacity: 0');
  });
});

describe('board multi-card drag (research/verify/db1.json)', () => {
  // Notion's carried cards show no selection plate while they drag; the plates come back on the drop.
  it('hides the selection plates of the cards being dragged', () => {
    for (const card of ['[data-blok-database-card]', '[data-blok-database-gallery-card]']) {
      expect(ruleBody(database, `[data-blok-database-dragging] ${card}[data-blok-database-row-selected]::after`)).toContain('opacity: 0');
    }
  });

  // Notion's unpressed copy is the resting white card at 0.4, so the text under it fades.
  it('gives a carried copy the resting card fill', () => {
    expect(ruleBody(database, '[data-blok-database-ghost][data-carried] > [data-blok-database-card]'))
      .toContain('background-color: var(--_blok-group-card, var(--blok-fill-raised))');
    expect(ruleBody(database, '[data-blok-database-ghost][data-carried] > [data-blok-database-gallery-card]'))
      .toContain('background-color: var(--blok-board-item-default-fill)');
  });

  // Notion shows the ✎⋯ pill only on the copy under the pointer.
  it('hides the pill on carried copies', () => {
    expect(ruleBody(database, '[data-blok-database-ghost][data-carried] > [data-blok-database-gallery-card] [data-blok-database-card-actions]')).toContain('opacity: 0');
    expect(ruleBody(database, '[data-blok-database-ghost][data-carried] > [data-blok-database-card] [data-blok-database-card-actions]')).toContain('opacity: 0');
  });
});

describe('held part of a sortable list (research/verify/db2.json)', () => {
  // Notion fills the held part rgb(232,232,231) on white: the hover fill's press step.
  const press = 'background-color: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult) * 2)))';
  const held = [
    '[data-blok-database-select-option][data-dragging]',
    '[data-blok-database-layout-pin-row][data-dragging]',
    '[data-blok-database-layout-group-row][data-dragging]',
    '[data-blok-database-file-row][data-dragging]',
    '[data-blok-database-drawer-prop-row][data-dragging] > [data-blok-database-drawer-prop-head]',
    '[data-blok-database-panel-page="properties"] [data-blok-database-panel-list-item][data-dragging] [data-blok-database-panel-handle]',
  ];

  it.each(held)('fills %s by the press step while held', (selector) => {
    expect(ruleBody(database, selector)).toContain(press);
  });

  // db-layout-group-row-section: Notion's held group row reads ink rgb(68,68,68) on rgb(239,239,238): 0.7 of the row.
  it('fades a held layout group row to 0.7', () => {
    expect(ruleBody(database, '[data-blok-database-layout-group-row][data-dragging]')).toContain('opacity: 0.7');
  });

  // After the drop the pointer still rests on it: Notion shows the hover fill.
  it('gives a file row, a drawer label cell under its ⋮⋮ and a properties ⋮⋮ the hover fill', () => {
    expect(ruleBody(database, '[data-blok-database-file-row]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(ruleBody(database, '[data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin], [data-dragging]) > [data-blok-database-drawer-prop-head]:has(> [data-blok-database-drawer-prop-handle]:hover)')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(ruleBody(database, '[data-blok-database-panel-page="properties"] [data-blok-database-panel-handle]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });
});

describe('form question and layout module copies (research/verify/db2.json)', () => {
  // Notion's module drag draws the following copy at 0.18 (ghostOpacity), so the page shows through.
  it('draws the copies see-through at 0.18', () => {
    expect(ruleBody(database, '[data-blok-database-ghost="form-question"]')).toContain('opacity: 0.18');
    expect(ruleBody(database, '[data-blok-database-ghost="layout-module"]')).toContain('opacity: 0.18');
  });

  // Notion shows no hover ring, option row or ⋯ on the cards under a dragged question.
  it('keeps hover off every card while a question drags', () => {
    expect(ruleBody(database, '[data-blok-database-form-dragging] [data-blok-database-form-question]')).toContain('pointer-events: none');
  });
});

describe('timeline row drag (research/verify/db2.json)', () => {
  it('draws the row copies at 0.4 and hides the hovered row gutter', () => {
    expect(ruleBody(database, '[data-blok-database-timeline-row-ghost]')).toContain('opacity: 0.4');
    expect(ruleBody(database, '[data-blok-database-timeline][data-dragging="row"] [data-blok-database-timeline-table-row]:hover > [data-blok-database-timeline-table-row-gutter]')).toContain('opacity: 0');
  });
});

describe('calendar "No date" row drag (research/verify/db2.json)', () => {
  // Notion's carried row is faded: its ink reads about 170 on white, the 0.4 of the event copy.
  it('fades the carried row like the event copy', () => {
    expect(ruleBody(database, '[data-blok-database-calendar-ghost="row"]')).toContain('opacity: 0.4');
  });
});

describe('gallery card drag (research/verify/db1.json)', () => {
  it('shows the default cursor over the cards while one drags, as Notion', () => {
    expect(ruleBody(database, '[data-blok-database-gallery][data-blok-database-dragging] [data-blok-database-gallery-card]')).toContain('cursor: default');
  });
});

describe('conditional color rule drag (research/verify/db2.json)', () => {
  // db-conditional-color-rule-reorder: Notion keeps the lifted card's ⋮⋮ at pickup (f1) and hides it once the card
  // has left its slot (mid), fading over 0.2s.
  it('keeps the held card handle until the card leaves its slot', () => {
    expect(ruleBody(database, '[data-blok-database-color-rules] [data-blok-database-panel-list-item][data-dragging] > [data-blok-database-panel-handle]')).toBe('');
    expect(ruleBody(database, '[data-blok-database-color-rules] [data-blok-database-panel-list-item][data-dragging][data-blok-list-reorder-moved] > [data-blok-database-panel-handle]')).toContain('opacity: 0');
  });

  // Notion shows no ⋮⋮ under the pointer after the drop, until it moves.
  it('hides the hovered card handle while the panel rests after a drop', () => {
    expect(ruleBody(database, '[data-blok-database-panel][data-resting] [data-blok-database-color-rules] [data-blok-database-panel-list-item]:hover > [data-blok-database-panel-handle]')).toContain('opacity: 0');
  });
});

describe('timeline row drag Open button (research/verify/db2.json)', () => {
  // Notion's title copy shows OPEN; the row under the pointer shows none.
  it('shows Open on the title copy and not on the hovered row', () => {
    expect(ruleBody(database, '[data-blok-database-timeline-table-row-copy] [data-blok-database-table-open]')).toContain('display: inline-flex');
    expect(ruleBody(database, '[data-blok-database-timeline][data-dragging="row"] [data-blok-database-timeline-table-row]:hover [data-blok-database-table-open]')).toContain('display: none');
  });
});

describe('table fill handle press (research/r2-verify/db.json)', () => {
  // Notion's pressed handle reads matrix(1.26) mid-way through a 0.2s transform: its code scales to 1.3.
  it('grows the pressed handle to 1.3 over 200ms', () => {
    expect(ruleBody(database, '[data-blok-database-table-fill-handle]')).toContain('transition: transform 200ms');
    expect(ruleBody(database, '[data-blok-database-table-fill-handle][data-active]')).toContain('transform: scale(1.3)');
  });
});

describe('table column resize handle (research/verify/db1.json)', () => {
  // Notion tints the header right of the edge (hover 0.05) and leaves the resized one plain.
  it('tints the header right of the edge, not the resized one', () => {
    expect(ruleBody(database, '[data-blok-database-table-grid][data-resizing] [data-blok-database-table-column-header]')).toContain('--_blok-database-header-tint: transparent');
    expect(ruleBody(database, '[data-blok-database-table-grid][data-resizing] [data-blok-database-table-column-header][data-resize-neighbour]')).toContain('--_blok-database-header-tint: var(--blok-fill-row-hover-overlay)');
  });

  // Notion's handle reads rgb(79,156,232) on white: the accent blue at 0.8.
  it('paints the handle in the accent blue at 0.8', () => {
    expect(ruleBody(database, '[data-blok-database-table-resize][data-active]')).toContain('background-color: rgb(from var(--blok-blue-fill-accent) r g b / 0.8)');
  });
});

describe('calendar event hover area (research/r2-verify/db.json)', () => {
  // db-calendar-event-resize-edge: Notion's event takes the pointer 2px above its pill, so it keeps its hover fill after a resize.
  it('reaches half the 6px lane gap past the pill', () => {
    const body = ruleBody(database, '[data-blok-database-calendar-event]::before');

    expect(body).toContain('inset-block: -3px');
    expect(body).toContain('inset-inline: 0');
  });
});

describe('calendar edge stretch cursor (research/r8-notion.md §4)', () => {
  // Measured with no screenshots mid-gesture: `pointer` over the held event and its edge strip, `default` over a day.
  it.each(['start', 'end'])('shows `pointer` over the event while the %s edge drags', (edge) => {
    const scope = `[data-blok-database-calendar][data-dragging="${edge}"]`;

    expect(ruleBody(database, scope)).toContain('cursor: default');
    expect(ruleBody(database, `${scope} [data-blok-database-calendar-event]`)).toBe('');
    expect(ruleBody(database, `${scope} [data-blok-database-calendar-resize]`)).toContain('cursor: pointer');
  });
});

describe('calendar event drag paints (shots/notion db-calendar-event-move-day, -multi-event-drag, -event-escape)', () => {
  it('carries the pressed event on its hover fill and the others on their resting fill', () => {
    expect(ruleBody(database, '[data-blok-database-calendar-ghost]')).toContain('background-color: var(--blok-calendar-item-hover-fill)');
    expect(ruleBody(database, '[data-blok-database-calendar-ghost][data-carried]')).toContain('background-color: var(--blok-calendar-item-fill)');
  });

  it('keeps the hover fill on the pressed event only, and drops the pick halo while events move', () => {
    expect(ruleBody(database, '[data-blok-database-calendar-event]:is([data-dragging=""], [data-tint-held])')).toContain('background-color: var(--blok-calendar-item-hover-fill)');
    expect(ruleBody(database, '[data-blok-database-calendar-event][data-dragging]')).toBe('');
    expect(ruleBody(database, '[data-blok-database-calendar][data-dragging="move"] [data-blok-database-calendar-event][data-dragging]::after')).toContain('content: none');
  });

  it('hides the ring Escape would show on the event', () => {
    expect(ruleBody(database, '[data-blok-database-calendar-event][data-ring-held]:focus-visible')).toContain('outline: none');
  });

  it('draws the carried "No date" row in the window, at the row\'s own text size, and keeps its source gray', () => {
    const ghost = ruleBody(database, '[data-blok-database-calendar-ghost="row"]');

    expect(ghost).toContain('position: fixed');
    expect(ghost).toContain('font-size: 14px');
    expect(ghost).toContain('line-height: 20px');
    expect(ruleBody(database, '[data-blok-database-no-date-row][data-dragging]')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
  });
});

describe('timeline bar drag paints (shots/notion db-timeline-bar-move, -multi-bar-move, -bar-escape)', () => {
  const moving = '[data-blok-database-timeline][data-dragging="move"] [data-blok-database-timeline-bar][data-dragging]';

  it('moves every bar with no pick halo', () => {
    expect(ruleBody(database, `${moving}::after`)).toContain('opacity: 0');
  });

  it('shows no hover fill while an edge stretches the bar', () => {
    const stretched = '[data-blok-database-timeline]:is([data-dragging="move"], [data-dragging="start"], [data-dragging="end"]) [data-blok-database-timeline-bar][data-dragging]::before';

    expect(ruleBody(database, stretched)).toContain('background-color: transparent');
  });

  it('shows no hover fill and no link handle under the still pointer after a drop', () => {
    expect(ruleBody(database, '[data-resting] [data-blok-database-timeline-bar]:hover::before')).toContain('background-color: transparent');
    expect(ruleBody(database, '[data-resting] [data-blok-database-timeline-bar]:hover [data-blok-database-timeline-link-handle]')).toContain('opacity: 0');
  });

  it('hides the ring Escape would show on the bar', () => {
    expect(ruleBody(database, '[data-blok-database-timeline-bar][data-ring-held]:focus-visible')).toContain('outline: none');
  });

  // Notion's plate is 196x32 in a 36 row, radius 6.
  it('draws a picked panel row as a rounded plate 2px in', () => {
    const plate = ruleBody(database, '[data-blok-database-timeline-table-row][data-blok-database-row-selected]::after');

    expect(ruleBody(database, '[data-blok-database-timeline-table-row][data-blok-database-row-selected]')).toContain('background-image: none');
    expect(plate).toContain('inset: 2px');
    expect(plate).toContain('border-radius: var(--blok-radius-control)');
    expect(plate).toContain('background-color: var(--blok-fill-strong-overlay)');
  });

  it('draws the draft dependency gray until it has a target, and a linked bar\'s handle in the arrow\'s color', () => {
    expect(ruleBody(database, '[data-blok-database-timeline-link-preview] path')).toContain('stroke: var(--blok-icon-faint)');
    expect(ruleBody(database, '[data-blok-database-timeline-link-preview][data-target] path')).toContain('stroke: var(--blok-yellow-line-accent)');
    expect(ruleBody(database, '[data-blok-database-timeline-link-handle][data-linked]')).toContain('--_blok-database-link-ink: var(--blok-yellow-line-accent)');
  });
});

describe('form drag paints (shots/notion db-form-question-reorder.f1, db-form-select-option-reorder.drop60)', () => {
  it('shows the ⋯ on the carried question', () => {
    const shown = '[data-blok-database-ghost] > [data-blok-database-form-question]:not(:hover) [data-blok-database-form-question-menu]';

    expect(ruleBody(database, shown)).toContain('opacity: 1');
    // Same weight as the rule that hides the ⋯ on a card that is not hovered, so it must come after it.
    expect(database.indexOf(shown)).toBeGreaterThan(database.indexOf('[data-blok-database-form-question-menu]:not(:focus-visible, [aria-expanded="true"])'));
  });

  it('shows no fill, grip or Delete on an option under the still pointer after a drop', () => {
    const option = '[data-resting] [data-blok-database-form-option]:hover';

    expect(ruleBody(database, option)).toContain('background-color: transparent');
    expect(ruleBody(database, `${option} :is([data-blok-database-form-option-handle], [data-blok-database-form-option-delete])`)).toContain('visibility: hidden');
  });
});

describe('page layout drag paints (shots/notion db-layout-module-move, db-layout-heading-pin-move)', () => {
  it('shows the ••• on the copy, not on the faded module', () => {
    // The builder prefix outweighs the hover rule: the faded module is still under the pointer.
    expect(ruleBody(database, '[data-blok-database-ghost="layout-module"] [data-blok-database-layout-module-menu]')).toContain('opacity: 1');
    expect(ruleBody(database, '[data-blok-database-layout-builder] [data-blok-database-layout-module][data-dragging] [data-blok-database-layout-module-menu]')).toContain('opacity: 0');
  });

  it('draws a faint line in each slot and a full one under the pointer', () => {
    const line = ruleBody(database, '[data-blok-database-layout-slot]::before');

    expect(line).toContain('block-size: 4px');
    expect(line).toContain('background-color: var(--blok-blue-line-drop)');
    expect(line).toContain('opacity: 0.28');
    expect(ruleBody(database, '[data-blok-database-layout-slot][data-target]::before')).toContain('opacity: 1');
    // The panel's rows are spaced by a flex gap: a slot must add none.
    expect(ruleBody(database, '[data-blok-database-layout-panel-body] > [data-blok-database-layout-slot]')).toContain('margin-block-end: calc(-1 * var(--blok-space-3))');
  });

  it('shows the type glyph, not the grip, on a pin row while the menu rests', () => {
    const row = '[data-blok-database-panel][data-resting] [data-blok-database-layout-pin-row]:hover > [data-blok-database-layout-pin-handle]';

    expect(ruleBody(database, row)).toContain('opacity: 0');
    expect(ruleBody(database, `${row} + [data-blok-database-layout-pin-icon]`)).toContain('opacity: 1');
  });

  it('keeps the menu from showing a ring when a drag parks the focus on it', () => {
    expect(ruleBody(database, '[data-blok-database-panel]:focus-visible')).toContain('outline: none');
  });
});

describe('sortable menu row drop (shots/notion db-template-reorder.f3)', () => {
  it('shows no hover fill until the pointer moves', () => {
    expect(ruleBody(read('main.css'), '[data-blok-popover-item-sortable][data-resting]')).toContain('background-color: transparent');
  });
});

describe('drawer property drop (research/r2-verify/db.json)', () => {
  // db-drawer-property-reorder: after the drop Notion keeps the row fill and shows the glyph, not ⋮⋮, until the pointer moves.
  it('shows the glyph, not the handle, on the hovered row while the drawer rests', () => {
    const row = '[data-blok-database-drawer][data-resting] [data-blok-database-drawer-prop-row]:not([data-blok-database-drawer-pin]):hover > [data-blok-database-drawer-prop-head]';

    expect(ruleBody(database, `${row} > [data-blok-database-drawer-prop-handle]:has(+ [data-blok-database-drawer-prop-icon])`)).toContain('opacity: 0');
    expect(ruleBody(database, `${row} > [data-blok-database-drawer-prop-handle] + [data-blok-database-drawer-prop-icon]`)).toContain('opacity: 1');
  });
});

describe('relation value drag (dnd lab db-relation-value-reorder)', () => {
  // Notion: a ⋮⋮ before each linked page, cursor grab.
  it('gives the linked page handle a grab cursor', () => {
    expect(ruleBody(database, '[data-blok-database-relation-handle]')).toContain('cursor: grab');
  });

  // Notion's handle ink is rgb(142,139,134) = --blok-icon-soft.
  it('inks the handle with the soft icon color', () => {
    expect(ruleBody(database, '[data-blok-database-relation-handle]')).toContain('color: var(--blok-icon-soft)');
  });
});

describe('table cell range (r11-audit-db db-table-cell-range-gesture, db-table-fill-handle-drag)', () => {
  // Notion's hovered row shows only its checkbox while a range of several cells exists.
  it('hides the row + and grip, not the checkbox, while the grid holds a range', () => {
    const body = ruleBody(database, '[data-blok-database-table-grid][data-cell-range] [data-blok-database-table-row] > [data-blok-database-table-gutter] > :is([data-blok-database-table-row-add], [data-blok-database-table-row-handle])');

    expect(body).toContain('opacity: 0');
    // Hidden, they must not take a click: a click on the unseen + would add a row.
    expect(body).toContain('pointer-events: none');
  });

  // Notion's cursor over a table cell is `pointer`.
  it('shows the pointer cursor over a table cell', () => {
    const body = ruleBody(database, '[data-blok-database-table-cell]');

    expect(body).toContain('cursor: pointer');
    expect(body).not.toContain('cursor: default');
  });
});

// r14 db-table-column-reorder-frozen: Notion measured rgba(35,131,226,0.5) "4px 0 0 0 inset" (before) and
// "-4px 0 0 0 inset" (after), and the held header's fill going 0.05 to 0.10.
describe('column drag with frozen columns', () => {
  it('draws a 4px inset edge at 0.5 drop blue on the side the column lands', () => {
    expect(ruleBody(database, '[data-blok-database-table-column-header][data-drop-edge="start"]'))
      .toContain('box-shadow: inset 4px 0 0 0 rgb(from var(--blok-blue-line-drop) r g b / 0.5)');
    expect(ruleBody(database, '[data-blok-database-table-column-header][data-drop-edge="end"]'))
      .toContain('box-shadow: inset -4px 0 0 0 rgb(from var(--blok-blue-line-drop) r g b / 0.5)');
  });

  // The header's own bottom line stays under the edge.
  it('keeps the header\'s bottom line while the edge shows', () => {
    ['start', 'end'].forEach((side) => {
      expect(ruleBody(database, `[data-blok-database-table-column-header][data-drop-edge="${side}"]`))
        .toContain('inset 0 -1px 0 var(--blok-line-soft-overlay)');
    });
  });

  // The last frozen header (Notion's measured "into" target) has a stronger shadow rule; the edge must win there too.
  it('draws the edge on the last frozen header, keeping its frozen shadow', () => {
    const scoped = '[data-blok-database-table-scroller] [data-blok-database-table-column-header][data-frozen-edge]';

    expect(ruleBody(database, `${scoped}[data-drop-edge="start"]`))
      .toContain('inset 4px 0 0 0 rgb(from var(--blok-blue-line-drop) r g b / 0.5), inset 0 -1px 0 var(--blok-line-soft-overlay), var(--_blok-database-frozen-shadow)');
    expect(ruleBody(database, `${scoped}[data-drop-edge="end"]`))
      .toContain('inset -4px 0 0 0 rgb(from var(--blok-blue-line-drop) r g b / 0.5), inset 0 -1px 0 var(--blok-line-soft-overlay), var(--_blok-database-frozen-shadow)');
    expect(ruleBody(database, `[dir="rtl"] ${scoped}[data-drop-edge="start"]`)).toContain('inset -4px');
    expect(ruleBody(database, `[dir="rtl"] ${scoped}[data-drop-edge="end"]`)).toContain('inset 4px');
  });

  it('mirrors the edge in RTL', () => {
    expect(ruleBody(database, '[dir="rtl"] [data-blok-database-table-column-header][data-drop-edge="start"]')).toContain('inset -4px');
    expect(ruleBody(database, '[dir="rtl"] [data-blok-database-table-column-header][data-drop-edge="end"]')).toContain('inset 4px');
  });

  it('keeps the held header in place at the press fill', () => {
    const body = ruleBody(database, '[data-blok-database-table-column-header][data-drag-held]');

    expect(body).toContain('var(--blok-fill-hover-overlay)');
    expect(body).not.toContain('visibility');
  });
});
