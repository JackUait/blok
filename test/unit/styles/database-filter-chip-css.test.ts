/**
 * The filter rule popover's header buttons. jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveColor } from './helpers/notion-color';

const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
const database = strip(readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8'));

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every declaration of `name` in top-level rules whose selector list holds exactly `selector`. */
const declared = (selector: string, name: string): string[] =>
  [...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .flatMap((rule) => [...rule[2].matchAll(new RegExp(`(?:^|[;\\s])${escape(name)} ?: ?([^;]+);`, 'g'))].map((m) => m[1].trim()));

describe('filter rule popover header', () => {
  // notion-motion.md Round 18 §2, r18-filter-one.raw: the "contains" button is 69.3×18, the ⋯ 20×20.
  it('makes the operator button 18px tall and keeps the ⋯ button at 20px', () => {
    expect(declared('[data-blok-database-chip-operator]', 'height').at(-1)).toBe('18px');
    expect(declared('[data-blok-database-chip-more]', 'height').at(-1)).toBe('20px');
  });
});

// notion-motion.md Round 20 §1 (r20-st-rows.raw): group rows 14px 500 in the group's ink, options 8px further in.
describe('status filter rows', () => {
  it('draws a group row in weight 500 and its group colour, at AA', () => {
    expect(declared('[data-blok-database-filter-status-group]', 'font-weight')).toEqual(['500']);
    expect(declared('[data-blok-database-filter-status-group][data-color="green"]', 'color')).toEqual(['var(--blok-green-text)']);
    expect(declared('[data-blok-database-filter-status-group][data-color="gray"]', 'color')).toEqual(['var(--blok-gray-text-main)']);
  });

  // notion-motion.md Round 38 §1 (r38-pm-chips.raw) and Round 20 §1: 260×244, rows from +30 with a pitch of 29.
  it('starts the rows 30 down and spaces them 29 apart', () => {
    expect(declared('[data-blok-database-chip-header] + [data-blok-database-filter-status-group]', 'margin-block-start')).toEqual(['calc(-1 * var(--blok-space-0-25))']);
    expect(declared(':is([data-blok-database-filter-status-group], [data-blok-database-filter-status-option]) + :is([data-blok-database-filter-status-group], [data-blok-database-filter-status-option])', 'margin-block-start')).toEqual(['var(--blok-space-0-25)']);
  });

  it('sets an option row 8px in from its group', () => {
    expect(declared('[data-blok-database-filter-status-option]', 'padding-inline-start')).toEqual(['var(--blok-space-4)']);
  });
});

describe('advanced filter popover', () => {
  // Without it the box keeps its open-time width: it clips a rule that a new operator widened,
  // a page with a menu width table width, and a view settings page with its own width.
  it('lets the popover box follow a panel sized to its rows, its menu table width or its page', () => {
    const box = "[data-blok-popover-custom-class~='blok-database-panel'] [data-blok-popover-container]:has([data-blok-database-panel]:is([data-fit-content], [data-blok-database-panel-menu], [data-page-width]))";

    expect(declared(box, 'inline-size')).toEqual(['max-content']);
    expect(declared(box, 'min-inline-size')).toEqual(['0']);
  });

  // r18-adv-open.raw: every rule's property button starts 76 from the popover's left, so the And/Or button is a 60 column too.
  it('gives the And/Or button the same 60px column as "Where"', () => {
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-panel-row]:not([data-blok-database-filter-rule-button])', 'flex')).toEqual(['0 0 60px']);
  });

  // r19-adv-andor.raw and Round 20 §2 (r20-g-inner2-parts.raw): the property, operator and value buttons are 14px 500, placeholder included.
  it('sets every rule button in weight 500', () => {
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-filter-rule-button]', 'font-weight')).toEqual(['500']);
  });

  // notion-motion.md Round 20 §2: an empty value reads in secondary ink. AA rule: Blok's token, not Notion's lighter rgb(125,122,117).
  it('paints an empty rule value in secondary ink', () => {
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-filter-rule-button][data-blok-database-filter-placeholder]', 'color')).toEqual(['var(--blok-text-soft)']);
  });

  // notion-motion.md Round 19 §1 (r19-adv-group.raw): no border, fill rgba(66,35,3,0.03), radius 6, padding 8px 8px 0, gap 8.
  it('draws a filter group as a borderless faint box', () => {
    const group = '[data-blok-database-filter-group]';

    expect(declared(group, 'border')).toEqual(['none']);
    expect(declared(group, 'background-color')).toEqual(['var(--blok-fill-soft-overlay)']);
    // A 120px box takes the large corner.
    expect(declared(group, 'border-radius')).toEqual(['var(--blok-radius-control-lg)']);
    expect(declared(group, 'padding')).toEqual(['var(--blok-space-2) var(--blok-space-2) var(--blok-space-1)']);
    expect(declared(group, 'gap')).toEqual(['var(--blok-space-2)']);
  });

  // notion-motion.md Round 83 §5 (r83-n-af-group-box.raw): border 0, a 1px ring rgba(42,28,0,0.07) drawn as a shadow.
  it('rings a filter group box with a 1px shadow, not a border', () => {
    expect(declared('[data-blok-database-filter-group]', 'box-shadow')).toEqual(['0 0 0 1px var(--blok-line-soft-overlay)']);
  });

  // notion-motion.md Round 83 §5 (r83-n-af-one.raw) and Round 25 §3 (r25-addrule-btn.raw): the plus is 20×20 at +8.
  it('draws the Add filter rule plus at 20px', () => {
    const svg = '[data-blok-database-filter-add-rule] > [data-blok-database-panel-icon] svg';

    expect(declared(svg, 'width')).toEqual(['20px']);
    expect(declared(svg, 'height')).toEqual(['20px']);
  });

  // r18-adv-addrule.raw, r19-adv-groupmore.raw, r19-adv-andor.raw: a flyout row with a hint line is 45 tall.
  it('makes a flyout row with a hint 45px tall', () => {
    expect(declared('[data-blok-database-panel-page="sort-flyout"] > [data-blok-database-panel-row]:has(> [data-blok-database-panel-text])', 'min-height')).toEqual(['45px']);
  });

  // notion-motion.md Round 23 §2 (r23-adv-btns.raw): gaps 4 after the property, 8 between the rest, 16 before ⋯.
  it('spaces a rule\'s buttons 4, then 8, then 16 before the ⋯', () => {
    expect(declared('[data-blok-database-filter-rule]', 'gap')).toEqual(['var(--blok-space-2)']);
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-filter-rule-side]', 'margin-inline-start')).toEqual(['calc(-1 * var(--blok-space-1))']);
    // r36-filter-adv1.raw: the value field also ends 16 before the ⋯. An empty item before the ⋯ adds the second 8.
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-filter-rule-button] + [data-blok-database-filter-rule-more]', 'margin-inline-start')).toEqual([]);
    expect(declared('[data-blok-database-filter-rule]::after', 'content')).toEqual(["''"]);
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-filter-rule-more]', 'order')).toEqual(['1']);
  });

  // notion-motion.md R83 §5 (r83-n-af-one.raw, r83-n-af-group.raw): the rule and group ⋯ draw a 20 svg, 6 in from the 32 button.
  it('draws the rule and group ⋯ glyphs at 20px', () => {
    for (const more of ['[data-blok-database-filter-rule-more] svg', '[data-blok-database-filter-group-more] svg']) {
      expect(declared(more, 'width')).toEqual(['20px']);
      expect(declared(more, 'height')).toEqual(['20px']);
    }
  });

  // notion-motion.md Round 23 §2 (r23-adv-btns.raw): "Select a date" is a fixed 165, its text left and its chevron right.
  it('makes the Select a date button 165 wide', () => {
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-filter-rule-day]', 'width')).toEqual(['165px']);
  });

  // notion-motion.md Round 22 §2 (r22-adv-cal.raw): the last day row ends 22 above the "Select a date" flyout's bottom.
  it('leaves room under the calendar in a rule\'s day flyout', () => {
    expect(declared('[data-blok-database-chip-date-rule] + [data-blok-database-chip-month]', 'padding-block-end')).toEqual(['var(--blok-space-4)']);
  });

  // r19-adv-groupmore.raw: with a group present the outer Value field grew 164 → 215.5, so every ⋯ shares one column.
  it('lets a rule\'s value field grow so the ⋯ buttons line up', () => {
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-filter-rule-value]', 'flex')).toEqual(['1 0 auto']);
  });

  // notion-motion.md Round 36 §2 (r36-filter-adv1.raw): the value field is 170, its text 164 at +6, nothing after.
  it('makes an empty value field 170 wide', () => {
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-filter-rule-value]', 'padding-inline')).toEqual(['var(--blok-space-1-5) 0']);
  });

  // Round 36 §2 (r36-filter-group.raw) and Round 19 §1 (r19-adv-group.raw): with a group, the outer property button
  // grows to 120 and the rest of the room splits evenly between the value field and the space before the ⋯.
  it('grows the outer property button to 120 and splits the rest between the value and the ⋯ gap', () => {
    const property = '[data-blok-database-filter-rule] > [data-blok-database-filter-rule-button]:nth-child(2)';

    expect(declared(property, 'flex-grow')).toEqual(['1']);
    expect(declared(property, 'max-width')).toEqual(['120px']);
    // A longer name keeps its width: min-width wins over max-width.
    expect(declared(property, 'min-width')).toEqual(['max-content']);
    expect(declared('[data-blok-database-filter-rule]::after', 'flex')).toEqual(['1 0 0']);
  });

  // r36-filter-group.raw: the box is at +77 and 89 down, 9 before its ⋯, and the popover 247 tall: 1px all round.
  it('sets a filter group box 1px in from its line', () => {
    expect(declared('[data-blok-database-filter-group]', 'margin')).toEqual(['var(--blok-space-0-25)']);
  });

  // r36-filter-group.raw, r19-adv-group2.raw: the group's "+ Add filter rule" is 4 under its last rule and 4 in from the box.
  it('tucks a group\'s Add filter rule 4 under its last rule and 4 in from the box', () => {
    expect(declared('[data-blok-database-filter-group] > [data-blok-database-filter-add-rule]', 'margin')).toEqual(['calc(-1 * var(--blok-space-1)) calc(-1 * var(--blok-space-1)) 0']);
    // A panel row's 100% would keep it 8 short of the box's width.
    expect(declared('[data-blok-database-filter-group] > [data-blok-database-filter-add-rule]', 'width')).toEqual(['auto']);
  });

  // notion-motion.md Round 36 §2: "And ⌄" is 61 wide at +7, so it must not widen its 60 column and push the property to +77.
  it('lets And overhang its 60 column on the left', () => {
    expect(declared('[data-blok-database-filter-conjunction-cell]', 'min-width')).toEqual(['0']);
  });
});

