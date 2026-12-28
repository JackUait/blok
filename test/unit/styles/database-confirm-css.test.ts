/**
 * The database confirm dialog uses the measured Notion values (research/08,
 * "Would you like to remove sorting?"). jsdom has no CSS, so these read the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { normalizeColor, resolveColor, resolveThemed } from './helpers/notion-color';

const read = (file: string): string => readFileSync(resolve(__dirname, '../../../src/styles', file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const database = read('database.css');
const keyframes = read('keyframes.css');

const ruleBody = (css: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^{}]*)\\}`));

  return match?.[1] ?? '';
};

/** A color with its alpha as the byte CSS stores: Notion's 8-digit hex can't hold 0.1, so 0.1 and #…1a compare equal. */
const byteColor = (color: string): string => {
  const [r, g, b, a = '1'] = normalizeColor(color).match(/[\d.]+/g) ?? [];

  return `${r}, ${g}, ${b}, ${Math.round(Number(a) * 255)}`;
};

const notion = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

/** A shadow's layers as color byte and four lengths; a var(--blok-...) is looked up in notion-colors.css for `theme`. */
const shadowLayers = (value: string, theme: number): string[] => {
  const reference = /^var\((--blok-[\w-]+)\)$/.exec(value);
  // Light, system dark, forced dark come first; the high-contrast copies follow.
  const shadow = reference === null
    ? value
    : [ ...notion.matchAll(new RegExp(`${reference[1]}: ([^;]+);`, 'g')) ].map((m) => m[1].trim())[theme] ?? '';

  return shadow.split(/,(?![^(]*\))/).map((layer) => {
    const color = /rgba?\([^)]*\)|#[0-9a-f]+/i.exec(layer)?.[0] ?? '';
    const parts = layer.replace(color, '').trim().split(/\s+/);
    const lengths = [ ...parts.filter((part) => part !== 'inset').map((part) => part.replace(/^0px$/, '0')), '0', '0', '0', '0' ].slice(0, 4);

    return `${byteColor(color)} ${lengths.join(' ')}${parts.includes('inset') ? ' inset' : ''}`;
  });
};


/** A Notion token's raw values in notion-colors.css: light, system dark, forced dark. */
const NOTION_SHEET = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
const notionValues = (name: string): string[] =>
  [ ...NOTION_SHEET.matchAll(new RegExp(`${name}: ([^;]+);`, 'g')) ].slice(0, 3).map((m) => m[1].trim());

/** A token's light, system dark and forced dark colors. */
const paints = (name: string): string[] => resolveThemed(Array<string>(3).fill(`var(${name})`));

