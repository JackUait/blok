import type { BlockToolDescription } from '../../../types/tools/tool-description';

export const MATH_DATA = {
  type: 'object',
  description: 'A block equation. `latex` is the TeX source, never HTML, without `$$` around it.',
  required: ['latex'],
  additionalProperties: false,
  properties: {
    latex: { type: 'string', description: 'TeX source, drawn with KaTeX in display mode, e.g. "E = mc^2".' },
  },
};

export const describeMath = (_config: Record<string, unknown> = {}): BlockToolDescription => ({
  summary: 'A math equation on its own line, written in TeX and drawn centered.',
  guidance: '`latex` is raw TeX such as "\\frac{a}{b}", without `$$` around it. KaTeX draws it; a source that does not parse shows its error.',
  data: MATH_DATA,
  inputFields: [],
  defaultData: { latex: '' },
  examples: [{ latex: '\\sum_{i=1}^n i = \\frac{n(n+1)}{2}' }],
  findFields: ['latex'],
});
