import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

import { shareRepeatedRules } from '../../../scripts/scope-utilities/share-repeated-rules.mjs';
import scopeUtilitiesPlugin from '../../../scripts/scope-utilities/vite-plugin-scope-utilities.mjs';

const tokens = (name: string): string => Array.from({ length: 60 }, (_, index) => `--blok-${name}-${index}:#2383e2`).join(';');
const night = tokens('night');
const contrast = tokens('contrast');
const sheet = `.a{color:red}@media (prefers-color-scheme:dark){.b{${night}}}.c{${night}}`
  + `@media (prefers-contrast:more){.d{${contrast}}}.e:before{content:"\\2022 \`$"}.f{${contrast}}.g{${night}}.h{${tokens('once')}}`;

const run = (code: string): unknown => runInNewContext(code.replace('export default ', ''));

describe('shareRepeatedRules', () => {
  it('gives the same sheet, with each long repeated block written once', () => {
    const { constants, expression } = shareRepeatedRules(sheet);
    const code = `${constants}export default ${expression};`;

    expect(run(code)).toBe(sheet);
    expect(code.split(night)).toHaveLength(2);
    expect(code.split(contrast)).toHaveLength(2);
  });

  it('leaves a sheet without such blocks one string', () => {
    const css = '.a{color:red}.b{color:red}';

    expect(shareRepeatedRules(css)).toEqual({ constants: '', expression: JSON.stringify(css) });
  });

  it('shares them in the sheets the build puts in the bundle', () => {
    const { transform } = scopeUtilitiesPlugin();
    const result = transform(`export default ${JSON.stringify(sheet)};`, '/blok/src/styles/lazy/some.css?inline');

    expect(result?.code.split(night)).toHaveLength(2);
    expect(run(result?.code ?? '')).toBe(sheet);
  });
});
