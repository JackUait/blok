import { describe, expect, it } from 'vitest';

import { arePureRules, pureRule } from '../../../src/shared/pure-sanitize-rules';

const host = (): boolean => true;

describe('arePureRules', () => {
  it('trusts plain rules and the functions Blok marked', () => {
    expect(arePureRules({ b: true, i: {}, a: { href: true, rel: 'x' }, mark: pureRule(() => ({ style: true })) })).toBe(true);
  });

  it('never trusts a function of the host, for a tag or for one attribute', () => {
    expect(arePureRules({ b: host })).toBe(false);
    expect(arePureRules({ a: { href: host } } as never)).toBe(false);
  });
});
