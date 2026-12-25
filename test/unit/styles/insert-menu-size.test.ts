/** The insert menu's own row and height tokens. jsdom has no layout, so this reads the source. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import postcss, { type Declaration } from 'postcss';
import { describe, expect, it } from 'vitest';

const root = postcss.parse(readFileSync(resolve(__dirname, '../../../src/styles/popover-animation.css'), 'utf8'));

const menu = (testId: string, opened: boolean): { root: HTMLElement; card: HTMLElement } => {
  const element = document.createElement('div');
  const card = document.createElement('div');

  element.setAttribute('data-blok-popover', '');
  element.setAttribute('data-blok-testid', testId);
  if (opened) {
    element.setAttribute('data-blok-popover-opened', 'true');
  }
  card.setAttribute('data-blok-popover-container', '');
  element.append(card);

  return { root: element, card };
};

/** Values of a property over the rules that match, with the media query each one sits in. */
const declared = (element: HTMLElement, property: string): string[] => {
  const found: string[] = [];

  root.walkDecls(property, (declaration: Declaration) => {
    const wrapper = declaration.parent;
    const media = wrapper?.type === 'atrule' ? wrapper : wrapper?.parent;
    const rule = wrapper?.type === 'atrule' ? wrapper.parent : wrapper;

    // A nested rule styles something inside the card, never the card itself.
    if (rule?.type === 'rule' && rule.parent?.type === 'root' && 'selector' in rule && typeof rule.selector === 'string' && element.matches(rule.selector)) {
      found.push(`${media?.type === 'atrule' && 'params' in media ? media.params : 'always'}: ${declaration.value}`);
    }
  });

  return found;
};

describe('insert menu names', () => {
  it('are as large as the names in the block menu and in "Turn into", on a desktop', () => {
    const { root: element, card } = menu('toolbox-popover', true);
    const rows = document.createElement('div');
    const row = document.createElement('div');
    const name = document.createElement('div');

    rows.setAttribute('data-blok-popover-items', '');
    row.setAttribute('data-blok-popover-item', '');
    name.setAttribute('data-blok-popover-item-title', '');
    row.append(name);
    rows.append(row);
    card.append(rows);

    expect(declared(name, 'font-size')).toEqual(['(min-width: 651px): 14px']);
    element.setAttribute('data-blok-testid', 'other-menu');
    element.setAttribute('data-blok-popover-dense', '');
    expect(declared(name, 'font-size')).toEqual([]);
  });
});

describe('insert menu size', () => {
  it('keeps the shared row and height unless a host sets its own', () => {
    const { root: element } = menu('toolbox-popover', true);

    expect(declared(element, '--blok-insert-menu-row')).toEqual(['always: 28px']);
    expect(declared(element, '--blok-insert-menu-max-height')).toEqual(['always: 400px']);
  });

  it('takes both tokens on a desktop, and only when open for the height', () => {
    const open = menu('toolbox-popover', true);
    const closed = menu('toolbox-popover', false);

    expect(declared(open.root, '--blok-menu-row')).toContain('(min-width: 651px): var(--blok-insert-menu-row)');
    expect(declared(open.card, 'max-height')).toEqual(['(min-width: 651px): min(var(--blok-insert-menu-max-height), calc(100dvh - 16px))']);
    expect(declared(closed.card, 'max-height')).toEqual([]);
  });

  it('leaves every other menu on the shared row', () => {
    expect(declared(menu('block-tunes-popover', true).root, '--blok-menu-row')).toEqual(['always: 28px']);
  });
});
