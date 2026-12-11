#!/usr/bin/env node
// IndexNow for blokeditor.com. One ping reaches Bing, Yandex, Seznam, Naver,
// Yep and others; Google does not take part.
//
//   node scripts/indexnow.mjs --write-key <site dir>   put the key file in the artifact
//   node scripts/indexnow.mjs --ping                   send the live root sitemap's pages
//
// The key is public by design: engines read it back from keyLocation to prove
// the ping came from the site's owner. Changing it means every engine must see
// the new file deployed before the next ping, or the ping fails with 403.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE = 'https://blokeditor.com';
export const INDEXNOW_KEY = '8b9484bc550bd0e490fed46e03febb1c';
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

const HOST = new URL(SITE).host;

/** Root pages of this site in sitemap order, without duplicates. /next/ is noindex. */
export const urlsFromSitemap = (xml) => {
  const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((match) => match[1]);
  const own = locs.filter((url) => {
    const parsed = new URL(url);

    return parsed.host === HOST && !parsed.pathname.startsWith('/next/');
  });

  return [...new Set(own)];
};

export const buildPayload = (urlList) => ({
  host: HOST,
  key: INDEXNOW_KEY,
  keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`,
  urlList,
});

export const writeKeyFile = (dir) => {
  writeFileSync(join(dir, `${INDEXNOW_KEY}.txt`), INDEXNOW_KEY);
};

const ping = async () => {
  const sitemap = await fetch(`${SITE}/sitemap.xml`);

  if (!sitemap.ok) throw new Error(`sitemap.xml answered ${sitemap.status}`);

  const urls = urlsFromSitemap(await sitemap.text());

  if (urls.length === 0) throw new Error('sitemap.xml lists no root pages');

  const response = await fetch(INDEXNOW_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(buildPayload(urls)),
  });

  // 200 and 202 both mean accepted; 202 means the key is still being checked.
  if (response.status !== 200 && response.status !== 202) {
    throw new Error(`IndexNow answered ${response.status}: ${await response.text()}`);
  }

  console.log(`IndexNow accepted ${urls.length} URLs (${response.status}).`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [flag, dir] = process.argv.slice(2);

  if (flag === '--write-key' && dir !== undefined) {
    writeKeyFile(dir);
  } else if (flag === '--ping') {
    await ping();
  } else {
    console.error('Usage: indexnow.mjs --write-key <dir> | --ping');
    process.exit(1);
  }
}
