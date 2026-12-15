/**
 * The Google Docs pre-pass runs on every HTML paste. Its Docs-only rules
 * must leave HTML from any other source as it was.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preprocessGoogleDocsHtml } from '../../../../../src/components/modules/paste/google-docs-preprocessor';

const parse = (html: string): HTMLElement => {
  const wrapper = document.createElement('div');

  wrapper.innerHTML = html;

  return wrapper;
};

describe('Google Docs only rules stay off for other sources', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps a checkbox-role item picture as a picture', () => {
    const out = parse(preprocessGoogleDocsHtml('<ul><li role="checkbox" aria-checked="true"><img src="https://example.com/c.png" alt="x"><p>Task</p></li></ul>'));

    expect(out.querySelector('input')).toBeNull();
    expect(out.querySelector('img')).not.toBeNull();
  });





  it('keeps striking a strike run in a checkbox-role item', () => {
    const out = parse(preprocessGoogleDocsHtml('<ul><li role="checkbox" aria-checked="true"><span style="text-decoration:line-through">Done</span></li></ul>'));

    expect(out.querySelector('li')?.innerHTML).toBe('<span style="text-decoration:line-through">Done</span>');
  });

  it('does not stamp a fill from a web page paragraph background', () => {
    const out = parse(preprocessGoogleDocsHtml('<p style="background-color:#ff0000">Shaded</p><h2 style="background-color:#ff0000">H</h2>'));

    expect(out.querySelector('[data-blok-paste-fill]')).toBeNull();
  });

  it('drops a fill stamp the source wrote itself', () => {
    const out = parse(preprocessGoogleDocsHtml('<p data-blok-paste-fill="red">Forged</p>'));

    expect(out.querySelector('[data-blok-paste-fill]')).toBeNull();
  });

  it('keeps a link to a Docs heading', () => {
    const href = 'https://docs.google.com/document/d/abc123/edit?tab=t.0#heading=h.q6tcjv7ccf79';
    const out = parse(preprocessGoogleDocsHtml(`<p><a href="${href}">Section</a></p>`));

    expect(out.querySelector('a')?.getAttribute('href')).toBe(href);
  });

  it('keeps list levels', () => {
    const out = parse(preprocessGoogleDocsHtml('<ul><li aria-level="2">Deep</li></ul>'));

    expect(out.querySelector('li')?.getAttribute('aria-level')).toBe('2');
  });
});
