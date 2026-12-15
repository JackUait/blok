/**
 * Tabs block "open top" look: closed tabs sit on the page, and the open tab is
 * one sheet with the card that holds the content, joined by two concave corners
 * that ride on the sliding indicator. The side view turns it on its side.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/tabs.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Body of the first rule whose selector list is exactly `selector`. */
const ruleBody = (selector: string): string => {
  const body = new RegExp(`(?<!,\\s*)(?:^|[}\\n])\\s*${escape(selector)}\\s*\\{([^}]*)\\}`, 'm').exec(css)?.[1];

  if (body === undefined) {
    throw new Error(`no rule for ${selector}`);
  }

  return body;
};

const declaration = (body: string, property: string): string | undefined =>
  new RegExp(`(?:^|[;{\\s])${escape(property)}:\\s*([^;]+);`).exec(body)?.[1].trim();

describe('tabs open look', () => {
  it('paints the open tab and the panels with the same sheet surface', () => {
    expect(declaration(ruleBody('[data-blok-tabs-indicator]'), 'background-color')).toBe('var(--blok-fill-page)');
    expect(declaration(ruleBody('[data-blok-tabs-panels]'), 'background-color')).toBe('var(--blok-fill-page)');
  });

  // Card hairline + pill padding puts the first label's text here; the panel
  // takes the paragraph's own inset back off so the text lines up.
  it('starts the panel text where the first tab label starts', () => {
    expect(declaration(ruleBody('[data-blok-tabs-panels]'), 'padding-inline')).toBe(
      'calc(var(--blok-space-3) - var(--blok-tabs-paragraph-inset))'
    );
  });

  // The card is the panels. A frame on the root would box the closed tabs in again.
  it('frames only the content card, and leaves the closed tabs on the page', () => {
    const root = ruleBody('[data-blok-tabs]');
    const panels = ruleBody('[data-blok-tabs-panels]');

    expect(declaration(panels, 'border')).toBe('var(--blok-border-width-hairline) solid var(--_blok-tabs-edge)');
    expect(declaration(panels, 'border-radius')).toBe('var(--blok-radius-tabs)');
    expect(declaration(root, 'border')).toBeUndefined();
    expect(declaration(root, 'border-radius')).toBeUndefined();
    expect(declaration(root, '--blok-tabs-band')).toBeUndefined();
    expect(declaration(ruleBody('[data-blok-tabs-strip]'), 'background-color')).toBeUndefined();
  });

  // The strip overlaps the card by its hairline, so the open tab covers the
  // card's top line and the two read as one sheet.
  it('lays the strip over the card top line', () => {
    const strip = ruleBody('[data-blok-tabs-strip]');

    expect(declaration(strip, 'margin-block-end')).toBe('calc(-1 * var(--blok-border-width-hairline))');
    expect(declaration(strip, 'position')).toBe('relative');
    expect(declaration(strip, 'z-index')).toBe('1');
  });

  // A concave corner needs a straight card edge under it: the first tab starts
  // past the card's own corner curve plus the neck.
  it('starts the first tab on the card edge, and ends the strip clear of the card corner', () => {
    expect(declaration(ruleBody('[data-blok-tabs-strip]'), 'padding-inline')).toBe('0 var(--blok-radius-tabs)');
    expect(declaration(ruleBody('[data-blok-tabs-scroller]'), 'padding-inline')).toBe('var(--blok-border-width-hairline) var(--blok-tabs-neck-radius)');
  });

  it('shows the add button at rest in solid gray, black on hover', () => {
    const add = ruleBody('[data-blok-tabs-add]');

    expect(declaration(add, 'opacity')).toBeUndefined();
    expect(declaration(add, 'color')).toBe('var(--blok-icon-soft)');
    expect(css).toMatch(/\[data-blok-tabs-add\]:hover \{[^}]*color: var\(--blok-icon\);/);
  });

  it('leaves the same gap above and below the side column', () => {
    expect(declaration(ruleBody('[data-blok-tabs-strip][data-blok-tabs-side]'), 'padding-block')).toBe('var(--blok-radius-tabs)');
    // The add row ends the column the way the first tab starts it: one neck from the padding.
    expect(declaration(ruleBody('[data-blok-tabs-side] > [data-blok-tabs-add]'), 'margin-block')).toBe('var(--blok-space-0-5) var(--blok-tabs-neck-radius)');
  });

  it('shows a grab hand over the empty part of a strip that can be lifted', () => {
    expect(declaration(ruleBody('[data-blok-tabs-strip][data-blok-tabs-liftable]'), 'cursor')).toBe('grab');
  });

  it('draws the add row on the side in one gray at rest, cross and name alike', () => {
    expect(declaration(ruleBody('[data-blok-tabs-side] > [data-blok-tabs-add]'), 'color')).toBe('var(--blok-icon-soft)');
    expect(declaration(ruleBody('[data-blok-tabs-side] > [data-blok-tabs-add] > [data-blok-tabs-add-label]'), 'color')).toBeUndefined();
    expect(css).toMatch(/\[data-blok-tabs-side\] > \[data-blok-tabs-add\]:hover \{\s*color: var\(--blok-icon\);/);
  });

  it('sets the open tab in medium weight without moving its neighbours', () => {
    expect(declaration(ruleBody('[data-blok-tabs-pill][aria-selected="true"]'), 'font-weight')).toBe('var(--blok-font-weight-medium)');

    const twin = ruleBody('[data-blok-tabs-pill-label]::after');

    expect(declaration(twin, 'content')).toBe('attr(data-blok-tabs-pill-label)');
    expect(declaration(twin, 'font-weight')).toBe('var(--blok-font-weight-medium)');
    expect(declaration(twin, 'height')).toBe('0');
    expect(declaration(twin, 'visibility')).toBe('hidden');
  });

  it('gives a closed tab a hover plate shorter than the tab', () => {
    const plate = ruleBody('[data-blok-tabs-pill]::before');

    expect(declaration(plate, 'inset-block')).toBe('var(--blok-space-0-5)');
    expect(declaration(plate, 'border-radius')).toBe('var(--blok-radius-control)');
    expect(css).toContain('[data-blok-tabs-pill]:not([aria-selected="true"], [data-renaming]):hover::before');
  });

  // Corner rules: a part one tab tall is a bar (6), a taller one is a card (10).
  it('rounds the lifted tabs and the tray by their height', () => {
    expect(declaration(ruleBody('[data-blok-tabs-tray]'), 'border-radius')).toBe('var(--blok-radius-surface)');
    expect(declaration(ruleBody('[data-blok-tabs-tray][data-to="top"]'), 'border-radius')).toBe('var(--blok-radius-control)');
    expect(declaration(ruleBody('[data-blok-tabs-strip][data-lifted] > [data-blok-tabs-scroller]'), 'border-radius')).toBe('var(--blok-radius-surface)');
    expect(declaration(ruleBody('[data-blok-tabs-strip][data-lifted]:not([data-blok-tabs-side]) > [data-blok-tabs-scroller]'), 'border-radius')).toBe('var(--blok-radius-control)');
  });

  it('presses the tray into the page: solid, with an inner shade', () => {
    const tray = ruleBody('[data-blok-tabs-tray]');

    expect(declaration(tray, 'pointer-events')).toBe('none');
    expect(tray).toContain('var(--blok-shadow-color)');
    expect(tray).toContain('var(--blok-fill-page)');
    expect(declaration(ruleBody('[data-blok-tabs-tray][data-on]'), 'opacity')).toBe('1');
  });

  // The open tab slides to the next one and lands once: no overshoot curve.
  it('slides the open tab along the strip', () => {
    const indicator = ruleBody('[data-blok-tabs-indicator]');

    expect(declaration(indicator, 'transition-property')).toBe('inset-inline-start, width, inset-block-start, height');
    expect(declaration(indicator, 'transition-timing-function')).toBe('var(--blok-tabs-settle)');
    expect(declaration(ruleBody('[data-blok-tabs]'), '--blok-tabs-settle')).toBe('cubic-bezier(0.22, 1, 0.36, 1)');
  });

  it('joins the open tab to the sheet with a concave corner on each inline side', () => {
    const corners = ruleBody('[data-blok-tabs-indicator]::before,\n[data-blok-tabs-indicator]::after');

    expect(declaration(corners, 'width')).toBe('var(--blok-tabs-neck-radius)');
    expect(declaration(corners, 'height')).toBe('var(--blok-tabs-neck-radius)');
    expect(declaration(ruleBody('[data-blok-tabs-indicator]::before'), 'inset-inline-start')).toBe('calc(-1 * var(--blok-tabs-neck-radius))');
    expect(declaration(ruleBody('[data-blok-tabs-indicator]::after'), 'inset-inline-end')).toBe('calc(-1 * var(--blok-tabs-neck-radius))');
  });

  // The circle that cuts each corner sits on its OUTER side, which flips in RTL.
  it('mirrors the corner curves in RTL through the inline sign', () => {
    expect(ruleBody('[data-blok-tabs-indicator]::before')).toContain('circle at calc(50% - 50% * var(--_blok-inline-sign, 1)) 0');
    expect(ruleBody('[data-blok-tabs-indicator]::after')).toContain('circle at calc(50% + 50% * var(--_blok-inline-sign, 1)) 0');
  });

  // The scroller scrolls sideways, so it clips both axes: the last tab's
  // corner is cut off unless the scroller pads at least that much. The first
  // tab has no outer corner while open at the edge.
  it('pads the scroller end so the outer corner of the last tab is not clipped', () => {
    expect(declaration(ruleBody('[data-blok-tabs-scroller]'), 'padding-inline')).toBe('var(--blok-border-width-hairline) var(--blok-tabs-neck-radius)');
  });

  it('seats the open tab on the strip bottom so it covers the card top line', () => {
    const strip = ruleBody('[data-blok-tabs-strip]');

    expect(declaration(strip, 'align-items')).toBe('flex-end');
    expect(declaration(strip, 'padding-block')).toBe('0');
    expect(declaration(ruleBody('[data-blok-tabs-indicator]'), 'inset-block-end')).toBe('0');
  });

  // The open tab's top outline is a shadow drawn above its box. Flush with the
  // scroller's top edge, the scroller's clip erases it.
  it('leaves room inside the scroller for the open tab top outline', () => {
    const hairline = 'var(--blok-border-width-hairline)';

    expect(declaration(ruleBody('[data-blok-tabs-scroller]'), 'padding-block-start')).toBe(hairline);
    expect(declaration(ruleBody('[data-blok-tabs-indicator]'), 'inset-block-start')).toBe(hairline);
  });

  // The shared ring sits outside the pill (outline-offset: 1px). The scroller
  // is exactly one pill tall and clips both axes, so it cut the ring to two
  // side brackets.
  it('draws a tab focus ring inside the tab so the scroller cannot clip it', () => {
    const preflight = readFileSync(resolve(__dirname, '../../../src/styles/preflight.css'), 'utf-8');
    const width = /outline:\s*(\d+)px solid var\(--blok-blue-line-focus\)/.exec(preflight)?.[1];

    expect(width).toBeDefined();
    expect(declaration(ruleBody('[data-blok-tabs-pill]:focus-visible'), 'outline-offset')).toBe(`-${width}px`);
  });

  // The hint's text must stay where the first block's text will be, so the
  // fill can only grow outward: what the margin takes, the padding gives back.
  it('keeps the empty-tab hint fill close to its text, clear of the card edges', () => {
    const hint = ruleBody('[data-blok-tab-empty]');

    expect(declaration(hint, 'margin-inline')).toBe('calc(-1 * var(--blok-space-1))');
    expect(declaration(hint, 'padding-inline')).toBe('calc(var(--blok-tabs-paragraph-inset) + var(--blok-space-1))');
  });

  // A `size` in characters sizes by average glyph width, so a short title got a wide box.
  it('sizes the tab title field to its text', () => {
    expect(declaration(ruleBody('[data-blok-tabs-rename-input]'), 'field-sizing')).toBe('content');
  });

  // The pill's line-height is its full height; inherited, it made the selection fill the whole tab.
  it('keeps the tab title field selection to the height of the text', () => {
    const field = ruleBody('[data-blok-tabs-rename-input]');

    expect(declaration(ruleBody('[data-blok-tabs-pill]'), 'line-height')).toBe('var(--blok-tabs-pill-height)');
    expect(declaration(field, 'line-height')).toBeDefined();
    expect(declaration(field, 'line-height')).not.toBe('var(--blok-tabs-pill-height)');
    expect(declaration(field, 'line-height')).not.toBe('inherit');
  });

  it('keeps the open tab neutral, never blue', () => {
    const selected = ruleBody('[data-blok-tabs-pill][aria-selected="true"]');

    expect(declaration(selected, 'color')).toBe('var(--blok-text)');
    expect(declaration(selected, 'background-color')).toBeUndefined();
    // The drop-target ring is the drop line's blue (highlight rules, kind 6), not a selected state.
    const drop = /\[data-blok-tabs-pill\]\[data-blok-drop-into-active\] \{[^}]*\}/;

    expect(css).toMatch(drop);
    expect(css.replace(drop, '')).not.toMatch(/blue|#2383e2|--blok-(?:link|accent)/i);
  });
});
