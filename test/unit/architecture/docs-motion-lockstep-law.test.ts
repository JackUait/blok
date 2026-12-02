import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// framer-motion imports named exports from motion-dom and ships in lockstep with
// that package (same version). A lock that pairs them across versions breaks imports at
// build time (13.4.5 + motion-dom 13.5.0 lost `observeTimeline`).
const MOTION_FAMILY = ['framer-motion', 'motion-dom', 'motion-utils'] as const;

const lockedVersions = (lock: string, name: string): string[] => {
  const header = new RegExp(`^"${name}@npm:[^\\n]*":\\n {2}version: (\\S+)`, 'gm');

  return [...lock.matchAll(header)].map(match => match[1]);
};

const motionLockProblems = (lock: string): string[] => {
  const problems: string[] = [];

  for (const name of MOTION_FAMILY) {
    const versions = lockedVersions(lock, name);

    if (versions.length !== 1) {
      problems.push(`${name} has ${versions.length} lock entries (${versions.join(', ')}), expected 1`);
    }
  }

  const [framer] = lockedVersions(lock, 'framer-motion');
  const [dom] = lockedVersions(lock, 'motion-dom');

  if (framer !== undefined && dom !== undefined && framer !== dom) {
    problems.push(`framer-motion ${framer} is paired with motion-dom ${dom}`);
  }

  return problems;
};

const entry = (name: string, version: string): string =>
  `"${name}@npm:${version}":\n  version: ${version}\n  resolution: "${name}@npm:${version}"\n`;

describe('docs motion lockstep law', () => {
  it('keeps framer-motion and motion-dom on one shared version in docs/yarn.lock', () => {
    const lock = readFileSync(join(__dirname, '../../../docs/yarn.lock'), 'utf8');

    expect(motionLockProblems(lock)).toEqual([]);
  });

  it('flags a lock that pairs framer-motion with another motion-dom version', () => {
    const lock = entry('framer-motion', '13.4.5') + entry('motion-dom', '13.5.0') + entry('motion-utils', '13.5.0');

    expect(motionLockProblems(lock)).toEqual(['framer-motion 13.4.5 is paired with motion-dom 13.5.0']);
  });

  it('flags a second copy of a motion package', () => {
    const lock = entry('framer-motion', '14.14.0') + entry('motion-dom', '14.14.0') +
      entry('motion-utils', '14.7.0') + entry('motion-utils', '14.6.0');

    expect(motionLockProblems(lock)).toEqual(['motion-utils has 2 lock entries (14.7.0, 14.6.0), expected 1']);
  });
});
