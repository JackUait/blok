/**
 * The playground's Mascots page: the saved 3D looks of Blok, live in a frame.
 * Reads index.html and the frame, since jsdom runs neither CSS nor WebGL.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderMascotGallery } from '../../../src/playground/mascot-gallery';

const root = resolve(__dirname, '../../..');
const html = readFileSync(resolve(root, 'index.html'), 'utf-8');
const frame = readFileSync(resolve(root, 'src/playground/mascots-frame.html'), 'utf-8');
const doc = new DOMParser().parseFromString(html, 'text/html');

describe('playground Mascots page — shell', () => {
  it('has a Mascots tab that leads to /mascots', () => {
    const tab = doc.querySelector('.playground-nav [data-tab="mascots"]');

    expect(tab?.getAttribute('href')).toBe('/mascots');
    expect(tab?.getAttribute('aria-controls')).toBe('tab-mascots');
    expect(tab?.textContent).toBe('Mascots');
  });

  it('gives the page a sheet of its own, hidden until opened', () => {
    const panel = doc.getElementById('tab-mascots');

    expect(panel?.getAttribute('role')).toBe('tabpanel');
    expect(panel?.classList.contains('hidden')).toBe(true);
    expect(panel?.querySelector('#mascot-gallery.pg-sheet')).not.toBeNull();
  });

  it('routes /mascots to the page and shows it only there', () => {
    expect(html).toMatch(/const VALID_PAGES = \[[^\]]*'mascots'[^\]]*\]/);
    expect(html).toContain("document.getElementById('tab-mascots').classList.toggle('hidden', page !== 'mascots');");
  });
});

describe('playground Mascots page — gallery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('mounts a heading and one frame with the saved mascots', () => {
    const container = document.createElement('div');

    document.body.append(container);
    renderMascotGallery({ container });

    const frames = container.querySelectorAll('iframe');

    expect(container.querySelector('h2')?.textContent).toBe('Mascots');
    expect(frames).toHaveLength(1);
    expect(frames[0].getAttribute('src')).toBe('/src/playground/mascots-frame.html');
    expect(frames[0].title).toBe('Saved 3D looks of Blok');
  });

  it('sends no referrer from the frame', () => {
    const container = document.createElement('div');

    renderMascotGallery({ container });

    expect(container.querySelector('iframe')?.getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('keeps the four saved looks, the favorite first, all in blue', () => {
    const saved = [...frame.matchAll(/\{ look: '(\w+)', name: '([^']+)', color: '(\w+)'/g)].map((m) => [m[1], m[2], m[3]]);

    expect(saved).toEqual([
      ['stickers', 'Stickers and scratches', 'blue'],
      ['fur', 'Furry', 'blue'],
      ['jelly', 'Jelly', 'blue'],
      ['dipped', 'Dipped', 'blue'],
    ]);
  });
});
