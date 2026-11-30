/**
 * Vitest's fsModuleCache never prunes stale entries, so it grows without bound
 * inside node_modules. Every vitest config must turn it off.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../..');
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.yarn', '.mutation-state']);
const CONFIG_NAME = /^vitest\.(config|mutation\.config)\.(ts|mts|js|mjs)$/;

const findConfigs = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);

    if (statSync(full).isDirectory()) {
      return SKIP_DIRS.has(name) || name.startsWith('.') ? [] : findConfigs(full);
    }

    return CONFIG_NAME.test(name) ? [full] : [];
  });

describe('vitest fsModuleCache law', () => {
  const configs = findConfigs(REPO_ROOT);

  it('finds the vitest configs', () => {
    expect(configs.length).toBeGreaterThan(0);
  });

  it.each(configs.map((file) => [relative(REPO_ROOT, file), file]))('%s disables fsModuleCache', (_name, file) => {
    expect(readFileSync(file, 'utf-8')).toMatch(/fsModuleCache:\s*false/);
  });
});
