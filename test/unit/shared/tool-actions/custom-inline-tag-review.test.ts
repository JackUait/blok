// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { markSanitizerConfig } from '../../../../src/components/marks/mark-engine';
import { sanitizeBlocks } from '../../../../src/components/utils/sanitizer';
import { composeToolSanitize } from '../../../../src/shared/tool-actions/runtime';
import { BUILT_IN_BLOCK_SANITIZE } from '../../../../src/shared/tool-descriptions/sanitize/blocks';
import { BUILT_IN_INLINE_SANITIZE } from '../../../../src/shared/tool-descriptions/sanitize/inline';
import { sanitizeHtmlFragment } from '../../../../src/view/sanitize';

import type { SanitizerConfig } from '../../../../types';

const isConfig = (value: unknown): value is SanitizerConfig => typeof value === 'object' && value !== null;

const inline = (): SanitizerConfig[] => Object.values(BUILT_IN_INLINE_SANITIZE).map(factory => factory());

const fieldRules = (tool: 'paragraph' | 'table', field: string, custom?: SanitizerConfig): SanitizerConfig => {
  const rules: unknown = composeToolSanitize(BUILT_IN_BLOCK_SANITIZE[tool](), custom === undefined ? inline() : [...inline(), custom])[field];

  if (typeof rules !== 'object' || rules === null) {
    throw new Error(`${tool} has no ${field} rules`);
  }

  return { ...rules };
};

/** The editor's save path: a block field's rules under the host's global sanitizer. */
const editorClean = (html: string, rules: SanitizerConfig, global: SanitizerConfig = {}): unknown =>
  sanitizeBlocks([{ tool: 'p', data: { text: html } }], { text: rules }, global)[0].data.text;

describe('custom inline tool rules on a tag the block rules: what must not change', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps a host global function rule in charge of the tag', () => {
    const global: SanitizerConfig = { u: () => ({}) };
    const html = '<u class="c">u</u>';

    expect(editorClean(html, fieldRules('paragraph', 'text', { u: { class: true } }), global))
      .toBe(editorClean(html, fieldRules('paragraph', 'text'), global));
  });

  it('keeps the block\'s own attributes when a global object rule and a custom rule share a tag', () => {
    const global: SanitizerConfig = { img: { width: true } };
    const html = '<img src="https://e.test/a.png" alt="a" style="color: red;" width="4">';

    expect(editorClean(html, fieldRules('paragraph', 'text', { img: { src: true } }), global))
      .toBe(editorClean(html, fieldRules('paragraph', 'text'), global));
  });

  it('keeps the table\'s forced link target and rel over a custom rule that allows any', () => {
    const html = '<a href="https://e.test" target="_self" rel="opener">x</a>';

    expect(sanitizeHtmlFragment(html, fieldRules('table', 'content', { a: { href: true, target: true, rel: true } })))
      .toBe('<a href="https://e.test" target="_blank" rel="nofollow">x</a>');
  });

  it('keeps the block\'s per-attribute check over a custom claim on the same attribute', () => {
    // The published types have no per-attribute function rule, but the editor sanitizer runs one.
    const own: unknown = { text: { a: { href: (value: string) => value.startsWith('https://') } } };

    if (!isConfig(own)) {
      throw new Error('not a config');
    }
    const rules: unknown = composeToolSanitize(own, [{ a: { href: true, 'data-x': true } }]).text;

    if (!isConfig(rules)) {
      throw new Error('no text rules');
    }

    expect(editorClean('<a href="http://e.test" data-x="1">x</a><a href="https://e.test">y</a>', rules))
      .toBe('<a data-x="1">x</a><a href="https://e.test">y</a>');
  });

  it('never lets a span: true tool revive data-blok-* attributes on a span the block unwraps', () => {
    expect(sanitizeHtmlFragment('<span data-blok-x="1" class="k">a</span>', fieldRules('paragraph', 'text', { span: true })))
      .toBe('<span class="k">a</span>');
  });

  it('keeps a color of the block next to a class of a function rule', () => {
    const custom = markSanitizerConfig({ tag: 'mark', className: 'hint' });

    expect(editorClean('<mark class="hint other" style="color: red; font-size: 9px">x</mark>', fieldRules('paragraph', 'text', custom)))
      .toBe('<mark class="hint" style="color: red;">x</mark>');
    expect(editorClean('<mark class="other" style="color: red;">x</mark>', fieldRules('paragraph', 'text', custom)))
      .toBe('<mark style="color: red;">x</mark>');
  });

  it('keeps the styles of a function rule next to the styles of the block', () => {
    const custom = markSanitizerConfig({ tag: 'mark', style: { 'font-weight': '700' } });

    expect(editorClean('<mark style="color: red; font-weight: 700; font-size: 9px">x</mark>', fieldRules('paragraph', 'text', custom)))
      .toBe('<mark style="color: red; font-weight: 700;">x</mark>');
  });

  it.each([['editor', editorClean], ['headless', sanitizeHtmlFragment]] as const)('writes the styles of the built-in marker once (%s)', (_, clean) => {
    expect(clean('<mark style="color: red; background-color: blue;">x</mark>', fieldRules('paragraph', 'text')))
      .toBe('<mark style="color: red; background-color: blue;">x</mark>');
  });

  it.each([['editor', editorClean], ['headless', sanitizeHtmlFragment]] as const)('writes the values a function rule cleaned, not the raw ones (%s)', (_, clean) => {
    const custom: SanitizerConfig = {
      span: (element) => {
        element.setAttribute('title', 'clean');
        element.setAttribute('class', 'hint');
        (element as HTMLElement).style.setProperty('width', '1px');

        return { title: true, class: true, style: true };
      },
    };

    expect(clean('<span title="raw" class="other" style="width: 9999px;">x</span>', fieldRules('paragraph', 'text', custom)))
      .toBe('<span title="clean" class="hint" style="width: 1px;">x</span>');
  });

  it('does not write the see-through background of the marker rule on colored text', () => {
    const html = '<mark style="color: #d44c47;">red</mark>';
    const rules = fieldRules('paragraph', 'text', markSanitizerConfig({ tag: 'mark', style: {
      color: (value: string): string => value,
      'background-color': (value: string): string => value,
    } }));
    const adding: SanitizerConfig = {
      mark: (element: Element) => {
        (element as HTMLElement).style.setProperty('background-color', 'transparent');

        return { style: true };
      },
    };

    expect(editorClean(html, fieldRules('paragraph', 'text'))).toBe(html);
    expect(editorClean(html, rules)).toBe(html);
    expect(editorClean(html, fieldRules('paragraph', 'text', adding))).toBe(html);
    expect(sanitizeHtmlFragment(html, fieldRules('paragraph', 'text', adding))).toBe(html);
  });

  it('never lets a function rule revive data-blok-* attributes', () => {
    const custom: SanitizerConfig = { span: () => ({ 'data-blok-x': true, class: true }) };

    expect(editorClean('<span data-blok-x="1" class="k">a</span>', fieldRules('paragraph', 'text', custom)))
      .toBe('<span class="k">a</span>');
  });

  it('strips a javascript: href under a custom a rule', () => {
    expect(sanitizeHtmlFragment('<a href="javascript:alert(1)" data-x="1">x</a>', fieldRules('paragraph', 'text', { a: { href: true, 'data-x': true } })))
      .not.toContain('javascript:');
    expect(editorClean('<a href="javascript:alert(1)" data-x="1">x</a>', fieldRules('paragraph', 'text', { a: { href: true, 'data-x': true } })))
      .not.toContain('javascript:');
  });
});
