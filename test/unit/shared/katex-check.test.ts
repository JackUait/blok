import { describe, it, expect } from 'vitest';

import { checkLatex } from '../../../src/shared/katex';

describe('checkLatex', () => {
  it('renders valid LaTeX in display mode', async () => {
    const result = await checkLatex('E = mc^2');

    expect(result.error).toBeNull();
    expect(result.html).toContain('katex-display');
    expect(result.html).toContain('<annotation encoding="application/x-tex">E = mc^2</annotation>');
  });

  it('reports a parse error without the "KaTeX parse error: " prefix', async () => {
    const result = await checkLatex('\\frac{1}{');

    expect(result.error).toBe('Unexpected end of input in a macro argument, expected \'}\' at end of input: \\frac{1}{');
    expect(result.html).toBe('');
  });

  it('keeps the hardening: \\href is refused, not rendered as a link', async () => {
    const result = await checkLatex('\\href{javascript:alert(1)}{x}');

    expect(result.html).not.toMatch(/<a\b|href=/);
  });

  it('treats an empty source as valid', async () => {
    const result = await checkLatex('');

    expect(result.error).toBeNull();
  });
});
