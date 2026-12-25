import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

const vueRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../packages/vue');

const manifest = JSON.parse(readFileSync(join(vueRoot, 'package.json'), 'utf-8')) as {
  exports: Record<string, Record<string, string>>;
};

const importsOf = (file: string): string[] => {
  const code = readFileSync(join(vueRoot, 'dist', file), 'utf-8');
  const found = [...code.matchAll(/(?:from\s*|import\s*|require\(\s*)["']([^"']+)["']/g)].map((match) => match[1]);

  return [...new Set(found)].sort();
};

describe('@bloklabs/vue/view package output', () => {
  it('names files that ship', () => {
    const entry = manifest.exports['./view'];

    expect(entry).toEqual({
      types: './types/view.d.ts',
      import: './dist/view.mjs',
      require: './dist/view.cjs',
    });
    expect(Object.values(entry).filter((file) => !existsSync(join(vueRoot, file)))).toEqual([]);
  });

  it.each(['view.mjs', 'view.cjs'])('%s loads the view and the locales, not the editor', (file) => {
    expect(importsOf(file)).toEqual(['@bloklabs/core/locales', '@bloklabs/core/view', 'vue']);
  });

  // A page with an import map stops on a bare import it does not list.
  it.each(['index.mjs', 'index.cjs'])('%s keeps the imports it had', (file) => {
    expect(importsOf(file).filter((name) => !['vue', '@bloklabs/core', '@bloklabs/core/adapters'].includes(name))).toEqual([]);
  });
});
