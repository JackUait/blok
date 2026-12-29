/**
 * Gallery and calendar look: measured Notion values (research/07, research/08),
 * tokens that resolve, logical properties and reduced motion.
 * jsdom has no CSS, so these read the authored source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { normalizeColor, resolveColor, resolveThemed, type NotionTheme } from './helpers/notion-color';
import { readMainCss } from './helpers/read-main-css';

const css = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Body of every rule whose selector list holds `selector`, joined. */
const ruleBody = (selector: string): string =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter((match) => (match[1] ?? '').split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((match) => match[2] ?? '')
    .join(';');

const section = (start: string, end: string): string => css.slice(css.indexOf(start), css.indexOf(end));

const galleryCss = section('[data-blok-database-gallery] {', '/* ─── Calendar ─── */');
const calendarCss = css.slice(css.indexOf('[data-blok-database-calendar] {'));

/** Every `--blok-*` custom property the whole stylesheet declares. */
const declared = new Set(Array.from(readMainCss().matchAll(/(--blok-[\w-]+)\s*:/g), (match) => match[1]));

/** A `var(...)` in light, system dark and forced dark, resolved through notion-colors.css. */
const themed = (reference: string): string[] => resolveThemed([reference, reference, reference]);

describe('database gallery and calendar styles', () => {
  // A token read with no fallback must be declared; one with a fallback may be set inline by the view.
  it.each([['gallery', galleryCss], ['calendar', calendarCss]])('every token the %s reads is declared', (_name, source) => {
    const read = [...new Set(Array.from(source.matchAll(/var\((--blok-[\w-]+)\)/g), (match) => match[1]))];

    expect(read.length).toBeGreaterThan(10);
    expect(read.filter((token) => !declared.has(token))).toEqual([]);
  });

  // notion-motion.md Round 24 Gallery (motion-r24-gal-newhover.json): the "+ New page" tile hovers to
  // oklab(0.2278 0.0068 0.0100 / 0.051) = rgba(33,27,23,0.051), not the card's 0.04. Dark was not read.
  it('fills a hovered "+ New page" tile with the measured row hover, not the card hover', () => {
    expect(ruleBody('[data-blok-database-gallery-new]:hover')).toContain('background-color: var(--blok-fill-row-hover-overlay)');
    expect(themed('var(--blok-fill-row-hover-overlay)')[0]).toBe('rgba(33, 27, 23, 0.051)');
    expect(ruleBody('[data-blok-database-gallery-card]:hover')).toContain('background-color: hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * var(--_blok-gallery-hover-step)) / alpha)');
  });

  // r19 db-gallery-card-reorder: Notion reads `default` on the preview and `pointer` on the title and properties.
  it('shows the default cursor on a card preview and pointer on the rest of the card', () => {
    expect(ruleBody('[data-blok-database-gallery-preview]')).toContain('cursor: default');
    expect(css).toMatch(/\[data-blok-database-gallery-card\],\s*\[data-blok-database-gallery-new\] \{[^}]*cursor: pointer/);
  });

  it('uses the measured gallery grid gap and title type', () => {
    expect(ruleBody('[data-blok-database-gallery-grid]')).toContain('gap: var(--blok-space-4)');
    expect(ruleBody('[data-blok-database-gallery-title]')).toMatch(/font-size:\s*15px/);
    expect(ruleBody('[data-blok-database-gallery-title]')).toMatch(/font-weight:\s*500/);
  });

  // Notion, measured 2026-12-14: every card size's preview is 16:9 of the card width (338 wide -> 190.1).
  // The card is preview + title, no bottom padding.
  it('draws every preview 16:9 of the card width border to border, with no padding under the card', () => {
    const preview = ruleBody('[data-blok-database-gallery-preview]');

    expect(preview).toContain('box-sizing: border-box');
    expect(preview).toContain('aspect-ratio: 16 / 9');
    expect(preview).not.toContain('block-size');
    expect(css).not.toContain('--blok-database-gallery-preview-height');
    expect(css).not.toContain('--blok-database-gallery-preview-ratio');
    expect(ruleBody('[data-blok-database-gallery-card]')).not.toContain('padding-block-end');
  });

  // Notion, measured 2026-12-14: the card name starts 11px in from the card's left edge.
  it('starts the card name 11px in', () => {
    expect(ruleBody('[data-blok-database-gallery-title]')).toContain('padding-inline-start: var(--blok-space-2-75)');
  });

  // notion-motion.md Round 86 §1 #4, Round 24 §4: alone on its row the tile is 40 tall; a row with cards stretches it (L12).
  it('sizes the "+ New page" tile 40px tall and lets its row stretch it', () => {
    expect(ruleBody('[data-blok-database-gallery-new]')).toContain('min-block-size: 40px');
    expect(css).not.toContain('[data-blok-database-gallery-new]::before');
    expect(css).not.toContain('--blok-database-gallery-new-height');
  });

  // notion-motion.md Round 24 §4 Gallery: the "+ New page" tile's hover fill comes in over 20ms ease-in.
  it('fills the "+ New page" tile over 20ms ease-in', () => {
    expect(ruleBody('[data-blok-database-gallery-new]')).toContain('transition: background-color 20ms ease-in');
  });

  // findings-listgallery L12: a long title wraps in full; grid rows stretch same-row cards to one height.
  it('wraps a long title instead of cutting it', () => {
    const title = ruleBody('[data-blok-database-gallery-title]');

    expect(title).toContain('white-space: normal');
    expect(title).toContain('overflow-wrap: anywhere');
    expect(title).not.toContain('text-overflow: ellipsis');
    expect(ruleBody('[data-blok-database-gallery-grid]')).not.toContain('align-items');
  });

  // findings-listgallery L22: a compact gallery card sets its properties side by side, as a compact board card.
  it('sets a compact gallery card\'s properties side by side', () => {
    const body = ruleBody('[data-blok-database-gallery][data-card-layout="compact"] [data-blok-database-gallery-properties]');

    expect(body).toContain('flex-direction: row');
    expect(body).toContain('flex-wrap: wrap');
  });

  // findings-listgallery L14: the "+ New page" tile is a card-size tile with the card ring, 15px gray.
  it('draws the "+ New page" tile with the card ring', () => {
    const tile = ruleBody('[data-blok-database-gallery-new]');

    expect(tile).toContain('box-shadow: 0 0 0 1px var(--blok-line-soft-overlay)');
    expect(tile).toContain('font-size: 15px');
    expect(tile).not.toContain('min-height: 80px');
  });

  // notion-motion.md Round 75 §3: the tile ring is rgba(42,28,0,0.07) in light (the cover line); dark keeps a ring too.
  it('rings the "+ New page" tile in dark too', () => {
    expect(ruleBody('[data-blok-database-gallery-new]')).toContain('box-shadow: 0 0 0 1px var(--blok-line-soft-overlay)');
    // Notion measured rgba(255, 255, 235, 0.1) in dark (Round 75 §3); no token holds it — see the token audit lab.
    expect(themed('var(--blok-line-soft-overlay)').map((color) => colorByte(color)))
      .toEqual(['rgba(42, 28, 0, 0.07)', '#fffff315', '#fffff315'].map((color) => colorByte(color)));
  });

  // notion-motion.md Round 70 §3 "Gallery New page tile": glyph 16×16, words 6px after it.
  it('draws the "+ New page" glyph 16px with a 6px gap before the words', () => {
    expect(ruleBody('[data-blok-database-gallery-new] svg')).toContain('inline-size: 16px');
    expect(ruleBody('[data-blok-database-gallery-new] svg')).toContain('block-size: 16px');
    expect(ruleBody('[data-blok-database-gallery-new]')).toContain('gap: var(--blok-space-1-5)');
  });

  // notion-motion.md Round 81 §2 (r81-n-gallery-newpage.raw): Notion's centred group starts -6 and its glyph -1,
  // so the glyph and words sit 3.5 left of the tile's centre.
  it('shifts the "+ New page" glyph and words 3.5px left of centre', () => {
    expect(ruleBody('[data-blok-database-gallery-new] > span[aria-hidden="true"]')).toContain('margin-inline-start: calc(-1 * var(--blok-space-1-75))');
  });

  it('crops images unless Fit image is on', () => {
    expect(ruleBody('[data-blok-database-gallery-image]')).toMatch(/object-fit:\s*cover/);
    expect(ruleBody('[data-blok-database-gallery][data-fit-image] [data-blok-database-gallery-image]')).toMatch(/object-fit:\s*contain/);
  });

  it('sizes the grid per card size', () => {
    for (const size of ['small', 'medium', 'large']) {
      expect(ruleBody(`[data-blok-database-gallery][data-card-size="${size}"]`)).toContain('--blok-database-gallery-card-min');
    }
  });

  it('uses the measured calendar sizes: 124px day cells inline, 140px wide, 28px event cards, 24px today circle', () => {
    // findings C09: 124px at a 98.7px column (inline), research/07: 140px at a 175.9px column.
    expect(ruleBody('[data-blok-database-calendar-day]')).toMatch(/max\(124px,/);
    expect(css).toMatch(/@container blok-calendar \(min-width: 960px\)\s*\{\s*\[data-blok-database-calendar-day\]\s*\{[^}]*max\(140px,/);
    expect(ruleBody('[data-blok-database-calendar]')).toContain('container: blok-calendar / inline-size');
    expect(ruleBody('[data-blok-database-calendar-event]')).toMatch(/min-block-size:\s*28px/);
    expect(ruleBody('[data-blok-database-calendar-event-title]')).toMatch(/font-weight:\s*600/);
    expect(ruleBody('[data-blok-database-calendar-day][data-today] [data-blok-database-calendar-day-number]')).toContain('var(--blok-red-fill-accent)');
  });

  // notion-motion.md Round 87 §1 #10 (r87-n-week-light.raw): today's circle is 24 with no padding, so a two-digit day stays 24 wide.
  // The min 24 lets a wider label ("20日") grow. Today on a 1st (a "Nov 1" label) is unmeasured and keeps its padded pill.
  it('draws today\'s circle at least 24, with no padding on a day number', () => {
    const today = '[data-blok-database-calendar-day][data-today] [data-blok-database-calendar-day-number]';

    expect(ruleBody(today)).toMatch(/min-inline-size:\s*24px/);
    expect(ruleBody(`${today}:not([data-month-start])`)).toMatch(/padding-inline:\s*0/);
  });

  // notion-motion.md Round 25 §5: wrapped, every card is 40 tall (46 slot) and its title is two 17px lines at most.
  it('makes every card 40px with a two-line title when page titles wrap', () => {
    const calendar = ruleBody('[data-blok-database-calendar][data-wrap-titles]');
    const event = ruleBody('[data-blok-database-calendar][data-wrap-titles] [data-blok-database-calendar-event]');
    const title = ruleBody('[data-blok-database-calendar][data-wrap-titles] [data-blok-database-calendar-event-title]');

    expect(calendar).toMatch(/--blok-database-calendar-lane-pitch:\s*calc\(46px \+ var\(--blok-database-calendar-event-lines, 0\) \* 24px\)/);
    expect(event).toMatch(/min-block-size:\s*40px/);
    expect(title).toMatch(/-webkit-line-clamp:\s*2/);
    expect(title).toMatch(/line-height:\s*17px/);
    expect(title).toMatch(/block-size:\s*36px/);
    expect(title).toMatch(/padding-block-start:\s*var\(--blok-space-0-5\)/);
    expect(title).toMatch(/white-space:\s*pre-wrap/);
  });

  // 78-alarm-calendar.png: a card grows from 28px to 52px with one shown property, and the date is cut, not ellipsized.
  it('gives each shown property its own 24px line, clipped at the card edge', () => {
    const event = ruleBody('[data-blok-database-calendar-event]');
    const property = ruleBody('[data-blok-database-calendar-event-property]');

    expect(event).not.toMatch(/(?:^|;)\s*height:/);
    expect(event).toMatch(/flex-wrap:\s*wrap/);
    expect(ruleBody('[data-blok-database-calendar-event-title]')).toMatch(/block-size:\s*24px/);
    expect(property).toMatch(/line-height:\s*24px/);
    expect(property).toMatch(/white-space:\s*nowrap/);
    expect(property).toMatch(/text-overflow:\s*clip/);
    // The base cell wraps (pre-wrap flex): a plain date would take two lines and spill out of the card.
    expect(ruleBody('[data-blok-database-calendar-event-property] > [data-blok-database-cell]')).toMatch(/white-space:\s*nowrap/);
    expect(ruleBody('[data-blok-database-calendar-event-property] > [data-blok-database-cell]')).toMatch(/flex-wrap:\s*nowrap/);
    // notion-spec-2 §21.9: every value row is 24 tall, so the 34 + 24n lane pitch holds, and it is cut at the card's
    // own edge (calendar-card-crop.png: "2:3" stops at the border), not 6px inside it.
    expect(property).toMatch(/block-size:\s*24px/);
    expect(property).toMatch(/align-items:\s*center/);
    expect(property).toMatch(/flex:\s*1 0 calc\(100% \+ 2 \* var\(--blok-space-1-5\)\)/);
    expect(property).toMatch(/margin-inline:\s*calc\(-1 \* var\(--blok-space-1-5\)\)/);
    expect(property).toMatch(/padding-inline:\s*var\(--blok-space-1-5\)/);
    // Links are pre-wrap elsewhere: a URL took four lines and pushed the card past the week row.
    expect(ruleBody('[data-blok-database-calendar-event-property] [data-blok-database-cell-link]')).toMatch(/white-space:\s*nowrap/);
    // findings C10: a 28px card and a 6px gap.
    expect(css).toMatch(/--blok-database-calendar-lane-pitch:\s*calc\(34px \+ var\(--blok-database-calendar-event-lines, 0\) \* 24px\)/);
  });

  // notion-spec-2 §21.9: card values look as on the board card. calendar-card.png: the Alpha and Gamma pills span 18-19 pixel rows.
  it('draws every pill on a calendar card, status included, 18 tall with 12/18 text', () => {
    const body = ruleBody('[data-blok-database-calendar-event-property] [data-blok-database-option-pill]');

    expect(body).toMatch(/height:\s*18px/);
    expect(body).toMatch(/font-size:\s*12px/);
    expect(body).toMatch(/line-height:\s*18px/);
  });

  // notion-spec-2 §21.9, calendar-card.png: a 14x14 box (x 977-991), its name starting 19px after the box's left edge, as on the board.
  it('draws a calendar card checkbox 14x14 with its name 5px after it', () => {
    expect(ruleBody('[data-blok-database-calendar-event-property] [data-blok-database-checkbox]')).toMatch(/width:\s*14px/);
    expect(ruleBody('[data-blok-database-calendar-event-property] [data-blok-database-checkbox]')).toMatch(/height:\s*14px/);
    expect(ruleBody('[data-blok-database-calendar-event-property] > [data-blok-database-cell="checkbox"]')).toMatch(/gap:\s*var\(--blok-space-1-25\)/);
  });

  // notion-spec-2 §21.9: the Button pill is 58.2x20 on a calendar card and after a timeline bar (24 on board, gallery, table).
  it('draws the Button pill 20 tall on a calendar card and a timeline bar', () => {
    expect(ruleBody('[data-blok-database-calendar-event-property] [data-blok-database-button]')).toMatch(/height:\s*20px/);
    expect(ruleBody('[data-blok-database-timeline-bar-property] [data-blok-database-button]')).toMatch(/height:\s*20px/);
  });

  // notion-spec-2 §21.9: a calendar card's relation looks as on the board (§21.7: emoji 14.4px, glyph 16px, title 12/18).
  // calendar-card-crop.png and board-relation.png: the 🏏 covers the same 16x13 pixels in both, the table's 18px one 18x15.
  it('draws a calendar card relation emoji at 14.4px and page glyph at 16px, its title 18px tall', () => {
    const icon = '[data-blok-database-calendar-event-property] [data-blok-database-relation-chip-icon]';

    expect(ruleBody(icon)).toMatch(/width:\s*16px/);
    expect(ruleBody(icon)).toMatch(/height:\s*16px/);
    expect(ruleBody(`${icon} svg`)).toMatch(/width:\s*16px/);
    expect(ruleBody(`${icon}[data-emoji]::before`)).toMatch(/font-size:\s*14\.4px/);
    expect(ruleBody(`${icon}[data-emoji]::before`)).toMatch(/line-height:\s*14\.4px/);
    expect(ruleBody('[data-blok-database-calendar-event-property] [data-blok-database-relation-chip-title]')).toMatch(/line-height:\s*18px/);
  });

  // notion-spec-2 §21.9: avatar + name as on the board card, whose avatar is 18x18 (§21.7).
  // calendar-card-crop.png reads 17-18px, board-person.png 18px, at the same threshold.
  it('draws a calendar card avatar or initial 18x18', () => {
    const avatar = ruleBody('[data-blok-database-calendar-event-property] :is([data-blok-database-person-avatar], [data-blok-database-person-initial])');

    expect(avatar).toMatch(/width:\s*18px/);
    expect(avatar).toMatch(/height:\s*18px/);
  });

  // notion-spec-2 §21.9: the file chip keeps its 200 width and the card cuts it (calendar-card.png: the chip runs to the card edge).
  it('keeps a calendar card file chip up to 200 wide, 20 tall, so the card cuts it', () => {
    const chip = ruleBody('[data-blok-database-calendar-event-property] [data-blok-database-file-chip]');

    expect(chip).toMatch(/flex:\s*none/);
    expect(chip).toMatch(/max-width:\s*200px/);
    expect(chip).toMatch(/height:\s*20px/);
    expect(chip).toMatch(/line-height:\s*20px/);
  });

  it('makes a week-range row 372px tall (findings C08)', () => {
    expect(ruleBody('[data-blok-database-calendar][data-range="week"] [data-blok-database-calendar-day]')).toMatch(/max\(372px,/);
  });

  it('starts the first card 33px below the cell top (findings C10)', () => {
    expect(css).toMatch(/--blok-database-calendar-number-row:\s*33px/);
  });

  it('holds a stamped day at its old ink, after the outside rule, so the 100ms ease-out colour change runs (notion-motion.md, Calendar)', () => {
    const outside = '[data-blok-database-calendar-day][data-outside] [data-blok-database-calendar-day-number]';
    const fromIn = '[data-blok-database-calendar-day][data-ink-from="inside"] [data-blok-database-calendar-day-number]';
    const fromOut = '[data-blok-database-calendar-day][data-ink-from="outside"] [data-blok-database-calendar-day-number]';

    expect(ruleBody('[data-blok-database-calendar-day-number]')).toMatch(/transition:\s*color 0\.1s ease-out/);
    expect(ruleBody(fromIn)).toMatch(/color:\s*var\(--blok-text\)/);
    expect(ruleBody(fromOut)).toMatch(/color:\s*var\(--blok-text-faint\)/);
    expect(css.indexOf(fromIn)).toBeGreaterThan(css.indexOf(outside));
  });

  it('draws the day "+" as a 24px white control chip with a 20px button inside (notion-motion.md, Round 24 §4 Calendar)', () => {
    const add = ruleBody('[data-blok-database-calendar-add]');

    expect(add).toMatch(/border-radius:\s*var\(--blok-radius-control\)/);
    expect(add).toMatch(/inset-block-start:\s*6px/);
    expect(add).toMatch(/inset-inline-start:\s*6px/);
    expect(add).toMatch(/inline-size:\s*24px/);
    expect(add).toMatch(/block-size:\s*24px/);
    expect(add).toMatch(/background-color:\s*var\(--blok-white-button-fill\)/);
    expect(add).toMatch(/box-shadow:\s*var\(--blok-shadow-outline-lg\)/);
    expect(ruleBody('[data-blok-database-calendar-add] svg')).toMatch(/inline-size:\s*20px/);

    const inner = ruleBody('[data-blok-database-calendar-add]::before');

    expect(inner).toMatch(/inset:\s*2px/);
    expect(inner).toMatch(/border-radius:\s*var\(--blok-radius-control-sm\)/);
  });

  // The keyboard reaches the "+" through the day's Tab stop, so it shows with the day's or its own keyboard focus.
  it('shows the day "+" while the day or the "+" has keyboard focus', () => {
    expect(ruleBody('[data-blok-database-calendar-day]:focus-visible [data-blok-database-calendar-add]')).toMatch(/opacity:\s*1/);
    expect(ruleBody('[data-blok-database-calendar-add]:focus-visible')).toMatch(/opacity:\s*1/);
  });

  it('tints only the day "+"\'s inner 20px button on hover, keeping the white chip', () => {
    const hover = ruleBody('[data-blok-database-calendar-add]:hover::before');

    expect(ruleBody('[data-blok-database-calendar-add]:hover')).not.toMatch(/background/);
    expect(hover).toMatch(/background-color:\s*var\(--blok-fill-row-hover-overlay\)/);
  });

  it('shows and hides the day "+" at once, with no fade (notion-motion.md, Round 51 D)', () => {
    expect(ruleBody('[data-blok-database-calendar-add]')).not.toMatch(/transition/);
    expect(css).not.toMatch(/\[data-blok-database-calendar-add\][^{]*\{[^}]*transition/);
  });

  it('draws ‹ and › as 24px squares (findings C12)', () => {
    const arrows = ruleBody('[data-blok-database-calendar-nav] [data-blok-database-calendar-prev]');

    expect(arrows).toMatch(/padding:\s*0/);
    expect(arrows).toMatch(/inline-size:\s*24px/);
  });

  it('insets an event 6px from each side of its cell (findings C13)', () => {
    const event = ruleBody('[data-blok-database-calendar-event]');

    expect(event).toMatch(/inset-inline-start:\s*6px/);
    expect(ruleBody('[data-blok-database-calendar-event][data-continues-before]')).toMatch(/- 6px\)/);
  });

  // notion-motion.md Round 53 §9E: the held card stays solid with its hover fill; the line is a body element in the gap, not the card's edge.
  it('keeps a held gallery card solid and draws no drop line on the card itself', () => {
    const held = ruleBody('[data-blok-database-gallery-card]:is([data-blok-database-drag-source], [data-tint-held])');

    // Same specificity as the press fill: a card still held after Escape must not darken.
    expect(css.indexOf('[data-blok-database-gallery-card]:is([data-blok-database-drag-source], [data-tint-held])')).toBeGreaterThan(css.indexOf('[data-blok-database-gallery-card]:active'));

    expect(held).toContain('background-color: hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * var(--_blok-gallery-hover-step)) / alpha)');
    expect(held).not.toContain('opacity');
    expect(css).not.toContain('[data-blok-database-gallery-card][data-drop]');
  });

  it('repeats the fit-image and compact rules on the gallery ghost, which mounts outside the view', () => {
    expect(ruleBody('[data-blok-database-ghost][data-fit-image] [data-blok-database-gallery-image]')).toContain('object-fit: contain');
    expect(ruleBody('[data-blok-database-ghost][data-card-layout="compact"] [data-blok-database-gallery-properties]')).toContain('flex-direction: row');
  });

  // notion-motion.md Round 54 §6: the moving copy keeps the hover state (buttons, 0.06 fill). The held card shows its
  // buttons only while the pointer is over it (dnd lab db-gallery-card-escape f1 and mid), as a board card does.
  it('shows the hover buttons and the drag fill on the gallery ghost, and leaves the held card\'s buttons to hover', () => {
    expect(ruleBody('[data-blok-database-ghost] > [data-blok-database-gallery-card]')).toContain('background-color: var(--_blok-card-drag-fill, hsl(from var(--blok-fill-raised) h s calc(l + var(--blok-hover-dir) * var(--blok-hover-mult) * var(--_blok-gallery-hover-step)) / alpha))');
    expect(ruleBody('[data-blok-database-ghost]:not([data-carried]) > [data-blok-database-gallery-card] [data-blok-database-card-actions]')).toContain('opacity: 1');
    expect(css).not.toContain('[data-blok-database-gallery-card][data-dragging] [data-blok-database-card-actions]');
  });

  // Notion: a drop day takes the selection plate's blue (rgba(35,131,226,0.14)), as a drop into a block does
  // (CLAUDE.md highlight rules §6). It is a drop target, not a selected state, and it is gone at the drop.
  it('paints a drop day with the selection plate colour and leaves no tint to fade after the drop', () => {
    expect(ruleBody('[data-blok-database-calendar-day][data-drop]')).toContain('background-color: var(--blok-blue-fill-selection-overlay)');
    expect(css).not.toContain('data-drop-leaving');
    expect(css).not.toContain('blok-database-calendar-drop-out');
  });

  // Notion (dnd lab, db-calendar-event-resize-edge): the grab zone runs 8px in to 2px out.
  // r8-notion.md §4: a resized event keeps its gray hover fill, rgba(84,72,49,0.08), from the press to after the release.
  it('sizes the resize zone and keeps the hover fill while resizing', () => {
    expect(ruleBody('[data-blok-database-calendar-resize]')).toContain('inline-size: 10px');
    expect(ruleBody('[data-blok-database-calendar-resize="end"]')).toContain('inset-inline-end: -2px');
    expect(ruleBody('[data-blok-database-calendar]:is([data-dragging="start"], [data-dragging="end"]) [data-blok-database-calendar-event][data-dragging]'))
      .toContain('background-color: var(--blok-calendar-item-hover-fill)');
  });

  // r8-notion.md §4: Notion sets no resize cursor on the page; the cursor is whatever lies under the pointer.
  it('keeps the default cursor while an event is resized', () => {
    expect(ruleBody('[data-blok-database-calendar][data-dragging="start"]')).toContain('cursor: default');
    expect(ruleBody('[data-blok-database-calendar][data-dragging="end"]')).toContain('cursor: default');
  });

  it('carries a "No date" row as a row on the hover fill', () => {
    const row = ruleBody('[data-blok-database-calendar-ghost="row"]');

    expect(row).toContain('background-color: var(--blok-fill-hover-overlay)');
    expect(row).toContain('opacity: 0.4');
  });

  // notion-motion.md Round 40 §3: the cursor over the day while an event is held reads `default`.
  it('keeps the default cursor while an event is moved', () => {
    expect(ruleBody('[data-blok-database-calendar][data-dragging="move"]')).toContain('cursor: default');
  });

  // research/22 §1: the picked event's overlay is the card's own 6px shape, in the gray selected token (no blue).
  it('paints a picked calendar event with the shared gray selected token', () => {
    const picked = ruleBody('[data-blok-database-row-selected]');

    expect(picked).toContain('var(--blok-fill-strong-overlay)');
    expect(ruleBody('[data-blok-database-calendar-event]')).toContain('border-radius: var(--blok-radius-control)');
  });

  // research/35 §1.4: the fill stays and a halo sits 1px inside the card. Notion's halo is blue; Blok's is the gray token.
  it('keeps a picked event\'s fill and lays the gray halo 1px inside it', () => {
    const picked = '[data-blok-database-calendar-event][data-blok-database-row-selected]';

    expect(ruleBody(picked)).toContain('background-image: none');
    expect(ruleBody(picked)).not.toContain('background-color');
    const halo = ruleBody(`${picked}::after`);

    expect(halo).toContain('inset: 1px');
    // 1px in, the halo is its own 26px box; a week-cut card squares the cut side.
    expect(halo).toContain('border-radius: var(--blok-radius-control)');
    expect(ruleBody('[data-blok-database-calendar-event][data-continues-before]::after')).toContain('border-start-start-radius: 0');
    expect(ruleBody('[data-blok-database-calendar-event][data-continues-after]::after')).toContain('border-end-end-radius: 0');
    expect(halo).toContain('pointer-events: none');
    expect(halo).toContain('background-color: var(--blok-fill-strong-overlay)');
  });

  // research/35 §1.4: rest white, hover rgba(84, 72, 49, 0.08) over the cell.
  it('hovers an event with Notion\'s stored event hover fill, white at rest', () => {
    expect(ruleBody('[data-blok-database-calendar-event]')).toContain('background-color: var(--blok-calendar-item-fill)');
    expect(ruleBody('[data-blok-database-calendar-event]:hover')).toContain('background-color: var(--blok-calendar-item-hover-fill)');
    // Measured rgba(84, 72, 49, 0.08) in light and rgb(55, 55, 55) in dark.
    expect(themed('var(--blok-calendar-item-hover-fill)').map((color) => colorByte(color)))
      .toEqual(['rgba(84, 72, 49, 0.08)', 'rgb(55, 55, 55)', 'rgb(55, 55, 55)'].map((color) => colorByte(color)));
    expect(themed('var(--blok-calendar-item-fill)')[0]).toBe('rgb(255, 255, 255)');
  });

  // research/35 §18: 16px icon, bordered with the control border (dark rgba(255, 255, 235, 0.1)), day ink.
  it('draws "Manage in Calendar" with a 16px icon and the control border', () => {
    const manage = '[data-blok-database-calendar-nav] [data-blok-database-calendar-manage-calendar]';

    expect(ruleBody(manage)).toContain('border: 1px solid var(--blok-line-overlay)');
    expect(ruleBody(`${manage} svg`)).toContain('inline-size: 16px');
    expect(ruleBody(`${manage} svg`)).toContain('block-size: 16px');
    expect(ruleBody('[data-blok-database-calendar-nav] button')).toContain('color: var(--blok-text)');
  });

  it('lets an event title shrink so its comment badge stays in the card', () => {
    const title = ruleBody('[data-blok-database-calendar-event-title]:has(+ [data-blok-database-comment-badge])');

    expect(title).toMatch(/flex:\s*0 1 auto/);
    expect(title).toMatch(/min-inline-size:\s*0/);
  });

  it('rounds only through role tokens', () => {
    const radii = [...`${galleryCss}${calendarCss}`.matchAll(/border-radius:\s*([^;]+);/g)].map((match) => match[1].trim());

    expect(radii.length).toBeGreaterThan(0);
    for (const radius of radii) {
      expect(radius).toMatch(/^(?:0|50%|var\(--blok-radius-[a-z-]+\)|var\(--blok-radius-inner, var\(--blok-radius-[a-z-]+\)\))$/);
    }
  });

  it('uses logical properties only, so RTL mirrors both layouts', () => {
    for (const block of [galleryCss, calendarCss]) {
      expect(block.length).toBeGreaterThan(500);
      expect(block).not.toMatch(/(?:^|[\s;{])(?:left|right|margin-left|margin-right|padding-left|padding-right|border-left|border-right|text-align:\s*(?:left|right))\s*[:;]/m);
    }
  });

  it('gives no ring on a plain focus, only on keyboard focus', () => {
    expect(`${galleryCss}${calendarCss}`).not.toMatch(/:focus(?![-\w])/);
    expect(ruleBody('[data-blok-database-gallery-card]:focus-visible')).toContain('var(--blok-blue-line-focus)');
    // r19 db-gallery-card-escape: Notion's card keeps the focus after Escape and shows no ring.
    expect(ruleBody('[data-blok-database-gallery-card][data-ring-held]:focus-visible')).toContain('outline: none');
    expect(ruleBody('[data-blok-database-calendar-day]:focus-visible')).toContain('var(--blok-blue-line-focus)');
  });

  // The "Manage in Calendar" icon sits in the nav too; only the arrows flip in RTL.
  it('mirrors only the previous and next arrows in RTL', () => {
    expect(ruleBody('[dir="rtl"] [data-blok-database-calendar-nav] svg')).toBe('');
    expect(ruleBody('[dir="rtl"] [data-blok-database-calendar-prev] svg')).toContain('transform: scaleX(-1)');
    expect(ruleBody('[dir="rtl"] [data-blok-database-calendar-next] svg')).toContain('transform: scaleX(-1)');
  });

  it('turns every gallery and calendar transition off for reduced motion', () => {
    expect(galleryCss).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(calendarCss).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });
});

describe('gallery drop into an empty group', () => {
  // r14 db-gallery-card-between-groups: Notion lays a square 0.14 plate over the empty row, with no line.
  it('lays the selection plate over the empty grid, square, with no outline', () => {
    const body = ruleBody('[data-blok-database-gallery-grid][data-drop="inside"]');

    expect(body).toContain('background-color: var(--blok-blue-fill-selection-overlay)');
    expect(body).toContain('border-radius: 0');
    expect(body).not.toContain('outline');
  });

  it('gives the New page tile no hover fill while a card drags', () => {
    expect(ruleBody('[data-blok-database-dragging] [data-blok-database-gallery-new]:hover')).toContain('background-color: transparent');
  });
});

/** The token's value in the media-query dark block, then the theme-attribute copy. */
const DARK_THEMES: NotionTheme[] = ['system-dark', 'dark'];

const notion = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const forcedDarkStart = notion.indexOf(':where([data-blok-theme="dark"]');
const notionBlocks: Record<string, string> = {
  'system-dark': notion.slice(notion.indexOf('@media (prefers-color-scheme: dark)'), forcedDarkStart),
  dark: notion.slice(forcedDarkStart, notion.indexOf(':where(:root[data-blok-theme="light"][data-blok-contrast="high"]')),
};

/** A `var(--blok-...)` replaced by its raw notion-colors.css value in the theme, so shadows resolve too. */
const resolveRaw = (value: string, theme: NotionTheme): string => {
  const reference = value.match(/^var\((--blok-[\w-]+)\)$/);

  if (reference === null) return value;

  return (notionBlocks[theme]?.match(new RegExp(`${reference[1]}:\\s*([^;]+);`))?.[1] ?? value).trim();
};

/** Notion stores 8-digit hex, so alpha is compared as its byte. */
const colorByte = (color: string): string => {
  const rgba = normalizeColor(color).match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);

  return rgba === null ? color : `${rgba[1]}, ${rgba[2]}, ${rgba[3]}, ${Math.round(Number(rgba[4] ?? 1) * 255)}`;
};

/** A color or shadow, layer by layer: alpha byte, then four lengths with a missing spread as 0. */
const canonical = (value: string): string =>
  value.split(/,(?![^(]*\))/).map((layer) => {
    const color = layer.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}\b/i)?.[0] ?? '';
    const lengths = layer.replace(color, '').trim().split(/\s+/).filter(Boolean).map((length) => length.replace(/px$/, ''));

    while (lengths.length > 0 && lengths.length < 4) lengths.push('0');

    return [colorByte(color), ...lengths].join(' ');
  }).join(', ');

describe('gallery and calendar in dark (research/21 §1g, §1h)', () => {
  /** A rule's `prop` reads `var(token)`, and the token paints `value` in both dark blocks. */
  it.each([
    // Notion measured rgba(25, 25, 25, 0.08) 0 2px 4px, rgba(255, 255, 243, 0.082) 0 0 0 1px (research/21 §1g); no token holds it — see the token audit lab.
    ['[data-blok-database-gallery-card]', 'box-shadow', '--blok-shadow-base-sm', '#19191914 0 2px 4px'],
    // Notion measured transparent (research/21 §1g); no token holds it — see the token audit lab.
    ['[data-blok-database-gallery-preview]', 'border-block-end', '--blok-line-soft-overlay', '#fffff315'],
    ['[data-blok-database-calendar-event]', 'background-color', '--blok-calendar-item-fill', 'rgb(47, 47, 47)'],
    // notion-motion.md Round 76 §7 (r76-b-calendar-dayplus.raw): Notion's dark day "+" is rgb(37, 37, 37), darker than an event.
    ['[data-blok-database-calendar-add]', 'background-color', '--blok-white-button-fill', 'rgb(37, 37, 37)'],
    ['[data-blok-database-gallery-card]', 'background-color', '--blok-board-item-default-fill', 'rgba(255, 255, 255, 0.055)'],
    ['[data-blok-database-calendar-day]', 'border-block-end', '--blok-line', 'rgb(56, 56, 54)'],
    ['[data-blok-database-calendar-day][data-weekend]', 'background-color', '--blok-fill-soft', 'rgb(32, 32, 32)'],
    ['[data-blok-database-calendar-nav] [data-blok-database-calendar-prev]', 'color', '--blok-icon-soft', 'rgb(173, 169, 163)'],
    ['[data-blok-database-gallery-preview]', 'background-color', '--blok-fill-soft-overlay', 'rgba(252, 252, 252, 0.03)'],
    ['[data-blok-database-calendar-event]', 'box-shadow', '--blok-shadow-outline-sm', 'rgb(56, 56, 54) 0 0 0 1px, rgba(25, 25, 25, 0.08) 0 2px 4px'],
  ])('%s %s reads %s, %s in both dark blocks', (selector, prop, token, value) => {
    expect(ruleBody(selector)).toMatch(new RegExp(`${prop}:[^;]*var\\(${token}\\)`));
    // `transparent` is no rgb(), so it compares as a clear color.
    const expected = canonical(value === 'transparent' ? 'rgba(0, 0, 0, 0)' : value);
    const painted = DARK_THEMES.map((theme) => canonical(resolveRaw(`var(${token})`, theme)).replace(/^\d+, \d+, \d+, 0$/, '0, 0, 0, 0'));

    expect(painted).toEqual([expected, expected]);
  });

  // Notion's rgb(125, 122, 117) fails AA in dark; the muted day ink must pass on the dark page.
  it('keeps a muted day number at AA in dark', () => {
    expect(ruleBody('[data-blok-database-calendar-day][data-outside] [data-blok-database-calendar-day-number]')).toContain('color: var(--blok-text-faint)');
    const luminance = (color: string): number => {
      const [r, g, b] = (color.match(/\d+/g) ?? []).slice(0, 3).map((c) => Number(c) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));

      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };

    DARK_THEMES.forEach((theme) => {
      const ink = luminance(resolveColor('var(--blok-text-faint)', theme));
      const page = luminance(resolveColor('var(--blok-fill-page)', theme));

      expect((ink + 0.05) / (page + 0.05)).toBeGreaterThanOrEqual(4.5);
    });
  });

  // Divergence: Notion's dark today digit computes black on red (its white var does not resolve). Blok keeps it white.
  // Notion paints the digit --c-whi, which is black in dark (token-usage-lab database/rows.json, "today number text").
  it('paints the today digit in Notion\'s white token, black on red in dark', () => {
    const today = ruleBody('[data-blok-database-calendar-day][data-today] [data-blok-database-calendar-day-number]');
    const ink = today.match(/(?:^|;)\s*color:\s*([^;]+)/)?.[1].trim() ?? '';

    expect(today).toContain('background-color: var(--blok-red-fill-accent)');
    expect(ink).toBe('var(--blok-white)');
    expect(DARK_THEMES.map((theme) => resolveColor(ink, theme))).toEqual(['rgb(0, 0, 0)', 'rgb(0, 0, 0)']);
    expect(DARK_THEMES.map((theme) => resolveColor('var(--blok-red-fill-accent)', theme))).toEqual(['rgb(229, 100, 88)', 'rgb(229, 100, 88)']);
  });

  it('notion-spec-2 §19.17: a card file chip is 20 tall, at most 200 wide, text 12/20 cut with "…", in a 28px row with 4px padding', () => {
    const chip = ruleBody('[data-blok-database-gallery-property] [data-blok-database-file-chip]');

    expect(chip).toMatch(/height:\s*20px/);
    expect(chip).toMatch(/line-height:\s*20px/);
    expect(chip).toMatch(/max-width:\s*200px/);
    expect(ruleBody('[data-blok-database-gallery-property] [data-blok-database-file-chip] > [data-blok-database-cell-link]')).toMatch(/text-overflow:\s*ellipsis/);
    expect(ruleBody('[data-blok-database-gallery-property]:has(> [data-blok-database-cell="files"])')).toMatch(/padding:\s*var\(--blok-space-1\)/);
  });
});

// notion-motion.md Round 32 §3 Calendar (r32-b-calendar-geom.raw): the weekday row is at y 349.2 and 24 tall, the digits at 378.2.
// A day number is its text, right-aligned 10px in ("2" ends at 726.4); only today's is a 24px circle, 4px in (1202–1226).
describe('calendar day digits and weekday row (Round 32)', () => {
  it('sets the weekday row 2px lower with 24px cells over its 1px line', () => {
    const body = ruleBody('[data-blok-database-calendar-weekdays]');

    expect(body).toContain('min-height: 25px');
    expect(body).toContain('margin-block-start: var(--blok-space-0-5)');
  });

  // notion-motion.md Round 79 §5 "Calendar": the left line starts at the grid top (y 374), under the weekday row's line.
  it('runs the left line down the weeks only, with the weekday row kept on their columns', () => {
    expect(ruleBody('[data-blok-database-calendar-grid]')).not.toContain('border-inline-start');
    expect(ruleBody('[data-blok-database-calendar-week]')).toContain('border-inline-start: 1px solid var(--blok-line)');
    expect(ruleBody('[data-blok-database-calendar-weekdays]')).toContain('margin-inline-start: var(--blok-border-width-hairline)');
  });

  it('sizes a day number to its text, and only today to a 24px circle 4px in', () => {
    const number = ruleBody('[data-blok-database-calendar-day-number]');
    const today = ruleBody('[data-blok-database-calendar-day][data-today] [data-blok-database-calendar-day-number]');

    expect(number).not.toContain('min-inline-size');
    expect(number).not.toContain('padding-inline');
    expect(number).toContain('inset-inline-end: 10px');
    expect(today).toContain('min-inline-size: 24px');
    expect(today).toContain('padding-inline: var(--blok-space-1)');
    expect(today).toContain('inset-inline-end: 4px');
  });
});

describe('content inset (side-by-side-4 #2)', () => {
  const lead = 'calc(max(0px, calc((100% - var(--blok-content-max-width, var(--max-width-content))) * var(--_blok-database-lead, 0.5))) + var(--blok-frame-inset))';
  const trail = 'calc(max(0px, calc((100% - var(--blok-content-max-width, var(--max-width-content))) * var(--_blok-database-trail, 0.5))) + var(--blok-frame-inset) + var(--_blok-database-end, var(--blok-space-1)))';

  // notion-motion.md Round 41 Part B Gallery: in a page-wide editor Notion's grid is the 692 text column (2 cards of 338).
  it('keeps gallery cards in the text column, like the toolbar', () => {
    const body = ruleBody('[data-blok-database-gallery]');

    expect(body).toContain(`padding-inline-start: ${lead}`);
    expect(body).toContain(`padding-inline-end: ${trail}`);
  });

  // notion-motion.md Round 41 Part B Calendar (r41-n-empty-cal.png): the grid spans x 539-1230.5 and ‹ Today › ends at the column.
  it('keeps the calendar grid and its nav in the text column, like the toolbar', () => {
    const body = ruleBody('[data-blok-database-calendar]');

    expect(body).toContain(`padding-inline-start: ${lead}`);
    expect(body).toContain(`padding-inline-end: ${trail}`);
  });
});

// notion-motion.md "Round 45 other views sweep", gaps 3, 7 and 8.
describe('Round 45 gallery, calendar and settings panel', () => {
  // r45-n-gallery.raw: card 893,522; the body text box 907,536 (+14) holds 2px padding, so the text starts +16 in and its 18px line +16 down.
  it('insets a gallery page-content preview 16px and inks it dark at 80%', () => {
    const body = ruleBody('[data-blok-database-gallery-preview][data-preview="content"]');

    expect(body).toMatch(/padding:\s*var\(--blok-space-4\) var\(--blok-space-4\) 0/);
    expect(body).toMatch(/color:\s*color-mix\(in srgb, var\(--blok-text\) 80%, transparent\)/);
  });

  // r45-n-cal.raw: a week with 5 events on one day is 204 tall (322.2 → 526.2), the last pill ends at 519.2: 7 under it, border included.
  it('ends a grown calendar day 7px under its last card', () => {
    const tail = /var\(--blok-database-calendar-lane-pitch\) \+ 1px\)\)/;

    expect(ruleBody('[data-blok-database-calendar-day]')).toMatch(tail);
    expect(css).toMatch(/@container blok-calendar \(min-width: 960px\)\s*\{\s*\[data-blok-database-calendar-day\]\s*\{[^}]*\+ 1px\)\)/);
    expect(ruleBody('[data-blok-database-calendar][data-range="week"] [data-blok-database-calendar-day]')).toMatch(tail);
  });

  // r45-n-cal.raw: a one-day card is 86.7 wide in a 98.7 cell (its 1px end border included), 6 from each side.
  it('sizes a one-day card to the cell\'s border box less 12px', () => {
    expect(ruleBody('[data-blok-database-calendar-event]')).toMatch(/inline-size:\s*calc\(var\(--blok-database-calendar-span, 1\) \* \(100% \+ 1px\) - 12px\)/);
  });

  // r45-n-gallery-layout.raw: the Layout panel is 573.6 tall in a 717 window; layout tile labels 11px; "Card layout" 12px 500.
  it('caps a database panel at 80% of the window', () => {
    expect(ruleBody('[data-blok-database-panel]')).toMatch(/max-height:\s*80vh/);
  });

  it('sets layout tile labels at 11px and the "Card layout" label at 500', () => {
    expect(ruleBody('[data-blok-database-layout-tile]')).toMatch(/font-size:\s*11px/);
    expect(ruleBody('[data-blok-database-card-layout-label]')).toMatch(/font-weight:\s*500/);
  });

  // notion-motion.md Round 89 §1 #8 (r89-n-layout.raw, r89-n-layout-boxes.raw): tiles 56.5 tall, pad 6, glyph at +10,
  // label text at +35.5, top-aligned, r6, a 1px inset ring; the first tile 54 below the page top.
  it('draws Layout tiles like Notion\'s: top-aligned, pad 6, r6, an inset ring', () => {
    const tile = ruleBody('[data-blok-database-layout-tile]');

    expect(tile).toMatch(/justify-content:\s*flex-start/);
    expect(tile).toMatch(/block-size:\s*56\.5px/);
    expect(tile).toMatch(/padding:\s*var\(--blok-space-1-5\)/);
    expect(tile).toMatch(/line-height:\s*16\.5px/);
    expect(tile).toMatch(/border-radius:\s*var\(--blok-radius-control\)/);
    expect(tile).toMatch(/border:\s*none/);
    expect(tile).toMatch(/box-shadow:\s*var\(--blok-line\) 0 0 0 1px inset/);
    expect(ruleBody('[data-blok-database-layout-tile-glyph]')).toMatch(/margin-block-start:\s*var\(--blok-space-1\)/);
    expect(ruleBody('[data-blok-database-layout-tiles]')).toMatch(/margin-block-start:\s*var\(--blok-space-2-75\)/);
  });

  // notion-motion.md Round 105 §1 #5 (r105-n-layout-cal-page.raw): the first row 12 under the tiles.
  // Menu geometry: the last row sits 4 above the bottom, the panel's own padding, so the page adds none.
  it('leaves 12 under the Layout tiles and only the panel\'s 4 under the last row', () => {
    expect(ruleBody('[data-blok-database-layout-tiles]')).toMatch(/padding:\s*var\(--blok-space-1\) var\(--blok-space-2\) var\(--blok-space-3\)/);
    expect(ruleBody('[data-blok-database-panel][data-blok-database-panel-page="layout"]')).toBe('');
  });

  // Round 90 §1 #8: light ring rgb(230,229,227) (r89-n-layout.raw); dark rgb(56,56,54) already matched Blok's ring.
  it('rings Layout tiles with Notion\'s light ring and keeps the dark one', () => {
    expect(ruleBody('[data-blok-database-layout-tile]')).toContain('box-shadow: var(--blok-line) 0 0 0 1px inset');
    expect(themed('var(--blok-line)')).toEqual(['rgb(230, 229, 227)', 'rgb(56, 56, 54)', 'rgb(56, 56, 54)']);
  });

  // Round 90 §2 (r90-n-dark-layout.raw): label text at + 35.5, Blok + 35. §3: hover is `background 0.02s ease-in`.
  it('sets the Layout label half a pixel lower and fades the hover fill in 0.02s', () => {
    expect(ruleBody('[data-blok-database-layout-tile]')).toMatch(/transition:\s*background 0\.02s ease-in/);
    expect(ruleBody('[data-blok-database-layout-tile-glyph] + span')).toMatch(/top:\s*0\.5px/);
  });
});

