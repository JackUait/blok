import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import splitIconsPlugin from '../../../scripts/vite-plugin-split-icons.mjs';

const PREFIX = '\0blok-icon:';

/** Splits one icons source and returns the virtual module of one export. */
const moduleOf = (dir: string, source: string, name: string): string => {
  const file = join(dir, 'icons.ts');

  writeFileSync(file, source);

  const plugin = splitIconsPlugin(file, join(dir, 'blok.ts'));

  plugin.buildStart();

  const loaded: unknown = plugin.load(PREFIX + name);

  if (typeof loaded !== 'object' || loaded === null || !('code' in loaded) || typeof loaded.code !== 'string') {
    throw new Error(`no module for ${name}`);
  }

  return loaded.code;
};

describe('split-icons build plugin', () => {
  let dir = '';

  beforeEach(() => {
    vi.clearAllMocks();
    dir = mkdtempSync(join(tmpdir(), 'blok-split-icons-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  // Each export becomes its own module. An alias names another export, which is not in scope there.
  it('imports the icon an alias points at', () => {
    const code = moduleOf(dir, 'export const IconMenu20 = `<svg/>`;\nexport const IconRowGrip20 = IconMenu20;\n', 'IconRowGrip20');

    expect(code).toContain(`import { IconMenu20 } from ${JSON.stringify(`${PREFIX}IconMenu20`)};`);
    expect(code).toContain('export const IconRowGrip20 = IconMenu20;');
  });

  // A consumer's esbuild keeps `${chevron(1)}` in a template even when nothing uses the icon, since the call could
  // return an object whose toString runs code. So an icon ships as the string the builders make, with no call left.
  it('writes an icon drawn with builders as its finished string', () => {
    const source = "const num = (v: number): string => String(v);\nconst chevron = (x: number): string => `M${num(x)}`;\nexport const IconA20 = `<path d=\"${chevron(1)}\"/>`;\n";
    const icon = moduleOf(dir, source, 'IconA20');

    expect(icon).toBe('export const IconA20 = "<path d=\\"M1\\"/>";');
  });

  it('copies the helpers a function export reaches, in source order', () => {
    const source = "const num = (v: number): string => String(v);\nconst PANEL = '<rect/>';\nconst chevron = (x: number): string => `M${num(x)}`;\nexport const buildIconA = (n: number): string => `${chevron(n)}`;\n";
    const icon = moduleOf(dir, source, 'buildIconA');

    expect(icon).not.toContain('import');
    expect(icon).not.toContain('PANEL');
    expect(icon.indexOf('const num')).toBeGreaterThanOrEqual(0);
    expect(icon.indexOf('const num')).toBeLessThan(icon.indexOf('const chevron'));
    expect(icon.indexOf('const chevron')).toBeLessThan(icon.indexOf('export const buildIconA'));
  });

  it('does not import an icon whose name is only part of another name', () => {
    const code = moduleOf(dir, 'export const IconMenu20 = `<svg/>`;\nexport const IconMenu16 = `<svg/>`;\n', 'IconMenu16');

    expect(code).not.toContain('import');
  });
});
