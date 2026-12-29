import { afterEach, describe, expect, it, vi } from 'vitest';
import { Component } from '@angular/core';

import { expectOnlyRealAnswersAsked } from '../../helpers/adapter-read-only-cost';
import { createAngularBlock } from '../../../packages/angular/src/createAngularBlock';

@Component({ selector: 'blok-read-only-answer', standalone: true, template: '' })
class EmptyComponent {}

describe('an Angular block without a read-only answer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is not asked for one when a block above it moves', async () => {
    expect.hasAssertions();
    await expectOnlyRealAnswersAsked((answer) => createAngularBlock({ type: 'custom', propSchema: {}, component: EmptyComponent, ...answer }));
  }, 60_000);
});
