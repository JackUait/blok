import { describe, expect, it } from 'vitest';

import { DESIGN_SECTIONS, parseRoute, sectionPath } from '../../../src/playground/route';

describe('playground route', () => {
  it('lists the Design System sections in tab order', () => {
    expect(DESIGN_SECTIONS).toEqual(['icons', 'colors', 'rounding', 'spacing', 'highlights', 'selection', 'mobile', 'previews', 'menus', 'mascots', 'hints']);
  });

  it('opens the first section on a bare /design-system', () => {
    expect(parseRoute('/design-system')).toEqual({ page: 'design-system', section: 'icons', subpath: '', canonical: '/design-system/icons' });
  });

  it('reads the section and keeps the rest as its subpath', () => {
    expect(parseRoute('/design-system/menus/menu/toolbox')).toEqual({
      page: 'design-system', section: 'menus', subpath: 'menu/toolbox', canonical: null,
    });
  });

  it('sends an old section URL to its Design System address', () => {
    expect(parseRoute('/menus/ru')).toEqual({ page: 'design-system', section: 'menus', subpath: 'ru', canonical: '/design-system/menus/ru' });
    expect(parseRoute('/mascots/')).toEqual({ page: 'design-system', section: 'mascots', subpath: '', canonical: '/design-system/mascots' });
  });

  it('falls back to the first section on an unknown one', () => {
    expect(parseRoute('/design-system/nope')).toEqual({ page: 'design-system', section: 'icons', subpath: '', canonical: '/design-system/icons' });
  });

  it('keeps the editor and block states pages as they are', () => {
    expect(parseRoute('/block-states/table')).toEqual({ page: 'block-states', section: null, subpath: 'table', canonical: null });
    expect(parseRoute('/editor')).toEqual({ page: 'editor', section: null, subpath: '', canonical: null });
    expect(parseRoute('/page/abc')).toEqual({ page: 'editor', section: null, subpath: '', canonical: null });
  });

  it('opens the Highlights section', () => {
    expect(parseRoute('/design-system/highlights')).toEqual({ page: 'design-system', section: 'highlights', subpath: '', canonical: null });
  });

  it('opens the Selection section', () => {
    expect(parseRoute('/design-system/selection')).toEqual({ page: 'design-system', section: 'selection', subpath: '', canonical: null });
  });

  it('builds a section path', () => {
    expect(sectionPath('icons', '')).toBe('/design-system/icons');
    expect(sectionPath('menus', 'ru')).toBe('/design-system/menus/ru');
  });
});