// notion-motion.md Round 36 §2 (r36-filter1.raw): one rule from a chip is 220×71. The head and the 20×20 ⋯ are both
// 8 down, the ⋯ 12 from the right edge, the value field at (12,35).
describe('filter chip popover head', () => {
  it('sets the head 8 down and the field 35 down', () => {
    expect(declared('[data-blok-database-chip-header]', 'padding')).toEqual(['var(--blok-space-1) var(--blok-space-1) var(--blok-space-0-75)']);
    expect(declared('[data-blok-database-chip-header]:not([data-blok-database-color-rule-header])', 'align-items')).toEqual(['flex-start']);
  });

  it('makes the ⋯ 20 wide and 12 from the edge', () => {
    // The later rule wins over the 4px shared with the operator button.
    expect(declared('[data-blok-database-chip-more]', 'padding-inline').at(-1)).toBe('var(--blok-space-0-5)');
    expect(declared('[data-blok-database-chip-more]', 'margin-inline-end')).toEqual(['var(--blok-space-1)']);
  });
});

// notion-motion.md Round 24 §2 (r24-chev-path.raw): Notion's chip and rule chevron is an 8.64×4.86 glyph in an 8.6×14 box,
// arms about 1.1px. Blok draws its shared stroked chevron (ink 9.25×5.25 units on a 20-unit canvas) at 20px.
// The box stays 8.6×14 and the drawing overflows it evenly.
describe('database chip chevron', () => {
  it('sits in an 8.6×14 box with its drawing centred', () => {
    expect(declared('[data-blok-database-chip-chevron]', 'width')).toEqual(['8.6px']);
    expect(declared('[data-blok-database-chip-chevron]', 'height')).toEqual(['14px']);
    expect(declared('[data-blok-database-chip-chevron]', 'justify-content')).toEqual(['center']);
    expect(declared('[data-blok-database-chip-chevron]', 'align-items')).toEqual(['center']);
  });

  it('draws the shared chevron at 20px', () => {
    expect(declared('[data-blok-database-chip-chevron] svg', 'width')).toEqual(['20px']);
    expect(declared('[data-blok-database-chip-chevron] svg', 'height')).toEqual(['20px']);
    expect(declared('[data-blok-database-chip-chevron] svg', 'flex')).toEqual(['none']);
    // A chip's [&_svg]:max-h-full would squash it back to the 14px box.
    expect(declared('[data-blok-database-chip-chevron] svg', 'max-height')).toEqual(['none']);
  });

  // Round 24 §2: a chip is padded 0 8 with a 6px gap.
  it('pads a filter chip 0 8px with a 6px gap', () => {
    expect(declared('[data-blok-database-filter-pill]', 'padding-inline')).toEqual(['var(--blok-space-2)']);
    expect(declared('[data-blok-database-filter-pill]', 'gap')).toEqual(['var(--blok-space-1-5)']);
  });

  // Round 24 §2: on a rule button the chevron is rgb(173,169,163) under rgb(44,44,43) text. It is aria-hidden beside its
  // label, so the lighter icon tone (the gutter icon token) is used, not the AA text ink.
  it('paints a rule button chevron in the light icon tone', () => {
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-filter-rule-button] > [data-blok-database-chip-chevron]', 'color'))
      .toEqual(['var(--blok-icon-faint)']);
  });
});

