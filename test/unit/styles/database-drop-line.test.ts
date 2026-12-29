/**
 * The database drop line uses the measured Notion values (research/08):
 * a 4px line in rgba(35,131,226,0.43) that fades over 200ms.
 * jsdom has no CSS, so these read the authored source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveThemed } from './helpers/notion-color';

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

describe('database drop line css', () => {
  it('shares the table view measured drop-line token, light and dark', () => {
    // 0x6e / 255 = 0.43
    expect(resolveThemed(Array<string>(3).fill('var(--blok-blue-line-drop)'))).toEqual(Array<string>(3).fill('rgba(35, 131, 226, 0.431)'));
  });

  it('paints the line with the token and fades its opacity over 200ms', () => {
    const body = ruleBody(database, '[data-blok-database-drop-line]');

    expect(body).toContain('background-color: var(--blok-blue-line-drop, rgba(35, 131, 226, 0.43))');
    expect(body).toContain('transition: opacity 200ms');
  });

  // notion-motion.md "Board column (group) drag" and the pixels of colgroupdrag-mid.png.
  it('draws the dragged group header opaque, on its column tint over the page, with its buttons shown', () => {
    const ghost = ruleBody(database, '[data-blok-database-column-ghost]');

    expect(ghost).toContain('box-sizing: border-box');
    expect(ghost).toContain('background: linear-gradient(var(--_blok-group-tint, var(--blok-fill-soft-overlay)), var(--_blok-group-tint, var(--blok-fill-soft-overlay))), var(--blok-fill-page)');
    expect(ghost).not.toMatch(/opacity|box-shadow/);
    expect(ruleBody(database, '[data-blok-database-column-ghost] [data-blok-database-column-actions]')).toContain('opacity: 1');
  });

  // research/verify/db1.json, db-board-column-reorder: a slid header carries its own strip (database-drag-notion-paints.test.ts).
  it('hides the dragged header in its slot and slides the others over 200ms ease', () => {
    expect(ruleBody(database, '[data-blok-database-drag-source] > [data-blok-database-column-header]')).toContain('visibility: hidden');
    expect(ruleBody(database, '[data-blok-database-column-reordering] [data-blok-database-column-header]')).toContain('transition: transform 200ms ease');
    expect(database).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*\[data-blok-database-column-reordering\] \[data-blok-database-column-header\][^{]*\{ transition: none;/);
  });

  it('drops the card-image rule the old whole-column ghost needed', () => {
    expect(database).not.toContain('[data-blok-database-column-ghost][data-fit-image]');
  });

  // research/live-db-views-1.md: while it drags, the source card takes its own column's card tint.
  it('fills the card being dragged with its column\'s card tint', () => {
    expect(ruleBody(database, '[data-blok-database-card]:is([data-blok-database-drag-source], [data-tint-held])'))
      .toContain('background-color: var(--_blok-group-card-hover, hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * 2.5) / alpha))');
    // The ghost keeps the drag fill: light sets it; both dark blocks reset it.
    const colors = readFileSync(resolve(__dirname, '../../../src/styles/colors.css'), 'utf8');

    expect([...colors.matchAll(/--_blok-card-drag-fill:\s*([^;]+);/g)].map((m) => m[1])).toEqual(['var(--blok-fill-strong-overlay)', 'initial', 'initial']);
  });

  // notion-motion.md Round 12 "Board selection" and Round 40 §2: the halo sits 2px inside the card, in the selection blue.
  it('draws a selected card as the selection halo 2px in, not a whole-card fill', () => {
    expect(ruleBody(database, '[data-blok-database-card][data-blok-database-row-selected]')).toContain('background-image: none');
    expect(ruleBody(database, '[data-blok-database-card][data-blok-database-row-selected]::after')).toContain('opacity: 1');
    // A redraw re-creates a selected card; only a drop may fade its halo in.
    expect(ruleBody(database, '[data-blok-database-card][data-blok-database-row-selected]::after')).toContain('transition: none');
    expect(ruleBody(database, '[data-blok-database-card]::after')).toContain('inset: var(--blok-space-0-5)');
    expect(ruleBody(database, '[data-blok-database-card]::after')).toContain('background-color: var(--blok-fill-strong-overlay)');
    expect(ruleBody(database, '[data-blok-database-card][data-blok-database-row-selected]::after')).toContain('background-color: var(--blok-blue-fill-selection-overlay)');
  });

  // notion-motion.md Round 40 §2–3: the dropped card or event's halo fades 0→1 over 200ms ease.
  it('fades a just-landed halo in over 200ms ease, and not under reduced motion', () => {
    expect(ruleBody(database, '[data-blok-database-row-landed]::after')).toContain('animation: blok-database-landed 200ms ease');
    expect(database).toMatch(/@keyframes blok-database-landed \{ from \{ opacity: 0; \} \}/);
    const off = /@media \(prefers-reduced-motion: reduce\) \{[^@]*\[data-blok-database-row-landed\]::after[^{]*\{ animation: none;/.exec(database);

    // Same specificity: the off switch must come later in the file to win.
    expect(off?.index ?? -1).toBeGreaterThan(database.indexOf('[data-blok-database-row-landed]::after { animation: blok-database-landed'));
    // A card's halo also has its own 200ms transition, which a redraw can start.
    expect(database).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*\[data-blok-database-card\]::after[^{]*\{ transition: none;/);
  });

  // notion-motion.md Round 64 §4: a selected database block's halo fades in over 0.2s. Every
  // block's plate now fades in core (main.css), so the database keeps no rule of its own.
  it('leaves the selected database block\'s fade to core\'s one plate', () => {
    expect(database).not.toContain('[data-blok-component="database"][data-blok-selected="true"] > [data-blok-element-content]::after');
  });

  // notion-motion.md Round 64 §1: a List row an undo brings back fades its pick in (~200ms).
  it('fades a landed list row tint in over 200ms ease, and not under reduced motion', () => {
    const landed = '[data-blok-database-list-row][data-blok-database-row-landed]';
    const body = ruleBody(database, landed);

    expect(read('main.css')).toMatch(/@property --_blok-database-landed-tint \{ syntax: '<color>'; inherits: false; initial-value: transparent; \}/);
    // A list row's pick is the blue plate (--_blok-pick-tint).
    expect(body).toContain('--_blok-database-landed-tint: var(--_blok-pick-tint, var(--blok-fill-strong-overlay))');
    expect(ruleBody(database, '[data-blok-database-list-row]:is([data-blok-database-row-landed], [data-blok-database-row-leaving])'))
      .toContain('--_blok-pick-tint: var(--blok-blue-fill-selection-overlay)');
    expect(body).toContain('background-image: linear-gradient(var(--_blok-database-landed-tint), var(--_blok-database-landed-tint))');
    expect(body).toContain('animation: blok-database-landed-tint 200ms ease');
    expect(database).toMatch(/@keyframes blok-database-landed-tint \{ from \{ --_blok-database-landed-tint: transparent; \} \}/);
    const off = database.lastIndexOf(`${landed} { animation: none; }`);

    expect(off).toBeGreaterThan(database.indexOf(`${landed} {`));
    expect(database.lastIndexOf('@media (prefers-reduced-motion: reduce)', off)).toBeGreaterThan(database.indexOf(`${landed} {`));
  });

  // notion-motion.md Round 65 §2 (List swap): the pick an undo replaces fades out over ~200ms.
  it('fades a leaving list row tint out over 200ms ease, and not under reduced motion', () => {
    const leaving = '[data-blok-database-list-row][data-blok-database-row-leaving]';
    const body = ruleBody(database, leaving);

    expect(body).toContain('background-image: linear-gradient(var(--_blok-database-landed-tint), var(--_blok-database-landed-tint))');
    expect(body).toContain('animation: blok-database-leaving-tint 200ms ease');
    expect(database).toMatch(/@keyframes blok-database-leaving-tint \{ from \{ --_blok-database-landed-tint: var\(--_blok-pick-tint, var\(--blok-fill-strong-overlay\)\); \} \}/);
    const off = database.lastIndexOf(`${leaving} { animation: none; }`);

    expect(off).toBeGreaterThan(database.indexOf(`${leaving} {`));
    expect(database.lastIndexOf('@media (prefers-reduced-motion: reduce)', off)).toBeGreaterThan(database.indexOf(`${leaving} {`));
  });

  // Its pick is the board's plate, so the plate fades, and the base stays hidden: a base of 1 would flash when the mark goes.
  it('fades a leaving gallery card plate out over 200ms ease, and not under reduced motion', () => {
    const leaving = '[data-blok-database-gallery-card][data-blok-database-row-leaving]::after';
    const body = ruleBody(database, leaving);

    expect(body).toContain('background-color: var(--blok-blue-fill-selection-overlay)');
    expect(body).toContain('animation: blok-database-leaving-plate 200ms ease');
    expect(body).not.toContain('opacity');
    expect(database).toMatch(/@keyframes blok-database-leaving-plate \{ from \{ opacity: 1; \} \}/);
    const off = database.lastIndexOf(`${leaving} { animation: none; }`);

    expect(off).toBeGreaterThan(database.indexOf(`${leaving} {`));
    expect(database.lastIndexOf('@media (prefers-reduced-motion: reduce)', off)).toBeGreaterThan(database.indexOf(`${leaving} {`));
  });

  // notion-motion.md Round 66 §3: a calendar card's halo fades out over ~200ms when redo unpicks it.
  it('fades a leaving calendar event halo out over 200ms ease, and not under reduced motion', () => {
    const leaving = '[data-blok-database-calendar-event][data-blok-database-row-leaving]::after';
    const body = ruleBody(database, leaving);

    expect(body).toContain('animation: blok-database-leaving 200ms ease forwards');
    expect(ruleBody(database, leaving)).toContain('background-color: var(--blok-fill-strong-overlay)');
    expect(database).toMatch(/@keyframes blok-database-leaving \{ to \{ opacity: 0; \} \}/);
    const off = database.lastIndexOf(`${leaving} { animation: none; opacity: 0; }`);

    expect(off).toBeGreaterThan(database.indexOf(`${leaving} {`));
    expect(database.lastIndexOf('@media (prefers-reduced-motion: reduce)', off)).toBeGreaterThan(database.indexOf(`${leaving} {`));
  });

  // research/live-db-views-1.md: Notion shows the cursor of whatever is under the pointer while a card is held.
  it('does not force a cursor over the board while a card is dragged', () => {
    expect(database).not.toMatch(/\[data-blok-database-dragging\] \* \{ cursor:/);
  });
});