describe('database confirm dialog css', () => {
  it('dims the page behind with the measured backdrop', () => {
    expect(ruleBody(database, '[data-blok-database-confirm]')).toContain('background-color: var(--blok-modal-underlay-fill)');
    expect(resolveColor(notionValues('--blok-modal-underlay-fill')[0], 'light')).toBe('rgba(15, 15, 15, 0.6)');
  });

  it('draws a 324px panel with 20px padding, the dialog radius and the three-layer shadow', () => {
    const body = ruleBody(database, '[data-blok-database-confirm-dialog]');

    expect(body).toContain('width: 324px');
    expect(body).toContain('padding: 20px');
    expect(body).toContain('border-radius: var(--blok-radius-dialog)');
    expect(body).toContain('box-shadow: var(--blok-shadow-outline-scrim)');
    expect(shadowLayers(notionValues('--blok-shadow-outline-scrim')[0], 0))
      .toEqual(shadowLayers('rgba(25, 25, 25, 0.24) 0 24px 48px, rgba(25, 25, 25, 0.14) 0 4px 12px, rgba(42, 28, 0, 0.07) 0 0 0 1px', 0));
  });

  // notion-motion.md Round 14: the wrapper alone fades, so the panel only scales; its own fade would square the backdrop's.
  it('enters with scale .97 to 1 over 200ms ease, under the backdrop\'s fade', () => {
    expect(ruleBody(database, '[data-blok-database-confirm]')).toContain('animation: blok-database-confirm-fade 200ms ease both');
    expect(ruleBody(database, '[data-blok-database-confirm-dialog]')).toContain('animation: blok-database-confirm-in 200ms ease both');
    expect(keyframes).toMatch(/@keyframes blok-database-confirm-in \{ from \{ transform: scale\(0\.97\); \} to \{ transform: none; \} \}/);
  });

  it('closes as the exact reverse, and lets clicks through while it goes', () => {
    const backdrop = ruleBody(database, '[data-blok-database-confirm][data-blok-closing]');

    expect(backdrop).toContain('animation: blok-database-confirm-fade-out 200ms ease both');
    expect(backdrop).toContain('pointer-events: none');
    expect(ruleBody(database, '[data-blok-database-confirm][data-blok-closing] > [data-blok-database-confirm-dialog]'))
      .toContain('animation: blok-database-confirm-out 200ms ease both');
    expect(keyframes).toMatch(/@keyframes blok-database-confirm-fade-out \{ from \{ opacity: 1; \} to \{ opacity: 0; \} \}/);
    expect(keyframes).toMatch(/@keyframes blok-database-confirm-out \{ from \{ transform: none; \} to \{ transform: scale\(0\.97\); \} \}/);
  });

  it('draws a 406px panel on a dialog marked roomy, as Notion\'s Delete property (Round 14)', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-dialog][data-roomy]')).toContain('width: 406px');
  });

  // research/33 §3.10 and 26 §5a read weight 500 (the older 08 and 10 read 600).
  it('centres a 16px/24px medium title', () => {
    const body = ruleBody(database, '[data-blok-database-confirm-title]');

    expect(body).toContain('font-weight: 500');
    expect(body).toContain('font-size: 16px');
    expect(body).toContain('line-height: 24px');
    expect(body).toContain('text-align: center');
  });

  // notion-motion.md Round 78 §2: the Delete option confirm's title is 16px/600.
  it('sets the title at 600 on a dialog marked bold', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-dialog][data-bold-title] [data-blok-database-confirm-title]')).toContain('font-weight: 600');
  });

  // notion-motion.md Round 101 §1 #7: the database name inside Delete property's title is 700. Set, not `bolder`: that gives 900 on a 600 title.
  it('sets a name the title stresses at 700', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-title] strong')).toContain('font-weight: 700');
  });

  // research/26 §5a reads 17px/22px on "Delete the last view…"; research/10 §5 reads 17px on Reset.
  it('grows the title to 17px/22px on a dialog marked large', () => {
    const body = ruleBody(database, '[data-blok-database-confirm-dialog][data-large-title] [data-blok-database-confirm-title]');

    expect(body).toContain('font-size: 17px');
    expect(body).toContain('line-height: 22px');
  });

  // research/10 §5: Reset's Cancel has no border or fill and Notion's grey rgb(125, 122, 117),
  // which is 4.27:1 on white; the secondary ink is the nearest AA step.
  it('draws a quiet Cancel with no border and the secondary ink', () => {
    const body = ruleBody(database, '[data-blok-database-confirm-action][data-quiet]');

    expect(body).toContain('border-color: transparent');
    expect(body).toContain('color: var(--blok-text-soft)');
  });

  // research/33 §3.10 reads the body 12px/400 (the older 10 §5 read 14px). Notion's grey
  // rgb(125, 122, 117) is 4.27:1 on white, so Blok keeps its AA secondary ink.
  it('centres a 12px secondary description under the title', () => {
    const body = ruleBody(database, '[data-blok-database-confirm-description]');

    expect(body).toContain('font-size: 12px');
    expect(body).toContain('line-height: 16px');
    expect(body).toContain('font-weight: 400');
    expect(body).toContain('text-align: center');
    expect(body).toContain('color: var(--blok-text-soft)');
  });

  // notion-motion.md Round 58 §2, "Change default to …?": title 16/24 600, body 16/24 400 with a 600 phrase.
  // The Delete property dialog shares data-roomy but has no body; its title weight is unmeasured, so it stays.
  it('draws a roomy dialog with a body at 16/24 and a 600 title over it', () => {
    const ROOMY = '[data-blok-database-confirm-dialog][data-roomy]';
    const body = ruleBody(database, `${ROOMY} [data-blok-database-confirm-description]`);

    expect(body).toContain('font-size: 16px');
    expect(body).toContain('line-height: 24px');
    expect(ruleBody(database, `${ROOMY} [data-blok-database-confirm-title]:has(+ [data-blok-database-confirm-description])`)).toContain('font-weight: 600');
    expect(ruleBody(database, `${ROOMY} [data-blok-database-confirm-description] strong`)).toContain('font-weight: 600');
  });

  it('stacks full-width 32px buttons with the control radius', () => {
    const body = ruleBody(database, '[data-blok-database-confirm-action]');

    expect(body).toContain('width: 100%');
    expect(body).toContain('height: 32px');
    expect(body).toContain('margin-top: var(--blok-space-2)');
    expect(body).toContain('border-radius: var(--blok-radius-control)');
    expect(body).toContain('font-size: 14px');
    expect(body).toContain('font-weight: 500');
  });

  // notion-motion.md Round 14 "Confirm dialog": Cancel's fill goes 0.051 → 0.076 on press and back, each over 20ms ease-in.
  it('presses a plain button to the 0.076 fill over 20ms ease-in', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-action]')).toContain('transition: background-color 0.02s ease-in');
    expect(ruleBody(database, '[data-blok-database-confirm-action]:active:not([data-destructive], [data-primary])'))
      .toContain('background-color: rgb(from var(--blok-fill-row-hover-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult))))');
    // ×1.5 of the hover fill's 0.051 alpha is Notion's 0.076.
    expect(resolveColor('var(--blok-fill-row-hover-overlay)', 'light')).toBe('rgba(33, 27, 23, 0.051)');
  });

  it('paints the destructive button with red text and a red hairline', () => {
    const body = ruleBody(database, '[data-blok-database-confirm-action][data-destructive]');

    expect(body).toContain('color: var(--blok-red-text-destructive)');
    expect(body).toContain('border-color: var(--blok-red-line-overlay)');
    expect(paints('--blok-red-text-destructive')).toEqual(['rgb(201, 54, 54)', 'rgb(251, 93, 93)', 'rgb(251, 93, 93)']);
    // The measured hairline (research/36 §8.1).
    expect(byteColor(paints('--blok-red-line-overlay')[0])).toBe(byteColor('rgba(206, 24, 0, 0.165)'));
  });

  // research/26 §5a, 23 §7, 10 §5: Notion fills with rgb(229, 100, 88) under a rgb(253, 246, 246) label,
  // 3.13:1 and failing AA. Blok keeps its AA red as the fill in both themes (4.69:1).
  it('fills a filled destructive button with the AA red under the measured label ink', () => {
    const body = ruleBody(database, '[data-blok-database-confirm-action][data-destructive][data-filled]');

    expect(body).toContain('border-color: transparent');
    expect(body).toContain('background-color: var(--blok-red-fill-destructive)');
    expect(body).toContain('color: var(--blok-red-text-on-accent)');
    expect(paints('--blok-red-fill-destructive')).toEqual(['rgb(182, 79, 70)', 'rgb(182, 79, 70)', 'rgb(182, 79, 70)']);
    expect(paints('--blok-red-text-on-accent')).toEqual(['rgb(253, 246, 246)', 'rgb(253, 246, 246)', 'rgb(253, 246, 246)']);
  });

  // research/26 §5a: the picked card's ring and dot are rgb(229, 100, 88). Not text, so 3.34:1 passes the 3:1 bar.
  it('rings the picked card in Notion red in both themes', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-choice][aria-checked="true"]'))
      .toContain('box-shadow: inset 0 0 0 1px var(--blok-red-line-accent)');
    expect(ruleBody(database, '[data-blok-database-confirm-choice][aria-checked="true"] [data-blok-database-confirm-choice-dot]'))
      .toContain('border: 5px solid var(--blok-red-line-accent)');
    expect(paints('--blok-red-line-accent')).toEqual(['rgb(229, 100, 88)', 'rgb(229, 100, 88)', 'rgb(229, 100, 88)']);
  });

  // research/35 §1.7: dark dims harder (0.8), light stays 0.6.
  it('dims the page 0.8 in dark', () => {
    expect(resolveThemed(notionValues('--blok-modal-underlay-fill'))).toEqual(['rgba(15, 15, 15, 0.6)', 'rgba(15, 15, 15, 0.8)', 'rgba(15, 15, 15, 0.8)']);
  });

  // research/35 §1.7 (dark) and 36 §8.1 (light) "Undo Task Database?". Light is Notion's 16/255 alpha written out:
  // rounded to 0.063 the AA red label lands at 4.499:1.
  it('gives the destructive button the measured hairline and red hover', () => {
    expect(paints('--blok-red-line-overlay').map(byteColor))
      .toEqual(['rgba(206, 24, 0, 0.165)', 'rgba(255, 104, 92, 0.24)', 'rgba(255, 104, 92, 0.24)'].map(byteColor));
    expect(ruleBody(database, '[data-blok-database-confirm-action][data-destructive]:hover'))
      .toContain('background-color: var(--blok-red-fill-hover-overlay)');
    expect(paints('--blok-red-fill-hover-overlay').map(byteColor))
      .toEqual(['rgba(223, 16, 0, 0.0627)', 'rgba(255, 105, 96, 0.114)', 'rgba(255, 105, 96, 0.114)'].map(byteColor));
  });

  // research/36 §8.2: Reset is 300 wide; a 22px × 10px in, an older grey circle; a 32px icon; a 17px/600 title; 14px body.
  it('draws the small Reset dialog as measured', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-dialog][data-small]')).toContain('width: 300px');
    const close = ruleBody(database, '[data-blok-database-confirm-dialog][data-small] [data-blok-database-confirm-close]');

    expect(close).toContain('width: 22px');
    expect(close).toContain('height: 22px');
    expect(close).toContain('inset-block-start: var(--blok-space-2-5)');
    expect(close).toContain('inset-inline-end: var(--blok-space-2-5)');
    expect(close).toContain('background-color: var(--blok-gray-fill-soft-overlay)');
    expect(close).toContain('color: var(--blok-icon-soft)');
    expect(ruleBody(database, '[data-blok-database-confirm-dialog][data-small] [data-blok-database-confirm-close]:hover'))
      .toContain('background-color: rgb(from var(--blok-gray-fill-soft-overlay) r g b / calc(alpha * (1 + 0.5 * var(--blok-hover-mult))))');
    expect(paints('--blok-gray-fill-soft-overlay'))
      .toEqual(['rgba(42, 28, 0, 0.071)', 'rgba(255, 255, 235, 0.102)', 'rgba(255, 255, 235, 0.102)']);
    expect(paints('--blok-icon-soft'))
      .toEqual(['rgb(142, 139, 134)', 'rgb(173, 169, 163)', 'rgb(173, 169, 163)']);
    const art = ruleBody(database, '[data-blok-database-confirm-dialog][data-small] [data-blok-database-confirm-art]');

    expect(art).toContain('margin-bottom: var(--blok-space-2)');
    expect(art).toContain('color: var(--blok-icon-soft)');
    // Every dialog's art shares one svg rule.
    const svg = ruleBody(database, '[data-blok-database-confirm-art] svg');

    expect(svg).toContain('inline-size: 24px');
    expect(svg).toContain('block-size: 24px');
    expect(ruleBody(database, '[data-blok-database-confirm-dialog][data-small] [data-blok-database-confirm-title]')).toContain('font-weight: 600');
    const body = ruleBody(database, '[data-blok-database-confirm-dialog][data-small] [data-blok-database-confirm-description]');

    expect(body).toContain('font-size: 14px');
    expect(body).toContain('line-height: 20px');
    // Dump rects: the body 8px under the title, Reset 24px under the body (box 226 tall).
    expect(body).toContain('margin-top: var(--blok-space-2)');
    expect(ruleBody(database, '[data-blok-database-confirm-dialog][data-small] [data-blok-database-confirm-action="confirm"]')).toContain('margin-top: var(--blok-space-6)');
  });

  // research/36 §8.2 (light) and 37 §4.1 (dark): Reset's label is pure white. White on the 182,79,70 fill is 5.00:1.
  it('writes the small dialog\'s filled button label in white', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-dialog][data-small] [data-blok-database-confirm-action][data-destructive][data-filled]'))
      .toContain('color: var(--blok-text-on-button)');
    expect(paints('--blok-text-on-button'))
      .toEqual(['rgb(255, 255, 255)', 'rgb(255, 255, 255)', 'rgb(255, 255, 255)']);
  });

  // research/35 §10: a filled circle, 10px from the box's top and right.
  it('draws the last-view × as a filled circle 10px in from the corner', () => {
    expect(resolveThemed(notionValues('--blok-fill-strong-overlay')).map(byteColor))
      .toEqual(['rgba(42, 28, 0, 0.07)', 'rgba(255, 255, 243, 0.082)', 'rgba(255, 255, 243, 0.082)'].map(byteColor));
    const body = ruleBody(database, '[data-blok-database-confirm-dialog][data-wide] [data-blok-database-confirm-close]');

    expect(body).toContain('inset-block-start: var(--blok-space-2-5)');
    expect(body).toContain('inset-inline-end: var(--blok-space-2-5)');
  });

  // research/35 §1.7: a 24px trash in the icon grey, 10px above the title.
  it('draws the last-view trash 24px in the icon grey', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-dialog][data-wide] [data-blok-database-confirm-art]'))
      .toContain('margin-bottom: var(--blok-space-2-5)');
    expect(ruleBody(database, '[data-blok-database-confirm-dialog][data-wide] [data-blok-database-confirm-art]'))
      .toContain('color: var(--blok-icon-soft)');
    // Every dialog's art shares one svg rule.
    const svg = ruleBody(database, '[data-blok-database-confirm-art] svg');

    expect(svg).toContain('inline-size: 24px');
    expect(svg).toContain('block-size: 24px');
  });

  // research/35 §1.7: the cards sit between two full-width hairlines, 14px under the title and 20px above Delete view.
  it('frames the radio cards with full-width hairlines', () => {
    const body = ruleBody(database, '[data-blok-database-confirm-choices]');

    expect(body).toContain('margin-block: var(--blok-space-3-5) var(--blok-space-3)');
    expect(body).toContain('margin-inline: calc(-1 * var(--blok-space-5))');
    expect(body).toContain('padding-inline: var(--blok-space-5)');
    expect(body).toContain('border-block: 1px solid var(--blok-line-soft-overlay)');
    expect(paints('--blok-line-soft-overlay').map(byteColor))
      .toEqual(['rgba(42, 28, 0, 0.07)', 'rgba(255, 255, 243, 0.082)', 'rgba(255, 255, 243, 0.082)'].map(byteColor));
  });

  // research/35 §1.7: unpicked ring and radio, and the picked radio's light dot, as measured.
  // research/35 §1.7: label 14px from the card's start, radio 14px from its end (research/26 read 6px at the end).
  it('pads the radio cards 14px on both sides', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-choice]')).toContain('padding-inline: var(--blok-space-3-5);');
  });

  // research/35 §1.7 dumps: cards 78 and 70 tall, the subtitle 2px under the label (a one-line card centres in 70).
  it('keeps the radio cards at least 70px with a 2px label gap', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-choice]')).toContain('min-height: 70px');
    expect(ruleBody(database, '[data-blok-database-confirm-choice-description]')).toContain('margin-top: var(--blok-space-0-5)');
  });

  it('draws the unpicked card and both radios with the measured colours', () => {
    expect(ruleBody(database, '[data-blok-database-confirm-choice]'))
      .toContain('box-shadow: inset 0 0 0 1px var(--blok-line)');
    expect(resolveThemed(notionValues('--blok-line'))).toEqual(['rgb(230, 229, 227)', 'rgb(56, 56, 54)', 'rgb(56, 56, 54)']);
    const dot = ruleBody(database, '[data-blok-database-confirm-choice-dot]');

    expect(dot).toContain('border: 1px solid var(--blok-line-strong-overlay)');
    expect(dot).toContain('background-color: var(--blok-popover-fill)');
    expect(resolveThemed(notionValues('--blok-line-strong-overlay')).map(byteColor))
      .toEqual(['rgba(27, 21, 0, 0.19)', 'rgba(255, 252, 235, 0.306)', 'rgba(255, 252, 235, 0.306)'].map(byteColor));
    expect(paints('--blok-popover-fill')).toEqual(['rgb(255, 255, 255)', 'rgb(37, 37, 37)', 'rgb(37, 37, 37)']);
    expect(ruleBody(database, '[data-blok-database-confirm-choice][aria-checked="true"] [data-blok-database-confirm-choice-dot]'))
      .toContain('background-color: var(--blok-icon-on-accent)');
    expect(resolveThemed(notionValues('--blok-icon-on-accent'))).toEqual(['rgb(240, 239, 237)', 'rgb(240, 239, 237)', 'rgb(240, 239, 237)']);
  });

  // research/37 §4.1 (dark Reset, after Tab): page bg 2px, blue 4px, page bg 6px. Light is not read; its page bg stands in.
  it('rings a keyboard-focused button in page bg, blue, page bg, and never after a pointer press', () => {
    const KEYBOARD = ':where(:root:not([data-blok-modality="pointer"])) :where([data-blok-focus-mark]):focus-visible:not(:not([data-blok-database-confirm-action]))';

    expect(ruleBody(database, '[data-blok-database-confirm-action]:focus-visible')).toContain('outline: none');
    expect(ruleBody(database, KEYBOARD))
      .toContain('box-shadow: 0 0 0 2px var(--blok-fill-page), 0 0 0 4px var(--blok-blue-line-focus), 0 0 0 6px var(--blok-fill-page)');
  });

  // notion-motion.md Round 65 §1 "Move database to Trash?": title 20-44, body 44-80, confirm at 88, Cancel at 129, box 181.
  it('lays out the trash prompt with Notion\'s 600 title, 16/24 body and borderless primary Cancel', () => {
    const PANEL = '[data-blok-database-confirm-dialog][data-trash]';

    expect(ruleBody(database, `${PANEL} [data-blok-database-confirm-title]`)).toContain('font-weight: 600');
    const body = ruleBody(database, `${PANEL} [data-blok-database-confirm-title]:first-child ~ [data-blok-database-confirm-description]`);

    expect(body).toContain('margin-top: 0');
    expect(body).toContain('padding-bottom: var(--blok-space-3)');
    expect(body).toContain('font-size: 16px');
    expect(body).toContain('line-height: 24px');
    expect(ruleBody(database, `${PANEL} [data-blok-database-confirm-title]:first-child ~ [data-blok-database-confirm-description] + [data-blok-database-confirm-action]`))
      .toContain('margin-top: var(--blok-space-2)');
    const cancel = ruleBody(database, `${PANEL} [data-blok-database-confirm-action="cancel"]`);

    expect(cancel).toContain('border-color: transparent');
    expect(cancel).toContain('color: var(--blok-text)');
  });

  it('gives a finger the full touch size on every button', () => {
    const desktop = database.indexOf('} [data-blok-database-confirm-action] { width: 100%; height: 32px;');
    const touch = database.indexOf('@media (hover: none) { [data-blok-database-confirm-action] { height: var(--blok-touch-target); } }');

    expect(desktop).toBeGreaterThan(-1);
    // Same weight, so the later rule wins.
    expect(touch).toBeGreaterThan(desktop);
  });

  it('drops the entrance under reduced motion', () => {
    expect(database).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*\[data-blok-database-confirm-dialog\][^{]*\{ animation: none; \}/);
  });

  // dnd lab r5-notion.md §1 "Dependencies": text at the start edge, single-line options, a switch row.
  it('lays out the setup dialog at the start edge, with a neutral pick', () => {
    const SETUP = '[data-blok-database-confirm-dialog][data-setup]';
    const plain = '[data-blok-database-confirm-choice][data-plain]';

    expect(ruleBody(database, `${SETUP} [data-blok-database-confirm-title]`)).toContain('text-align: start');
    expect(ruleBody(database, `${SETUP} [data-blok-database-confirm-description]`)).toContain('text-align: start');
    expect(ruleBody(database, plain)).toContain('min-height: 36px');
    const picked = ruleBody(database, `${plain}[aria-checked="true"]`);

    expect(picked).toContain('box-shadow: inset 0 0 0 1px var(--blok-line-strong)');
    expect(picked).not.toMatch(/blue|red|background/);
    expect(ruleBody(database, '[data-blok-database-confirm-choice-check]')).toContain('visibility: hidden');
    expect(ruleBody(database, `${plain}[aria-checked="true"] [data-blok-database-confirm-choice-check]`)).toContain('visibility: visible');
  });

  it('keeps the setup dialog\'s rows a full touch target for a finger', () => {
    expect(database).toMatch(/@media \(hover: none\) \{ \[data-blok-database-confirm-choice\]\[data-plain\], \[data-blok-database-confirm-switch\] \{ min-height: var\(--blok-touch-target\); \} \}/);
  });
});
