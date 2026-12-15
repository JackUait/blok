#!/usr/bin/env node
/**
 * Writes the paste lab corpus fixtures, test/fixtures/paste-lab/<source>.json.br,
 * from the lab's captures: { id, copyMode, flavors, expected } for every case.
 *
 * Usage: node scripts/paste-lab-fixtures.mjs [--lab <dir>] <source>...
 *
 * Runs a privacy scan first and writes nothing on any hit. A hit that is public
 * sample data goes in test/fixtures/paste-lab/privacy-allow.json with a reason.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'test/fixtures/paste-lab');
const args = process.argv.slice(2);
const labAt = args.indexOf('--lab');
const lab = labAt >= 0 ? args[labAt + 1] : join(homedir(), 'Packages/.blok-undo/paste-lab');
const sources = args.filter((_, i) => labAt < 0 || (i !== labAt && i !== labAt + 1));

if (sources.length === 0) {
  console.error('usage: node scripts/paste-lab-fixtures.mjs [--lab <dir>] <source>...');
  process.exit(2);
}

// Same rules as the lab's oracle-fixes/privacy_scan.py.
const RULES = {
  'user-name': /jack\s*uait|jackuait|\bjack\b/gi,
  email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  workspace: /dodo\s*brands|dodobrands|dodopizza|dodois|dodo pizza|додо/gi,
  'signed-url': /x-amz-|[?&](?:token|signature|expires|sig|X-Goog-Signature)=/gi,
  'docs-guid': /docs-internal-guid-(?!00000000-0000-4000-8000-)[\w-]+/g,
  uuid: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  'notion-compact-id': /(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/g,
};
// The scrubbed fakes, in dashed and compact form.
const FAKE = /^00000000-?0000-?4000-?8000-?[0-9a-f]{12}$/i;
const EMAIL_OK = /@(?:example\.(?:com|org|net)|test\.(?:com|local)|users\.noreply\.github\.com)$/i;
const allow = JSON.parse(readFileSync(join(outDir, 'privacy-allow.json'), 'utf8'));
const allowed = new Set(allow.values.map((entry) => entry.value));

const decodeHtml = (text) => text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|amp|lt|gt|quot|#39);/gi, (match, dec, hex) => {
  if (dec) return String.fromCodePoint(Number(dec));
  if (hex) return String.fromCodePoint(parseInt(hex, 16));
  return { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[match.toLowerCase()];
});

const safeDecodeUri = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Every string in a value, JSON inside strings opened too. */
function* strings(value) {
  if (typeof value === 'string') {
    yield value;
    const trimmed = value.trim();

    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        yield* strings(JSON.parse(trimmed));
      } catch {
        // Not JSON.
      }
    }
  } else if (Array.isArray(value)) {
    for (const item of value) yield* strings(item);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      yield key;
      yield* strings(item);
    }
  }
}

const scan = (cases) => {
  const hits = [];

  for (const entry of cases) {
    for (const text of strings(entry)) {
      for (const form of new Set([text, safeDecodeUri(text), decodeHtml(text)])) {
        for (const [rule, pattern] of Object.entries(RULES)) {
          for (const match of form.matchAll(pattern)) {
            const value = match[0];

            if (FAKE.test(value) || allowed.has(value) || (rule === 'email' && EMAIL_OK.test(value))) continue;
            hits.push(`${entry.id}: ${rule} ${value.slice(0, 80)}`);
          }
        }
      }
    }
  }

  return [...new Set(hits)];
};

mkdirSync(outDir, { recursive: true });

for (const source of sources) {
  const dir = join(lab, 'captures', source);
  const cases = readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')))
    .map(({ id, copyMode, flavors, expected }) => ({ id, copyMode, flavors, expected }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const hits = scan(cases);

  if (hits.length > 0) {
    console.error(`${source}: privacy scan found ${hits.length} hit(s), nothing written:\n${hits.slice(0, 40).join('\n')}`);
    process.exit(1);
  }
  const packed = brotliCompressSync(Buffer.from(JSON.stringify(cases)), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });

  writeFileSync(join(outDir, `${source}.json.br`), packed);
  console.log(`${source}: ${cases.length} cases, ${packed.length} bytes`);
}
