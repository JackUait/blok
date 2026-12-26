import { relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { staticClosure } from '../../../helpers/static-closure';

const repoRoot = resolve(__dirname, '../../../../../');
const shell = resolve(repoRoot, 'src/components/modules/paste/index.ts');

/** The paste pipeline loads on the first paste, so the editor's boot code must not reach it. */
const PIPELINE = [
  'src/components/modules/paste/engine.ts',
  'src/components/modules/paste/handlers/',
  'src/components/modules/paste/preprocess-pasted-html.ts',
  'src/components/modules/paste/notion-blocks-v3.ts',
  'src/components/modules/paste/next-space-blocks.ts',
  'src/components/modules/paste/html-import.ts',
  'src/markdown/markdown-handler.ts',
  'src/shared/embed-registry.ts',
];

describe('paste engine boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the paste pipeline out of the Paste module static imports', () => {
    const reached = [...staticClosure([shell])].map(file => relative(repoRoot, file));

    expect(reached.filter(file => PIPELINE.some(part => file.startsWith(part)))).toEqual([]);
  });
});
