#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WORKSPACE_ENTRY = /^\s+resolution: ".*@workspace:/m;

// Hash of yarn.lock without its workspace entries. A release rewrites their
// peer ranges, but they install no code, so the lint cache keyed on this stays
// warm across a release commit.
export function lockfileDepsHash(lockfile) {
  const entries = lockfile.split(/\n{2,}/).filter((entry) => !WORKSPACE_ENTRY.test(entry));

  return createHash('sha256').update(entries.join('\n\n')).digest('hex');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stdout.write(lockfileDepsHash(readFileSync(process.argv[2] ?? 'yarn.lock', 'utf8')));
}
