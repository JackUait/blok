// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { allowPeek, peek } from '../../../../src/shared/tool-actions/peek';
import { createFakeCtx, docOf } from './fake-ctx';

describe('peek', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives the block the context allows, without a read', () => {
    const ctx = createFakeCtx(docOf([]), undefined, 'database');
    const read = vi.spyOn(ctx, 'read');
    const block = { id: 'r', type: 'database-row', data: { position: 'a0' }, parentId: 'db', children: [] };

    allowPeek(ctx, id => (id === 'r' ? block : null), () => [], vi.fn());

    expect(peek(ctx, 'r')).toBe(block);
    expect(peek(ctx, 'gone')).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it('reads through a context that allows no peek', () => {
    const ctx = createFakeCtx(docOf([]), undefined, 'database');

    expect(peek(ctx, 'gone')).toEqual(ctx.read('gone'));
  });
});
