import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A jsdom bump can flip which branch a component takes (jsdom 31 started
// returning a real canvas context), and the newly reached branch then calls
// a browser global jsdom does not have. Every such global the site constructs
// must exist in the test env, native or stubbed in test/vitest.setup.ts.
const SRC_ROOT = path.dirname(fileURLToPath(import.meta.url));
const CONSTRUCTED_GLOBAL = /\bnew ([A-Z]\w*(?:Observer|Worker|Channel))\(/g;

const collectSources = (dir: string, out: string[] = []): string[] => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSources(full, out);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
};

const constructedGlobals = (): Map<string, string[]> => {
  const found = new Map<string, string[]>();
  for (const file of collectSources(SRC_ROOT)) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(CONSTRUCTED_GLOBAL)) {
      found.set(match[1], [...(found.get(match[1]) ?? []), path.relative(SRC_ROOT, file)]);
    }
  }
  return found;
};

describe('test env browser globals', () => {
  it('finds the observers the site constructs', () => {
    expect([...constructedGlobals().keys()]).toEqual(
      expect.arrayContaining(['ResizeObserver', 'IntersectionObserver', 'MutationObserver']),
    );
  });

  it.each([...constructedGlobals()])('%s exists in the test env (used by %j)', (name) => {
    expect(typeof (globalThis as Record<string, unknown>)[name]).toBe('function');
  });
});
