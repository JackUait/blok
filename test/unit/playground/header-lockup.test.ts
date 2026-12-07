import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf-8');

const lockup = (): Element => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const element = doc.querySelector('.playground-wordmark');

  if (!element) {
    throw new Error('header lockup is missing');
  }

  return element;
};

describe('playground header lockup', () => {
  it('shows Blok the character, drawn in the page', () => {
    expect(lockup().querySelector('svg [data-blok-character-part="doodle"]')).not.toBeNull();
    expect(lockup().querySelector('svg [data-blok-character-part="body"]')).not.toBeNull();
    expect(lockup().querySelector('img')).toBeNull();
  });

  it('says Playground beside him', () => {
    expect(lockup().querySelector('.playground-wordmark__title')?.textContent).toBe('Playground');
  });

  it('leads home to the editor', () => {
    expect(lockup().tagName).toBe('A');
    expect(lockup().getAttribute('href')).toBe('/editor');
  });

  it('names the release the playground runs', () => {
    expect(lockup().querySelector('#pg-header-version')).not.toBeNull();
  });
});
