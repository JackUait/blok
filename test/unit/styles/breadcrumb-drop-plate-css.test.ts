/**
 * A block dragged onto a crumb moves into that page. Notion plates the crumb
 * (r9-notion item 8): its box exactly, rgba(35,131,226,0.14), square.
 * jsdom has no CSS, so this reads the source.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/breadcrumb.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const ruleBody = (selector: string): string =>
  [...css.matchAll(/(?<=^|[{}])\s*([^{}@]+?)\s*\{([^{}]*)\}/g)]
    .filter((rule) => rule[1].split(/,(?![^(]*\))/).map((part) => part.trim()).includes(selector))
    .map((rule) => rule[2])
    .join(';');

describe('breadcrumb drop plate', () => {
  it('plates the crumb a block would move into with the selection plate, square, over its hover fill', () => {
    const crumb = ruleBody('[data-blok-breadcrumb] [data-blok-crumb][data-blok-drop-into-active]');
    const plate = ruleBody('[data-blok-breadcrumb] [data-blok-crumb][data-blok-drop-into-active]::after');

    expect(crumb).toContain('position: relative');
    expect(plate).toContain('position: absolute');
    expect(plate).toContain('inset: 0');
    expect(plate).toContain('pointer-events: none');
    expect(plate).toContain('background-color: var(--blok-blue-fill-selection-overlay)');
    expect(plate).not.toContain('border-radius');
  });

  // Highlight rule 6: the drop fill fades in over 200ms, as Notion's `transition: opacity 0.2s`.
  it('fades the plate in like every drop fill', () => {
    expect(ruleBody('[data-blok-breadcrumb] [data-blok-crumb][data-blok-drop-into-active]::after')).toContain('animation: blok-drop-fade-in 200ms ease');
  });
});
