import { describe, it, expect } from 'vitest';
import * as Icons from '../../../../src/components/icons';
import fixture from './size-true-drawings.fixture.json';

interface Drawing {
  /** New 20-unit drawing. Missing when the icon keeps its earlier 20-unit drawing. */
  d20?: string;
  /** The icon's own 16-unit drawing. */
  d16: string;
}

const drawings: Record<string, Drawing> = fixture;

const icon = (name: string): string => {
  const value = (Icons as Record<string, unknown>)[name];

  if (typeof value !== 'string') {
    throw new Error(`${name} is not an icon string`);
  }

  return value;
};

/** Drops whitespace between tags so layout in the source file does not matter. */
const compact = (markup: string): string => markup.replace(/>\s+</g, '><').replace(/\s+\/>/g, '/>').trim();

const inner = (svg: string): string => compact(svg).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');

const root = (svg: string): string => /^<svg[^>]*>/.exec(compact(svg))?.[0] ?? '';

const names = Object.keys(drawings);
const redrawnAt20 = names.filter((name) => drawings[name].d20 !== undefined);

describe('size-true drawings match the approved set exactly', () => {
  it('covers every icon', () => {
    const exported = Object.keys(Icons)
      .filter((name) => name.startsWith('Icon') && name.endsWith('20'))
      .map((name) => name.replace(/^Icon/, '').replace(/20$/, ''))
      .sort();

    expect(exported).toEqual([...names].sort());
  });

  it.each(redrawnAt20)('Icon%s20 carries its approved 20 drawing', (name) => {
    expect(inner(icon(`Icon${name}20`))).toBe(drawings[name].d20);
  });

  it.each(redrawnAt20)('Icon%s20 sits on the 20 canvas', (name) => {
    expect(root(icon(`Icon${name}20`))).toContain('viewBox="0 0 20 20"');
  });

  it.each(names)('Icon%s16 carries its approved 16 drawing', (name) => {
    expect(inner(icon(`Icon${name}16`))).toBe(drawings[name].d16);
  });

  it.each(names)('Icon%s16 sits on the 16 canvas', (name) => {
    expect(root(icon(`Icon${name}16`))).toBe(
      '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">'
    );
  });
});