// notion-motion.md Round 25 §3 (r25-sortbtns.raw, r25-andor-btn.raw, r25-or-btn.raw, r25-addrule-btn.raw).
describe('sort and rule control chevrons', () => {
  it('paints the sort row chevrons in the light icon tone', () => {
    expect(declared('[data-blok-database-sort-row] > [data-blok-database-panel-row] > [data-blok-database-chip-chevron]', 'color'))
      .toEqual(['var(--blok-icon-faint)']);
  });

  it('gives And/Or an 8px gap, its own width and the light chevron', () => {
    expect(declared('[data-blok-database-filter-conjunction]', 'gap')).toEqual(['var(--blok-space-2)']);
    expect(declared('[data-blok-database-filter-conjunction] > [data-blok-database-chip-chevron]', 'color'))
      .toEqual(['var(--blok-icon-faint)']);
    expect(database).not.toContain('min-width: 61px');
  });

  // "Where" text, And and Or all end 8 before the property button.
  it('ends "Where" and And/Or at the column end', () => {
    expect(declared('[data-blok-database-filter-conjunction-cell]', 'flex')).toEqual(['0 0 60px']);
    expect(declared('[data-blok-database-filter-conjunction-cell]', 'justify-content')).toEqual(['flex-end']);
    expect(declared('[data-blok-database-filter-where]', 'text-align')).toEqual(['end']);
    // A third rule's plain "And" keeps its place: Notion's is unread.
    expect(declared('[data-blok-database-filter-rule] > [data-blok-database-panel-note]', 'text-align')).toEqual([]);
  });

  // notion-motion.md Round 83 §5 (r83-n-af-one.raw): "Where" is 14/400 in the dark ink 44,44,43.
  it('writes "Where" in 14px dark ink', () => {
    expect(declared('[data-blok-database-filter-where]', 'font-size')).toEqual(['14px']);
    expect(declared('[data-blok-database-filter-where]', 'color')).toEqual(['var(--blok-text)']);
  });

  // Text 125,122,117 fails AA (4.27:1), so it takes Blok's AA step of that ink.
  it('draws Add filter rule with a 14px chevron box 6 after its text', () => {
    const chevron = '[data-blok-database-filter-add-rule] > [data-blok-database-chip-chevron]';

    expect(declared(chevron, 'width')).toEqual(['14px']);
    expect(declared(chevron, 'height')).toEqual(['14px']);
    expect(declared(chevron, 'color')).toEqual(['var(--blok-icon-soft)']);
    expect(declared(chevron, 'margin-inline-start')).toEqual(['calc(-1 * var(--blok-space-0-5))']);
    expect(declared('[data-blok-database-filter-add-rule]', 'color')).toEqual(['var(--blok-text-soft)']);
    // The label stops at its text, so the chevron follows it rather than the row's end.
    expect(declared('[data-blok-database-filter-add-rule] > [data-blok-database-panel-label]', 'flex')).toEqual(['0 1 auto']);
  });

  // r25-sortbtns.raw: arrowStraightUpFillSmall is 8×14. Its ink is unread, so Blok's arrow keeps its drawing.
  it('puts the one-sort arrow in an 8×14 box', () => {
    const glyph = '[data-blok-database-filter-pill][data-blok-database-sort-arrow] > [data-blok-database-chip-glyph]';

    expect(declared(glyph, 'width')).toEqual(['8px']);
    expect(declared(glyph, 'height')).toEqual(['14px']);
  });

  // notion-motion.md Round 39 §1: "2 sorts" 94 wide, "1 rule" 83.8. r35-sort2.raw: arrowUpDownSmall is 12.7×16;
  // r26-pm-modal.raw: filterSmall is 12.6×16. Each sits 8 in and 6 before the text, as a 16 glyph does.
  it('puts the sort-count and rule-count glyphs in Notion\'s narrow boxes', () => {
    expect(declared('[data-blok-database-chip-glyph="sort"]', 'width')).toEqual(['12.7px']);
    expect(declared('[data-blok-database-chip-glyph="filter"]', 'width')).toEqual(['12.6px']);
    // The 16px drawing overflows the box evenly, so its ink stays centred.
    expect(declared(':is([data-blok-database-chip-glyph="sort"], [data-blok-database-chip-glyph="filter"])', 'justify-content')).toEqual(['center']);
    expect(declared(':is([data-blok-database-chip-glyph="sort"], [data-blok-database-chip-glyph="filter"]) svg', 'max-width')).toEqual(['none']);
  });
});

