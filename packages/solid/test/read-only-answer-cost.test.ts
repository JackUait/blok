import { afterEach, describe, expect, it, vi } from 'vitest';

import { expectOnlyRealAnswersAsked } from '../../../test/helpers/adapter-read-only-cost';
import { createSolidBlock } from '../src/createSolidBlock';

describe('a Solid block without a read-only answer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is not asked for one when a block above it moves', async () => {
    expect.hasAssertions();
    await expectOnlyRealAnswersAsked((answer) => createSolidBlock({ type: 'custom', propSchema: {}, component: () => null, ...answer }));
  }, 60_000);
});
