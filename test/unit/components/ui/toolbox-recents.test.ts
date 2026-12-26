import { describe, expect, it } from 'vitest';

import { recentsKeyOf } from '../../../../src/components/ui/toolbox-recents';

describe('recentsKeyOf', () => {
  it('is on by default, off with false, and takes the host\'s key', () => {
    expect(recentsKeyOf(undefined)).toBe('blok-recent-blocks');
    expect(recentsKeyOf(true)).toBe('blok-recent-blocks');
    expect(recentsKeyOf(false)).toBeNull();
    expect(recentsKeyOf({ storageKey: 'host:person-1' })).toBe('host:person-1');
  });
});
