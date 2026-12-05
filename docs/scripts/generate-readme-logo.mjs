// Writes the README logo pictures from the same drawing the docs header uses.
// Usage: node docs/scripts/generate-readme-logo.mjs   (node 24: it imports the .ts file directly)
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readmeLogoSvg } from '../src/brand/logo-geometry.ts';

const staticDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'static');

for (const theme of ['light', 'dark']) {
  const path = join(staticDir, `blok-logo-${theme}.svg`);
  writeFileSync(path, readmeLogoSvg(theme));
  console.log(`wrote ${path}`);
}
