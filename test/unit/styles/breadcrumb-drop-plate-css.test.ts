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
    const plate = ruleBody('[data-blok-breadcrumb] [data-blok-crumb][data-blok-drop-into-active]');

    expect(plate).toContain('border-radius: 0');
    expect(plate).toContain('background-image: linear-gradient(var(--blok-blue-fill-selection-overlay), var(--blok-blue-fill-selection-overlay))');
  });
});
