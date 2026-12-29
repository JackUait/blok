import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { compile } from '@tailwindcss/node';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../..');
const STYLES_ENTRY = resolve(REPO_ROOT, 'src/styles/main.css');
const CONTAINER_RULE = /\.(?:\\!)?container(?:\\!)?(?![\w-])/;

/** Every way the scan can read the word in code: a name, a negated name, a non-null name. */
const WORDS = ['container', '!container', 'container!'];

/**
 * Tailwind scans the source for words, and `container` is a common variable name.
 * Its rules set a width for each screen size, so they restyle the page at every
 * breakpoint, and they reach a host's own `container` elements in the editor.
 */
describe('the container class', () => {
  it('is not made by the scan of the editor sources', async () => {
    const compiler = await compile(readFileSync(STYLES_ENTRY, 'utf8'), {
      base: dirname(STYLES_ENTRY),
      onDependency: () => undefined,
    });
    const css = compiler.build([...WORDS, 'flex']);

    expect(css).toMatch(/\.flex\b/);
    expect(css).not.toMatch(CONTAINER_RULE);
  });

  it('is not in the stylesheet of the static view', () => {
    expect(readFileSync(resolve(REPO_ROOT, 'view.css'), 'utf8')).not.toMatch(CONTAINER_RULE);
  });
});
