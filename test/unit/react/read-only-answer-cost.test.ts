import { afterEach, describe, expect, it, vi } from 'vitest';

import { expectOnlyRealAnswersAsked } from '../../helpers/adapter-read-only-cost';
import { createReactBlock } from '../../../packages/react/src/createReactBlock';

describe('a React block without a read-only answer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is not asked for one when a block above it moves', async () => {
    expect.hasAssertions();
    await expectOnlyRealAnswersAsked((answer) => createReactBlock({ type: 'custom', propSchema: {}, component: () => null, ...answer }));
  }, 60_000);
});
