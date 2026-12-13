import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'blocks-live.css'), 'utf8');
const rule = /\n\.live-more \{([^}]*)\}/.exec(CSS)?.[1] ?? '';

// The grid already puts 16px between blocks; the line needs more air before the slider.
describe('the line under the live editor', () => {
  it('sits on the right edge of the tile', () => {
    expect(rule).toMatch(/text-align:\s*right/);
  });

  it('keeps clear of the block below it', () => {
    expect(Number(/margin:\s*0 0 (\d+)px/.exec(rule)?.[1])).toBeGreaterThanOrEqual(24);
  });
});
