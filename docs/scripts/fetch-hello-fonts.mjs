// Fetches the fonts the home page's greetings are written in, into public/fonts/hello/.
// Run it after a greeting or a face changes: node docs/scripts/fetch-hello-fonts.mjs
//
// Each file is the subset Google Fonts itself serves for the greetings' letters (`text=`),
// so a new greeting needs a new fetch or its letters fall back to a system font.
// Each family's license is fetched from the google/fonts repository and saved beside it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const hello = join(docs, 'src', 'components', 'home', 'blocks', 'cards', 'hello');
const out = join(docs, 'public', 'fonts', 'hello');
const greetings = JSON.parse(readFileSync(join(hello, 'greetings.json'), 'utf8'));
const faces = JSON.parse(readFileSync(join(hello, 'faces.json'), 'utf8'));

// Google serves woff2 only to a browser it knows.
const AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const get = async (url, headers = {}) => {
  const res = await fetch(url, { headers });

  if (!res.ok) throw new Error(`${res.status} ${url}`);

  return res;
};

mkdirSync(out, { recursive: true });

const families = new Map();

for (const { word, face } of greetings) {
  const { family, weight, style, file } = faces[face];
  const entry = families.get(file) ?? { family, weight, style, text: new Set() };

  for (const char of word) entry.text.add(char);
  families.set(file, entry);
}

for (const [file, { family, weight, style, text }] of families) {
  const axis = style === 'italic' ? `ital,wght@1,${weight}` : `wght@${weight}`;
  const query = `family=${family.replaceAll(' ', '+')}:${axis}&text=${encodeURIComponent([...text].sort().join(''))}`;
  const css = await (await get(`https://fonts.googleapis.com/css2?${query}`, { 'User-Agent': AGENT })).text();
  const urls = [...css.matchAll(/url\(([^)]+)\) format\('woff2'\)/g)].map((match) => match[1]);

  if (urls.length !== 1) throw new Error(`${family}: expected one woff2, got ${urls.length}`);
  writeFileSync(join(out, file), Buffer.from(await (await get(urls[0])).arrayBuffer()));

  const license = await (await get(`https://raw.githubusercontent.com/google/fonts/main/ofl/${family.toLowerCase().replaceAll(' ', '')}/OFL.txt`)).text();

  if (!license.includes('SIL OPEN FONT LICENSE Version 1.1')) throw new Error(`${family}: not under the Open Font License`);
  writeFileSync(join(out, `OFL-${file.replace(/\.woff2$/, '.txt')}`), license);
  console.log(`${file}  ${family}`);
}
