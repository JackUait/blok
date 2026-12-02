/**
 * Menus page coverage law: the playground's Menus page (/menus) shows every menu in every language.
 *
 * It reads the menu geometry registry and the locale registry itself, so a new menu or language
 * shows up with no edit to the page. This test fails if the page stops reading either one.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ALL_LOCALE_CODES } from '../../../src/components/i18n/locales/catalog';
import { renderMenuGallery } from '../../../src/playground/menu-gallery';
import { MENU_SURFACES } from '../../playwright/fixtures/menu-geometry-surfaces';

const ROOT = resolve(__dirname, '../../..');

const cards = (container: HTMLElement): HTMLElement[] => [...container.querySelectorAll<HTMLElement>('[data-menu-card]')];

describe('menus page coverage law', () => {
  let container: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  it('shows a card for every menu in the menu geometry registry', () => {
    renderMenuGallery({ container, subpath: '', navigate: vi.fn(), observe: vi.fn() });

    expect(cards(container).map((card) => card.dataset.menuId)).toEqual(MENU_SURFACES.map((surface) => surface.id));
  });

  it('offers every language in the locale registry, and shows a menu in each of them', () => {
    renderMenuGallery({ container, subpath: '', navigate: vi.fn(), observe: vi.fn() });
    const options = [...container.querySelectorAll<HTMLOptionElement>('select[data-menu-locale-picker] option')].map((option) => option.value);

    expect(options).toEqual([...ALL_LOCALE_CODES]);
    renderMenuGallery({ container, subpath: `menu/${MENU_SURFACES[0].id}`, navigate: vi.fn(), observe: vi.fn() });
    expect(cards(container).map((card) => card.dataset.menuLocale)).toEqual([...ALL_LOCALE_CODES]);
  });

  it('the playground mounts the page with the registries, not a list of its own', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const call = /renderMenuGallery\(\{[\s\S]*?\}\)/.exec(html)?.[0] ?? '';

    expect(html).toMatch(/data-tab="menus"/);
    expect(html).toMatch(/VALID_PAGES = \[[^\]]*'menus'/);
    expect(call).not.toBe('');
    expect(call).not.toMatch(/surfaces|locales/);
  });

  it('the frame opens a menu by running its registry opener', () => {
    const frame = readFileSync(resolve(ROOT, 'src/playground/menus-frame.ts'), 'utf8');

    expect(frame).toMatch(/import \{ MENU_SURFACES \} from '\.\.\/\.\.\/test\/playwright\/fixtures\/menu-geometry-surfaces'/);
    expect(frame).toMatch(/surface\.open\(/);
  });
});