// notion-motion.md Round 81 §2 "Gallery card tools" (r81-n-gallery-cardtools.raw): Notion's buttons are r0 in an r4 group
// that clips them. Blok rounds only the group's outer corners, so a focus ring is not clipped.
describe('gallery card tools (Round 81)', () => {
  const TOOLS = '[data-blok-database-gallery-card] [data-blok-database-card-actions]';

  it('squares the inner corners of the two tool buttons', () => {
    expect(ruleBody(`${TOOLS} > button`)).toMatch(/border-radius:\s*0/);
  });

  it('keeps the group\'s 4px radius on its outer corners', () => {
    expect(ruleBody(`${TOOLS} > button:first-child`)).toMatch(/border-start-start-radius:\s*inherit;\s*border-end-start-radius:\s*inherit/);
    expect(ruleBody(`${TOOLS} > button:last-child`)).toMatch(/border-start-end-radius:\s*inherit;\s*border-end-end-radius:\s*inherit/);
  });
});

// notion-motion.md "Round 60 re-reads" §1 and §5.
describe('Round 60 small look gaps', () => {
  it('sizes the gallery card tool glyphs 16px, like Notion (818 / 847, y 333.2)', () => {
    const body = ruleBody('[data-blok-database-gallery-card] [data-blok-database-card-actions] svg');

    expect(body).toMatch(/inline-size:\s*16px/);
    expect(body).toMatch(/block-size:\s*16px/);
  });

  it('puts no gap between ‹, Today and ›, and keeps Manage in Calendar 8px off ‹', () => {
    expect(ruleBody('[data-blok-database-calendar-nav]')).not.toMatch(/gap/);
    expect(ruleBody('[data-blok-database-calendar-nav] [data-blok-database-calendar-manage-calendar]')).toMatch(/margin-inline-end:\s*var\(--blok-space-2\)/);
    expect(ruleBody('[data-blok-database-timeline-toolbar] [data-blok-database-timeline-manage-calendar]')).not.toMatch(/margin-inline-end/);
  });

  it('fills the cover group divider rgb(240, 239, 237)', () => {
    expect(ruleBody('[data-blok-database-drawer-cover-controls] > button:not(:first-child)::before')).toContain('background: var(--blok-line-soft)');
    expect(resolveColor('var(--blok-line-soft)', 'light')).toBe('rgb(240, 239, 237)');
  });
});
