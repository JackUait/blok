import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_KEY,
  SITE,
  buildPayload,
  urlsFromSitemap,
  writeKeyFile,
} from '../../../scripts/indexnow.mjs';

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://blokeditor.com/</loc><lastmod>2026-12-09</lastmod></url>
  <url><loc>https://blokeditor.com/docs/quick-start/</loc></url>
  <url><loc>https://blokeditor.com/next/docs/</loc></url>
  <url><loc>https://example.com/elsewhere/</loc></url>
  <url><loc>https://blokeditor.com/docs/quick-start/</loc></url>
</urlset>`;

describe('indexnow', () => {
  it('uses a key IndexNow accepts', () => {
    expect(INDEXNOW_KEY).toMatch(/^[a-zA-Z0-9-]{8,128}$/);
  });

  it('pings the shared endpoint that fans out to every IndexNow engine', () => {
    expect(INDEXNOW_ENDPOINT).toBe('https://api.indexnow.org/indexnow');
  });

  it('takes only root pages of this site from the sitemap, once each', () => {
    expect(urlsFromSitemap(SITEMAP)).toEqual([
      'https://blokeditor.com/',
      'https://blokeditor.com/docs/quick-start/',
    ]);
  });

  it('builds the payload with the key file at the site root', () => {
    const payload = buildPayload(['https://blokeditor.com/']);

    expect(payload).toEqual({
      host: 'blokeditor.com',
      key: INDEXNOW_KEY,
      keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`,
      urlList: ['https://blokeditor.com/'],
    });
  });

  it('writes the key file that keyLocation points to', () => {
    const dir = mkdtempSync(join(tmpdir(), 'indexnow-'));

    try {
      writeKeyFile(dir);
      expect(readFileSync(join(dir, `${INDEXNOW_KEY}.txt`), 'utf8')).toBe(INDEXNOW_KEY);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
