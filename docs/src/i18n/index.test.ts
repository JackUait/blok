import { describe, it, expect } from 'vitest';
import { getTranslation } from './index';
import en from './en.json';

describe('getTranslation', () => {
  it('resolves a nested key to its leaf string', () => {
    expect(getTranslation('en', 'changelog.title')).toBe(en.changelog.title);
  });

  it('returns the key itself when nothing resolves', () => {
    expect(getTranslation('en', 'definitely.not.a.key')).toBe('definitely.not.a.key');
  });

  // A missing segment must not resolve against a shallower ancestor: every
  // per-property lookup would collapse onto the section's own `description`.
  // The segment is one no translator can ever fill in.
  const ANCESTOR_LEAK_KEY = 'api.blockApi.__missing__.id.description';

  it('does not resolve a missing segment against an ancestor node', () => {
    // If the section blurb were missing, the leak assertion would prove nothing.
    expect(getTranslation('en', 'api.blockApi.description')).not.toBe('api.blockApi.description');

    expect(getTranslation('en', ANCESTOR_LEAK_KEY)).toBe(ANCESTOR_LEAK_KEY);
  });

  // A key that continues past a leaf must not return that leaf.
  it('does not resolve a key that continues past a leaf string', () => {
    const key = 'changelog.title.nested';

    expect(getTranslation('en', key)).toBe(key);
  });
});
