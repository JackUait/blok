/**
 * Writes the Paste Lab corpus fixtures from the lab captures:
 *   test/fixtures/paste-lab/<source>.json.br  ([{ id, copyMode, flavors, expected }])
 *   test/fixtures/paste-lab/gated.json        (case id -> gated questions)
 *
 * Usage: node scripts/paste-lab-fixtures.mjs <source...> [--lab <dir>]
 * The lab lives outside the repo (default ~/Packages/.blok-undo/paste-lab).
 *
 * Captures are copied as written, every flavor kept: Blok picks between
 * flavors, so a trimmed fixture would not test the real path. The privacy scan
 * runs first and the script refuses to write anything on a hit.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(REPO_ROOT, 'test', 'fixtures', 'paste-lab');
const SOURCES = new Set(['notion', 'buildin', 'gdocs', 'markdown']);

const args = process.argv.slice(2);
const labFlag = args.indexOf('--lab');
const LAB = labFlag >= 0 ? args[labFlag + 1] : join(homedir(), 'Packages', '.blok-undo', 'paste-lab');
const sources = args.filter((a, i) => SOURCES.has(a) && args[i - 1] !== '--lab');

if (sources.length === 0) {
  console.error('usage: node scripts/paste-lab-fixtures.mjs <notion|buildin|gdocs|markdown...> [--lab <dir>]');
  process.exit(1);
}

// Mirrors the lab's oracle-fixes/privacy_scan.py. A source with known public
// ids (embed ids, spec sample emails) needs an allow entry here, with a reason.
const FAKE_UUID = /^00000000-0000-4000-8000-[0-9a-f]{12}$/i;
const EMAIL_OK = /@(example\.(com|org|net)|test\.(com|local)|users\.noreply\.github\.com)$/i;
const RULES = {
  'user-name': /jack\s*uait|jackuait|\bjack\b/gi,
  email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  workspace: /dodo\s*brands|dodobrands|dodopizza|dodois|dodo pizza|додо/gi,
  ossName: /ossName/gi,
  'signed-url': /x-amz-|[?&](token|signature|expires|sig|X-Goog-Signature)=/gi,
  'docs-guid': /docs-internal-guid-(?!00000000-0000-4000-8000-)[\w-]+/g,
  uuid: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  'compact-id': /(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/g,
};

const decodeEntities = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const safeUnescape = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

function* strings(v) {
  if (typeof v === 'string') {
    yield v;
    const t = v.trim();

    if (t.startsWith('{') || t.startsWith('[')) {
      try {
        yield* strings(JSON.parse(t));
      } catch {
        // Not JSON: already yielded as text.
      }
    }
  } else if (Array.isArray(v)) {
    for (const x of v) yield* strings(x);
  } else if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      yield k;
      yield* strings(x);
    }
  }
}

const privacyHits = (id, value) => {
  const hits = [];

  for (const s of strings(value)) {
    for (const text of new Set([s, safeUnescape(s), decodeEntities(s)])) {
      for (const [rule, rx] of Object.entries(RULES)) {
        for (const m of text.matchAll(rx)) {
          if (rule === 'uuid' && FAKE_UUID.test(m[0])) continue;
          if (rule === 'email' && EMAIL_OK.test(m[0])) continue;
          hits.push(`${id}: ${rule} ${m[0].slice(0, 80)}`);
        }
      }
    }
  }

  return hits;
};

const cases = {};
const hits = [];

for (const source of sources) {
  const dir = join(LAB, 'captures', source);
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();

  cases[source] = files.map((f) => {
    const c = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    const row = { id: c.id, copyMode: c.copyMode, flavors: c.flavors, expected: c.expected };

    hits.push(...privacyHits(c.id, row));

    return row;
  });
}

if (hits.length > 0) {
  console.error(`privacy scan: ${hits.length} hits, nothing written`);
  hits.slice(0, 40).forEach((h) => console.error(`  ${h}`));
  process.exit(1);
}

if (!existsSync(OUT_DIR)) {
  mkdirSync(OUT_DIR, { recursive: true });
}

for (const [source, rows] of Object.entries(cases)) {
  const json = Buffer.from(JSON.stringify(rows));
  const br = brotliCompressSync(json, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 24,
      [constants.BROTLI_PARAM_SIZE_HINT]: json.length,
    },
  });

  writeFileSync(join(OUT_DIR, `${source}.json.br`), br);
  console.log(`${source}: ${rows.length} cases, ${json.length} bytes -> ${br.length} bytes`);
}

const gated = JSON.parse(readFileSync(join(LAB, 'gated.json'), 'utf8'));

writeFileSync(join(OUT_DIR, 'gated.json'), `${JSON.stringify(gated.byCase, Object.keys(gated.byCase).sort(), 1)}\n`);
