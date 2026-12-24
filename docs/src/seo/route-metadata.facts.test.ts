import { describe, expect, it } from 'vitest';
import { DOCUMENTED_TOOL_ROUTE_PATHS, TOOLS_SIDEBAR_SECTIONS } from '../components/tools/tools-data';
import { getRouteMetadata } from './route-metadata';

// Search copy must match what the code and the page actually say.

describe('saved-format field names in route metadata', () => {
  // Saver writes `parent`/`content` (src/components/modules/saver.ts, OutputBlockData
  // in types/data-formats/output-data.d.ts). `parentId`/`contentIds` are the live
  // block and useBlocks names, not the saved JSON.
  for (const id of ['concepts', 'output-data', 'block-data']) {
    it(`/docs/${id} does not call the saved fields parentId/contentIds`, () => {
      const description = getRouteMetadata(`/docs/${id}`)?.description ?? '';

      expect(description).not.toMatch(/parentId|contentIds/);
    });
  }

  for (const id of ['output-data', 'block-data']) {
    it(`/docs/${id} names the saved fields parent and content`, () => {
      const description = getRouteMetadata(`/docs/${id}`)?.description ?? '';

      expect(description).toMatch(/\bparent\b/);
      expect(description).toMatch(/\bcontent\b/);
    });
  }
});

describe('tool route descriptions and saved field names', () => {
  // A tool description reads as what the block is and stores. The saved JSON
  // uses `parent`/`content`; `parentId`/`contentIds` are live names only.
  for (const path of DOCUMENTED_TOOL_ROUTE_PATHS) {
    it(`${path} does not name parentId/contentIds`, () => {
      expect(getRouteMetadata(path)?.description ?? '').not.toMatch(/parentId|contentIds/);
    });
  }
});

describe('concepts description and inline markup', () => {
  // Text fields save inline HTML (paragraph save() returns innerHTML; underline wraps in <u>).
  it('does not claim the document holds no HTML', () => {
    expect(getRouteMetadata('/docs/concepts')?.description).not.toMatch(/no HTML/i);
  });

  it('says inline text may carry markup', () => {
    expect(getRouteMetadata('/docs/concepts')?.description).toMatch(/inline/i);
  });
});

describe('tool count on /docs', () => {
  const total = DOCUMENTED_TOOL_ROUTE_PATHS.length;

  it('matches the sidebar', () => {
    const sidebarTotal = TOOLS_SIDEBAR_SECTIONS.reduce((sum, section) => sum + section.links.length, 0);

    expect(total).toBe(sidebarTotal);
  });

  it('states the documented tool count', () => {
    expect(getRouteMetadata('/docs')?.description).toContain(`${total} built-in`);
  });
});

describe('/migration names only what the page guides', () => {
  it('/migration names Editor.js and no other editor', () => {
    const meta = getRouteMetadata('/migration');

    expect(meta?.title).toContain('Editor.js');
    expect(meta?.description).toContain('Editor.js');
    expect(`${meta?.title} ${meta?.description}`).not.toMatch(/TipTap|Quill/i);
  });
});

describe('/docs/blok-editor covers every adapter', () => {
  it('title, h1 and description name React, Vue, Svelte, Solid and Angular', () => {
    const meta = getRouteMetadata('/docs/blok-editor');

    for (const framework of ['React', 'Vue', 'Svelte', 'Solid', 'Angular']) {
      expect(meta?.title).toContain(framework);
      expect(meta?.h1).toContain(framework);
      expect(meta?.description).toContain(framework);
    }
  });

  it('does not name React-only props or a ref API in the description', () => {
    expect(getRouteMetadata('/docs/blok-editor')?.description).not.toMatch(/onChange|onSave|\bref\b/);
  });
});
