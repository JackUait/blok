import { describe, it, expect } from 'vitest';
import { BUILT_IN_BLOCKS } from './blocks-data';
import { BLOCK_ICONS } from './block-icons';
import { SAMPLES } from './samples';
import en from '../../../../../i18n/en.json';
import { defaultBlockTools } from '../../../../../../../src/tools/index';
import * as icons from '../../../../../../../src/components/icons/index';

const oneLine = (svg: string): string => svg.replace(/\s+/g, ' ').trim();

describe('the built-in blocks the card lists', () => {
  it('are exactly the blocks Blok ships by default', () => {
    expect(BUILT_IN_BLOCKS.map((block) => block.tool).sort()).toEqual(Object.keys(defaultBlockTools).sort());
  });

  it('lists no block twice', () => {
    expect(new Set(BUILT_IN_BLOCKS.map((block) => block.tool)).size).toBe(BUILT_IN_BLOCKS.length);
  });

  it('has a name and a line for every block', () => {
    const strings: Record<string, { name: string; what: string }> = en.home.blocksCard.blocks;

    for (const { tool } of BUILT_IN_BLOCKS) {
      expect(strings[tool]?.name, tool).toBeTruthy();
      expect(strings[tool]?.what, tool).toBeTruthy();
    }
    expect(Object.keys(strings).sort()).toEqual(BUILT_IN_BLOCKS.map((block) => block.tool).sort());
  });

  it('has a sample document that holds the block itself', () => {
    for (const { tool } of BUILT_IN_BLOCKS) {
      expect(SAMPLES[tool]?.().some((block) => block.type === tool), tool).toBe(true);
    }
  });

  it('draws every block with Blok’s own icon', () => {
    const source: Record<string, unknown> = icons;

    for (const [name, svg] of Object.entries(BLOCK_ICONS)) {
      const real = source[name];

      expect(typeof real === 'string' ? oneLine(real) : real, name).toBe(svg);
    }
  });

  it('keeps sample files inside the site', () => {
    const urls = JSON.stringify(BUILT_IN_BLOCKS.map(({ tool }) => SAMPLES[tool]())).match(/"(?:url|image|favicon|coverUrl)":"[^"]+"/g) ?? [];
    const files = urls.filter((entry) => !entry.startsWith('"url":"https://github.com/'));

    expect(files.length).toBeGreaterThan(0);
    for (const entry of files) expect(entry).toMatch(/":"\/samples\/blocks\/[\w.-]+"$/);
  });
});
