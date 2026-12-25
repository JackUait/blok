import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import postcss from 'postcss';
import { beforeEach, describe, expect, it } from 'vitest';

import { PHONE_PARTS, renderMobileGallery } from '../../../src/playground/mobile-gallery';

const tokens = new Map<string, string>();

postcss.parse(readFileSync(resolve(__dirname, '../../../src/styles/phone-tokens.css'), 'utf8')).walkDecls(/^--/, ({ prop, value }) => { tokens.set(prop, value); });

describe('playground Mobile page', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = document.createElement('div');
    renderMobileGallery(container, readFileSync(resolve(__dirname, '../../../src/styles/phone-tokens.css'), 'utf8'));
  });

  it('shows every phone and finger token with its value and its job', () => {
    const rows = [...container.querySelectorAll('[data-token]')];

    expect(rows.map((row) => [row.getAttribute('data-token'), row.querySelector('[data-value]')?.textContent])).toEqual([...tokens]);
    expect(rows.filter((row) => (row.querySelector('[data-job]')?.textContent ?? '').length < 5).map((row) => row.getAttribute('data-token'))).toEqual([]);
  });

  it('shows each part live in a frame as wide as a phone, light and dark', () => {
    const frames = [...container.querySelectorAll('iframe')];

    expect(frames).toHaveLength(PHONE_PARTS.length * 2);
    expect(new Set(frames.map((frame) => frame.width))).toEqual(new Set(['390']));
    expect(frames.every((frame) => frame.title.length > 0 && frame.getAttribute('loading') === 'lazy')).toBe(true);
  });
});
