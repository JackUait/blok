/**
 * Law: code that runs once per block starts no timer of its own.
 *
 * 4,000 blocks that change together would end in 4,000 tasks, and what watches
 * the page then works once per block. If this fails, use `delayTogether` from
 * `src/components/utils/delay-together.ts`. Add a file below only when its
 * timer does not grow with the number of blocks.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');

/** Code that runs for each block. */
const SCANNED = [
  'src/components/block',
  'src/components/modules/blockManager',
  'src/components/modules/yjs',
  'src/components/modules/blockSelection.ts',
  'src/components/modules/crossBlockSelection.ts',
  'src/components/modules/modificationsObserver.ts',
  'src/components/utils/block-neighbors.ts',
  'src/components/utils/flash-block.ts',
  'src/components/utils/reveal-block.ts',
];

/** Files with timers, how many, and why they do not grow with the blocks. */
const ALLOWED: Record<string, [count: number, why: string]> = {
  'src/components/block/insert-caret.ts': [1, 'the one block a person inserts with the caret'],
  'src/components/modules/blockManager/shortcuts.ts': [1, 'once per editor'],
  'src/components/modules/blockManager/yjs-sync.ts': [1, 'one shared flag ends the task'],
  'src/components/modules/blockSelection.ts': [1, 'one announcement'],
  'src/components/modules/modificationsObserver.ts': [1, 'one batch for all blocks'],
  'src/components/modules/yjs/undo-history.ts': [1, 'one shared flag ends the task'],
  // Grows with the blocks that change together. Not moved yet: each window keeps typed text.
  'src/components/modules/yjs/write-buffer.ts': [1, 'known exception'],
  'src/components/utils/reveal-block.ts': [2, 'the one block that is shown'],
};

const withoutComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '');

const timersIn = (code: string): number => (withoutComments(code).match(/\b(setTimeout|setInterval)\s*\(/g) ?? []).length;

const filesIn = (path: string): string[] => (statSync(join(ROOT, path)).isDirectory()
  ? readdirSync(join(ROOT, path), { recursive: true, encoding: 'utf8' })
    .map((file) => join(path, file).split('\\').join('/'))
    .filter((file) => file.endsWith('.ts'))
  : [ path ]);

describe('block timer law', () => {
  it('starts no timer per block', () => {
    const found = Object.fromEntries(SCANNED.flatMap(filesIn)
      .map((file): [string, number] => [file, timersIn(readFileSync(join(ROOT, file), 'utf8'))])
      .filter(([, count]) => count > 0));

    expect(found).toEqual(Object.fromEntries(Object.entries(ALLOWED).map(([file, [ count ]]) => [file, count])));
  });

  it('sees a timer however it is called, and not one in a comment or a type', () => {
    expect(timersIn('window.setTimeout(run, 5); setInterval(run, 5);')).toBe(2);
    expect(timersIn('// setTimeout(run)\n/** setTimeout(run) */ const timer: ReturnType<typeof setTimeout> | null = null;')).toBe(0);
  });
});
