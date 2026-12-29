import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/** Value imports and re-exports only: `import type` is erased and `import()` is a separate chunk. */
const STATIC_SPECIFIER = /(?:^|[;\n])\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/g;

const resolveSource = (from: string, specifier: string): string | null => {
  const base = resolve(dirname(from), specifier);

  return [`${base}.ts`, resolve(base, 'index.ts'), base].find(path => path.endsWith('.ts') && existsSync(path)) ?? null;
};

/** Source files that load as soon as the entries do. */
export const staticClosure = (entries: string[]): Set<string> => {
  const seen = new Set<string>();
  const queue = [...entries];

  while (queue.length > 0) {
    const file = queue.pop();

    if (file === undefined || seen.has(file)) {
      continue;
    }
    seen.add(file);
    const next = [...readFileSync(file, 'utf-8').matchAll(STATIC_SPECIFIER)]
      .map(match => (match[1] === undefined ? null : resolveSource(file, match[1])))
      .filter((path): path is string => path !== null);

    queue.push(...next);
  }

  return seen;
};
