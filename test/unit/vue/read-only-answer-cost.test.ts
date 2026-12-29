import { afterEach, describe, expect, it, vi } from 'vitest';

import { expectOnlyRealAnswersAsked } from '../../helpers/adapter-read-only-cost';
import { createVueBlock } from '../../../packages/vue/src/createVueBlock';

describe('a Vue block without a read-only answer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is not asked for one when a block above it moves', async () => {
    expect.hasAssertions();
    await expectOnlyRealAnswersAsked((answer) => createVueBlock({ type: 'custom', propSchema: {}, setup: () => () => null, ...answer }));
  }, 60_000);
});