// notion-motion.md Round 32 §3 Filter chip (r32-b-filterchip.raw, r32-b-filterchip.png): options at a 29px pitch
// (28px rows), each with a 14×14 checkbox 12px into the row (x 555) and its pill 10px after the box (x 579).
describe('select filter option rows', () => {
  const options = '[data-blok-database-chip-options]';
  const box = `${options} [data-blok-database-checkbox]`;

  // notion-motion.md Round 33 §2 (r33-filter-multi-rest.raw, r33-filter-select-rest.raw): the field is 236 wide at x+12,
  // and the first option starts at y+77, 16 under the field. The panel's own 4px padding makes the rest.
  it('sets the field 12px in and the options 16px under it', () => {
    expect(declared('[data-blok-database-chip-tokens]', 'margin-inline')).toEqual(['var(--blok-space-2)']);
    expect(declared('[data-blok-database-chip-tokens]', 'margin-block-end')).toEqual(['var(--blok-space-4)']);
  });

  it('stacks the options 1px apart', () => {
    expect(declared(options, 'gap')).toEqual(['var(--blok-space-0-25)']);
  });

  it('draws a 14px checkbox 12px into the row and 10px before the pill', () => {
    expect(declared(box, 'width')).toEqual(['14px']);
    expect(declared(box, 'height')).toEqual(['14px']);
    expect(declared(box, 'margin-inline')).toEqual(['var(--blok-space-1) var(--blok-space-0-5)']);
  });

  // CLAUDE.md "No blue selected states": the tick is the only mark. A ticked row keeps the unticked row's fill and ink.
  it('gives a ticked row no fill or ink of its own', () => {
    const ticked = [...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)]
      .filter((rule) => rule[1].includes('aria-checked') && /chip-options|panel-row/.test(rule[1]));

    expect(ticked.filter((rule) => /(?:^|[;\s])(?:background(?:-color)?|color) ?:/.test(rule[2])).map((rule) => rule[1])).toEqual([]);
  });
});

