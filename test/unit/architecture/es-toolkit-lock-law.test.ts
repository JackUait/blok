import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Below 1.53.1, `template` in es-toolkit/compat runs attacker-controlled options as code.
// Mermaid ships es-toolkit to our users, so every locked copy must be patched.
const FIRST_PATCHED = [1, 53, 1];

const lockedVersions = readFileSync(resolve(__dirname, '../../../yarn.lock'), 'utf8')
  .split(/\n\n/)
  .filter((block) => block.startsWith('"es-toolkit@'))
  .map((block) => /^ {2}version: (.+)$/m.exec(block)?.[1] ?? '');

const isPatched = (version: string): boolean => {
  const parts = version.split('.').map(Number);
  const difference = FIRST_PATCHED.map((part, index) => parts[index] - part).find((delta) => delta !== 0) ?? 0;

  return difference >= 0;
};

describe('es-toolkit lock law', () => {
  it('locks at least one copy', () => {
    expect(lockedVersions).not.toHaveLength(0);
  });

  it('locks no copy with the template code injection', () => {
    expect(lockedVersions.filter((version) => !isPatched(version))).toEqual([]);
  });
});
