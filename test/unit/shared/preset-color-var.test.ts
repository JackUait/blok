import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { colorVarName, parsePresetColorVar, upgradeLegacyColorVars } from '../../../src/shared/color-presets';
import { resolvePresetColorVars } from '../../../src/components/shared/resolve-preset-colors';
import { migrateMarkColors } from '../../../src/components/utils/color-migration';
import { cellTextColor } from '../../../src/shared/text-on-fill';

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('preset color tokens in saved data', () => {
  it('writes the Notion role token for a preset', () => {
    expect(colorVarName('red', 'text')).toBe('var(--blok-red-text-soft)');
    expect(colorVarName('red', 'bg')).toBe('var(--blok-red-fill-soft-overlay)');
  });

  it('reads the new name and the name saved before the rename', () => {
    expect(parsePresetColorVar('var(--blok-red-text-soft)')).toEqual({ name: 'red', mode: 'text' });
    expect(parsePresetColorVar('var(--blok-blue-fill-soft-overlay)')).toEqual({ name: 'blue', mode: 'bg' });
    expect(parsePresetColorVar('var(--blok-color-red-text)')).toEqual({ name: 'red', mode: 'text' });
    expect(parsePresetColorVar('var(--blok-color-blue-bg)')).toEqual({ name: 'blue', mode: 'bg' });
    expect(parsePresetColorVar('var(--blok-text-soft)')).toBeNull();
    expect(parsePresetColorVar('var(--blok-color-teal-text)')).toBeNull();
  });

  it('upgrades every old preset name in a style string', () => {
    expect(upgradeLegacyColorVars('color: var(--blok-color-red-text); background-color: var(--blok-color-gray-bg)'))
      .toBe('color: var(--blok-red-text-soft); background-color: var(--blok-gray-fill-soft-overlay)');
    expect(upgradeLegacyColorVars('color: var(--blok-color-teal-text)')).toBe('color: var(--blok-color-teal-text)');
  });

  it('upgrades old preset names on marks when a document loads', () => {
    const root = document.createElement('div');

    root.innerHTML = '<mark style="color: var(--blok-color-red-text); background-color: var(--blok-color-yellow-bg)">x</mark>';
    migrateMarkColors(root);

    const mark = root.querySelector('mark');

    expect(mark?.style.getPropertyValue('color')).toBe('var(--blok-red-text-soft)');
    expect(mark?.style.getPropertyValue('background-color')).toBe('var(--blok-yellow-fill-soft-overlay)');
  });

  it('copies both names out as the light preset literal', () => {
    expect(resolvePresetColorVars('color: var(--blok-color-red-text)')).toBe(resolvePresetColorVars('color: var(--blok-red-text-soft)'));
    expect(resolvePresetColorVars('color: var(--blok-red-text-soft)')).not.toContain('var(');
  });

  it('gives an old or new preset text on an unknown fill the deep ink token', () => {
    expect(cellTextColor('var(--blok-color-red-text)', 'var(--x)')).toBe('var(--blok-red-text-deep)');
    expect(cellTextColor('var(--blok-red-text-soft)', 'var(--x)')).toBe('var(--blok-red-text-deep)');
  });
});