// notion-motion.md Round 39 §1 (r39-pm-rules.raw): "Not started" fills a 127.6 button, its chevron 110 in. Round 20 §2
// (r20-adv-st-two-parts.raw): "In progress", "Done" fill 179.4. Both fit a 6px pad each side and 6 after each token.
describe('option tokens on a rule value button', () => {
  it('puts 6px after each token', () => {
    expect(declared('[data-blok-database-filter-rule-button] [data-blok-database-option-pill]', 'margin-inline-end')).toEqual(['var(--blok-space-1-5)']);
  });
});

// notion-motion.md Round 52 §4 (r52-n-sort-chip-hover.raw, r52-n-sort-close.raw): an active chip's fill goes
// 0.094 → 0.141 on hover and while its popover is open, background-color 20ms ease-in. Blok's chip stays gray (D3),
// so the same 1.5× step is applied to the gray tint.
describe('active chip hover and open fill', () => {
  const states = '[data-blok-database-filter-pill][data-active]:is(:hover, [data-popover-open])';

  it('steps the gray fill up on hover and while open', () => {
    expect(declared(states, 'background-color')).toEqual(['rgb(from var(--blok-fill-strong-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult))))']);
  });

  it('eases the fill in over 20ms', () => {
    expect(declared('[data-blok-database-filter-pill]', 'transition')).toEqual(['background-color 20ms ease-in']);
  });
});

