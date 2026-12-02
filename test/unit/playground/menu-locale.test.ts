import { describe, expect, it } from 'vitest';

import { localeVariants } from '../../../src/playground/menu-locale';

const EN = { 'a.color': 'Color', 'b.color': 'Color', 'c.noPlace': 'No place ({count})', 'd.group': 'Group' };
const RU = { 'a.color': 'Цвет', 'b.color': 'Цвет текста', 'c.noPlace': 'Без места ({count})' };

describe('localeVariants', () => {
  it('maps an English label to every text its keys have in the locale', () => {
    expect(localeVariants(EN, RU)('Color')).toEqual(['Цвет', 'Цвет текста', 'Color']);
  });

  it('fills a template\'s values into the locale\'s template', () => {
    expect(localeVariants(EN, RU)('No place (1)')).toEqual(['Без места (1)', 'No place (1)']);
  });

  it('keeps a text the locale does not translate, and English maps to itself', () => {
    expect(localeVariants(EN, RU)('Group')).toEqual(['Group']);
    expect(localeVariants(EN, RU)('Every block has this menu.')).toEqual(['Every block has this menu.']);
    expect(localeVariants(EN, EN)('Color')).toEqual(['Color']);
  });
});
