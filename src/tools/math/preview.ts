import { createPreview, h } from '../../components/utils/block-preview';
import { checkLatex } from '../../shared/katex';

const SAMPLE = '\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}';

/** A text line and the real equation card under it, drawn by KaTeX. */
export const renderMathPreview = (): HTMLElement => {
  const body = h('div', { 'data-blok-math-body': '' });

  void checkLatex(SAMPLE).then(({ html }) => {
    // KaTeX output, rendered with trust off (src/shared/katex.ts).
    body.innerHTML = html;
  });

  return createPreview(
    'math',
    h('p', {}, 'The area under the bell curve:'),
    h('div', { 'data-blok-math': '' }, h('div', { 'data-blok-math-card': '' }, body))
  );
};