// notion-motion.md Round 52 §4: "+ Filter" sits at x 545 alone (chips start at 539) and 31 after a sort chip
// (Blok 25: the divider's 12 plus the bar gap). After a filter chip it is the bar gap only (Round 26/38 modal reads).
describe('"+ Filter" offset', () => {
  it('moves 6px in when it is first or follows the sort divider', () => {
    expect(declared(':is([data-blok-database-filter-add]:first-child, [data-blok-database-chip-divider] + [data-blok-database-filter-add])', 'margin-inline-start')).toEqual(['var(--blok-space-1-5)']);
    expect(declared('[data-blok-database-filter-add]', 'margin-inline-start')).toEqual([]);
  });
});

// notion-motion.md Round 52 §4 & Round 92 §1: sort, property and group lists share the sortable list model
// (startListReorder in src/styles/main.css): a passed row slides over 200ms ease via transform, not the dragged one.
const mainCss = readFileSync(resolve(__dirname, '../../../src/styles/main.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const declaredInMain = (selector: string, prop: string): string[] =>
  [...mainCss.matchAll(/(?<=^|\})\s*([^{}@]+)\{([^{}]*)\}/g)]
    .filter((match) => match[1].split(',').some((part) => part.trim() === selector))
    .flatMap((match) => [...match[2].matchAll(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'g'))])
    .map((match) => match[1].trim());

