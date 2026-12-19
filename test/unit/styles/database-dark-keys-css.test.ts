/**
 * Dark database chrome from feel/findings-darkkeys (K04, K06, K11, K12).
 * jsdom has no CSS, so these read the authored source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveThemed } from './helpers/notion-color';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const ruleBody = (selector: string): string =>
  [ ...database.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g) ]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

/** A token's light, system dark and forced dark colors. */
const paints = (token: string): string[] => resolveThemed(Array<string>(3).fill(`var(${token})`));

/** A color with its alpha as the 0-255 byte, since Notion stores 8-digit hex. */
const alphaByte = (color: string): string =>
  color.replace(/^rgba\((.+),\s*([\d.]+)\)$/, (_match: string, rgb: string, alpha: string) => `rgba(${rgb}, ${Math.round(Number(alpha) * 255)}/255)`);

describe('OPEN pill in dark (findings K06, live)', () => {
  it('fills with Notion\'s rgb(32, 32, 32)', () => {
    expect(ruleBody('[data-blok-database-table-cell-actions]')).toContain('background-color: var(--blok-fill-raised)');
    expect(paints('--blok-fill-raised')).toEqual(['rgb(255, 255, 255)', 'rgb(32, 32, 32)', 'rgb(32, 32, 32)']);
  });

  it('leaves the card hover pill and the selection bar on the menu fill, rgb(37, 37, 37) in dark, as measured', () => {
    expect(paints('--blok-popover-fill')).toEqual(['rgb(255, 255, 255)', 'rgb(37, 37, 37)', 'rgb(37, 37, 37)']);
    expect(ruleBody('[data-blok-database-table-selection-bar]')).toContain('background-color: var(--blok-popover-fill)');
  });
});

describe('database switches in dark (findings K11, live)', () => {
  it('draw the off track in Notion\'s switch track gray and the knob in the ink on accent', () => {
    expect(paints('--blok-switcher-toggle-desktop-track-bg')).toEqual(['rgba(135, 131, 120, 0.4)', 'rgba(120, 129, 135, 0.4)', 'rgba(120, 129, 135, 0.4)']);
    expect(paints('--blok-icon-on-accent')).toEqual(Array<string>(3).fill('rgb(240, 239, 237)'));
    expect(ruleBody('[data-blok-database-switch-track]')).toContain('background-color: var(--blok-switcher-toggle-desktop-track-bg)');
    expect(ruleBody('[data-blok-database-switch-track] > span')).toContain('background-color: var(--blok-icon-on-accent)');
  });

  it('keeps the on track blue (user decision: the switch stays blue)', () => {
    expect(ruleBody('[aria-checked="true"] > [data-blok-database-switch-track]')).toContain('background-color: var(--blok-blue-fill-switch)');
  });
});

describe('date picker dividers (findings K12, research/33 §4.1)', () => {
  it.each([
    '[data-blok-database-date-options]',
    '[data-blok-database-date-remind] + [data-blok-database-date-clear]::before',
    '[data-blok-database-date-help-footer]',
  ])('%s draws Notion\'s menu divider, the table border', (selector) => {
    expect(ruleBody(selector)).toContain('border-top: 1px solid var(--blok-line-soft-overlay)');
  });
});

describe('property menu name field (findings K04)', () => {
  const field = '[data-blok-database-property-menu-name] > [data-blok-database-property-menu-name-input]';

  it('takes Notion\'s box: 28px tall, nested in the card corner, padding 3px 6px, beside the icon', () => {
    const body = ruleBody(field);

    expect(body).toContain('height: 28px');
    expect(body).toContain('border-radius: var(--blok-radius-inner, var(--blok-radius-field))');
    expect(body).toContain('padding-block: var(--blok-space-0-75)');
    expect(body).toContain('padding-inline: var(--blok-space-1-5)');
    expect(body).toContain('flex: 1 1 auto');
  });

  it('fills and rings at rest with Notion\'s dark values', () => {
    const rest = ruleBody(field);

    expect(rest).toContain('background-color: var(--blok-fill-soft-overlay)');
    expect(rest).toContain('border-color: var(--blok-line-overlay)');
    expect(paints('--blok-fill-soft-overlay').slice(1).map(alphaByte)).toEqual(['rgba(252, 252, 252, 0.03)', 'rgba(252, 252, 252, 0.03)'].map(alphaByte));
    expect(paints('--blok-line-overlay').slice(1).map(alphaByte)).toEqual(['rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)'].map(alphaByte));
  });

  // notion-motion.md Round 73 §2 (r73-n-hdrmenu.raw): the header menu's field at rest. Dark keeps K04's values.
  it('rests on Notion\'s light fill rgba(66,35,3,0.03) and 1px ring rgba(28,19,1,0.11) in the header menu', () => {
    const rest = ruleBody(field);

    expect(rest).toContain('background-color: var(--blok-fill-soft-overlay)');
    expect(rest).toContain('border-color: var(--blok-line-overlay)');
    // Dark is K04's name field fill and ring.
    expect(paints('--blok-fill-soft-overlay').map(alphaByte))
      .toEqual(['rgba(66, 35, 3, 0.03)', 'rgba(252, 252, 252, 0.03)', 'rgba(252, 252, 252, 0.03)'].map(alphaByte));
    expect(paints('--blok-line-overlay').map(alphaByte))
      .toEqual(['rgba(28, 19, 1, 0.11)', 'rgba(255, 255, 235, 0.1)', 'rgba(255, 255, 235, 0.1)'].map(alphaByte));
  });

  it('is no longer reset to a bare input', () => {
    expect(ruleBody('[data-blok-database-property-menu-name-input]')).not.toContain('background: transparent');
  });
});
