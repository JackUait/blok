import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CALLOUT_EMOJI_ATTR } from '../../../../../src/components/modules/paste/callout-emoji-attr';
import { CODE_LANGUAGE_ATTR } from '../../../../../src/components/modules/paste/constants';
import { preprocessRenderedMarkdown } from '../../../../../src/components/modules/paste/rendered-markdown-preprocessor';

const parse = (html: string): HTMLElement => {
  const host = document.createElement('div');

  host.innerHTML = html;

  return host;
};

const githubAlert = (kind: string, title: string): string =>
  `<div class="markdown-alert markdown-alert-${kind}" dir="auto"><p class="markdown-alert-title" dir="auto"><svg class="octicon" aria-hidden="true"></svg>${title}</p><p dir="auto">Body <code>x</code>.</p></div>`;

describe('preprocessRenderedMarkdown', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['note', 'ℹ️'],
    ['tip', '💡'],
    ['important', '❗'],
    ['warning', '⚠️'],
    ['caution', '🛑'],
  ])('turns a GitHub %s alert into a callout with its icon, without the title line', (kind, emoji) => {
    const aside = parse(preprocessRenderedMarkdown(githubAlert(kind, 'Title'))).querySelector('aside');

    expect(aside?.getAttribute(CALLOUT_EMOJI_ATTR)).toBe(emoji);
    expect(aside?.getAttribute('style')).toMatch(/background-color:\s*#/);
    expect(aside?.innerHTML).toBe('<p dir="auto">Body <code>x</code>.</p>');
  });

  it('turns a HackMD info box into a note callout', () => {
    const html = '<div class="alert alert-info part" data-startline="7" data-endline="8"><p><span>Info box</span></p></div>';
    const aside = parse(preprocessRenderedMarkdown(html)).querySelector('aside');

    expect(aside?.getAttribute(CALLOUT_EMOJI_ATTR)).toBe('ℹ️');
    expect(aside?.textContent).toBe('Info box');
  });

  it('leaves an alert box from a page that is not HackMD alone', () => {
    const html = '<div class="alert alert-info"><p>Cookie banner</p></div>';

    expect(preprocessRenderedMarkdown(html)).toBe(html);
  });

  it.each([
    ['highlight-source-js', 'js'],
    ['highlight-source-shell', 'bash'],
    ['highlight-source-python', 'python'],
  ])('reads the code language from GitHub\'s %s class', (cls, language) => {
    const html = `<div class="highlight ${cls} notranslate" dir="auto"><pre><span class="pl-k">x</span> = 1</pre><div></div></div>`;
    const pre = parse(preprocessRenderedMarkdown(html)).querySelector('pre');

    expect(pre?.getAttribute(CODE_LANGUAGE_ATTR)).toBe(language);
    expect(pre?.textContent).toBe('x = 1');
  });

  it('returns other html unchanged', () => {
    const html = '<p>plain <b>text</b></p><pre>code</pre>';

    expect(preprocessRenderedMarkdown(html)).toBe(html);
  });
});