describe('sort rule drag', () => {
  it('slides a passed rule over 200ms ease, not the dragged one', () => {
    expect(declaredInMain('[data-blok-list-reorder-row]', 'transition').at(0)).toBe('transform 200ms ease');
    expect(declaredInMain('[data-blok-list-reorder-row][data-dragging]', 'transition').at(0)).toBe('none');
  });
});

// notion-motion.md Round 92 §1 #3, §3 (r92-n-prop-drag-down.raw, r92-n-grp-drag-down.raw): the property and group lists
// slide a passed row the same way, over ~184 ms.
describe('property and group list drag', () => {
  it('lifts the dragged row with z-index 1 and no transition', () => {
    expect(declaredInMain('[data-blok-list-reorder-row][data-dragging]', 'z-index')).toEqual(['1']);
    expect(declaredInMain('[data-blok-list-reorder-row][data-dragging]', 'position')).toEqual(['relative']);
  });

  // Round 92 §1 #4: a 16 handle glyph at +13 (y+6), the pill at +36, on rows 4 in from the panel.
  it('puts the group handle glyph at +13 and the pill at +36', () => {
    expect(declared('[data-blok-database-panel-page="group"] [data-blok-database-panel-list-item]', 'padding-inline-start')).toEqual(['var(--blok-space-2)']);
    expect(declared('[data-blok-database-panel-page="group"] [data-blok-database-panel-handle] svg', 'width')).toEqual(['16px']);
    expect(declared('[data-blok-database-panel-page="group"] [data-blok-database-group-visibility-row]', 'padding-inline-start')).toEqual(['var(--blok-space-1-5)']);
  });

  // Round 8c (motion-r8c-hidegroup.json): the handle is rgb(142,139,134), the pin's ink.
  it('inks the group handle like the pin', () => {
    expect(declared('[data-blok-database-panel-page="group"] [data-blok-database-panel-handle]', 'color')).toEqual(['var(--blok-icon-soft)']);
  });

  it('keeps a fixed row\'s handle as an unseen spacer', () => {
    expect(declared('[data-blok-database-panel-handle][data-fixed]', 'visibility')).toEqual(['hidden']);
  });
});

// notion-motion.md Round 115 §1 #6 (r115-n-filtertoken-x-hover.raw): the filter token × is 18×18 and fills
// rgba(33,27,23,0.051) on hover over 0.1s ease-in-out. Dark is unmeasured: the database hover token.
describe('filter token ×', () => {
  const REMOVE = '[data-blok-database-chip-tokens] [data-blok-database-select-chip-remove]';

  it('is 18px and fills on hover as Notion', () => {
    expect(declared(REMOVE, 'width')).toEqual(['18px']);
    expect(declared(REMOVE, 'height')).toEqual(['18px']);
    expect(declared(REMOVE, 'transition')).toEqual(['background-color 100ms ease-in-out']);
    expect(declared(`${REMOVE}:hover`, 'background-color')).toEqual(['var(--blok-fill-row-hover-overlay)']);
    expect(resolveColor('var(--blok-fill-hover-overlay)', 'light')).toBe('rgba(33, 27, 23, 0.051)');
  });
});

// r5-notion.md §3 (w3-pills.json): a filter with no value is plain text, filled only on hover.
describe('an empty filter pill', () => {
  it('has no fill at rest', () => {
    expect(declared('[data-blok-database-filter-pill]', 'background-color').at(-1)).toBe('transparent');
  });

  it('takes the row hover fill on hover and while its popover is open', () => {
    expect(declared('[data-blok-database-filter-pill]:not([data-active]):is(:hover, [data-popover-open])', 'background-color')).toEqual(['var(--blok-fill-hover-overlay)']);
  });
});
