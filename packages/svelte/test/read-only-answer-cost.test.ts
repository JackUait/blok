import { afterEach, describe, expect, it, vi } from 'vitest';

import { expectOnlyRealAnswersAsked } from '../../../test/helpers/adapter-read-only-cost';
import { createSvelteBlock } from '../src/createSvelteBlock.js';
import { CounterBlock } from './fixtures/components.js';

describe('a Svelte block without a read-only answer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is not asked for one when a block above it moves', async () => {
    expect.hasAssertions();
    await expectOnlyRealAnswersAsked((answer) => createSvelteBlock({ type: 'custom', propSchema: {}, component: CounterBlock, ...answer }));
  }, 60_000);
});
