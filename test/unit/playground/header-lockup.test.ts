import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../..');
const html = readFileSync(resolve(root, 'index.html'), 'utf-8');

const lockup = (): Element => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const element = doc.querySelector('.playground-wordmark');

  if (!element) {
    throw new Error('header lockup is missing');
  }

  return element;
};

describe('playground header lockup', () => {
  it('shows the Blok logo, one picture per theme', () => {
    const sources = [...lockup().querySelectorAll('img')].map((img) => img.getAttribute('src') ?? '');

    expect(sources).toEqual(['/blok-logo-light.svg', '/blok-logo-dark.svg']);
    for (const src of sources) {
      expect(existsSync(resolve(root, 'public', src.slice(1)))).toBe(true);
    }
  });

  // The logo already says "Blok".
  it('does not spell the name again beside the logo', () => {
    expect(lockup().querySelector('.playground-wordmark__name')).toBeNull();
  });

  it('leads home to the editor', () => {
    expect(lockup().tagName).toBe('A');
    expect(lockup().getAttribute('href')).toBe('/editor');
  });

  it('names the release the playground runs', () => {
    expect(lockup().querySelector('#pg-header-version')).not.toBeNull();
  });
});
