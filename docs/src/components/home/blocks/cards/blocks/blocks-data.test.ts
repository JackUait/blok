import { describe, it, expect } from 'vitest';
import { BUILT_IN_BLOCKS, CHILD_TOOLS } from './blocks-data';
import { BLOCK_ICONS } from './block-icons';
import { SAMPLES } from './samples';
import en from '../../../../../i18n/en.json';
import * as bundle from '../../../../../../../src/tools/index';
import * as icons from '../../../../../../../src/components/icons/index';

const oneLine = (svg: string): string => svg.replace(/\s+/g, ' ').trim();

describe('the built-in blocks the card lists', () => {
  it('are the blocks a writer can add, in the design’s order', () => {
    const strings: Record<string, { name: string }> = en.home.blocksCard.blocks;

    expect(BUILT_IN_BLOCKS.map((block) => strings[block.tool]?.name)).toEqual([
      'Paragraph', 'Header', 'List', 'Table', 'Toggle', 'Callout', 'Database', 'Divider', 'Spacer', 'Table of contents', 'Quote',
      'Code', 'Image', 'Columns', 'Tabs', 'Embed', 'Bookmark', 'Page', 'Page link', 'File', 'Audio', 'Video',
    ]);
  });

  it('are all tools the bundle exports, and so are the parts they are made of', () => {
    const exported: Record<string, unknown> = bundle;

    for (const { tool, exportName } of [...BUILT_IN_BLOCKS, ...CHILD_TOOLS]) {
      expect(typeof exported[exportName], `${tool}: ${exportName}`).toBe('function');
    }
  });

  it('does not list a part of another block as a block', () => {
    const listed = BUILT_IN_BLOCKS.map((block) => block.tool);

    expect(CHILD_TOOLS.map((part) => part.tool).sort()).toEqual(['column', 'database-comment', 'database-row', 'tab']);
    for (const { tool } of CHILD_TOOLS) expect(listed).not.toContain(tool);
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
