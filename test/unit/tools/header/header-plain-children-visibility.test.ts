import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../types';
import { bootExact, holderOf, P, settle, type Booted } from '../../undo-audit/helpers/exactness';

type UpdateApi = { update: (id: string, data: Record<string, unknown>) => Promise<unknown> };

const blocksApi = (b: Booted): UpdateApi => (b.editor as unknown as { blocks: UpdateApi }).blocks;

const concealed = (b: Booted, id: string): boolean => holderOf(b.root, id).closest('.hidden') !== null;

const T = (id: string, content: string[]): OutputBlockData => ({ id, type: 'toggle', data: { text: 'T' }, content });

describe('a heading inside a collapsed toggle keeps its children hidden', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('a plain heading re-rendered by a level change does not show its child', async () => {
    booted = await bootExact([
      T('t', ['h']),
      { id: 'h', type: 'header', data: { text: 'H', level: 2 }, parent: 't', content: ['g'] },
      P('g', 'kid', 'h'),
    ]);

    expect(concealed(booted, 'g')).toBe(true);

    await blocksApi(booted).update('h', { level: 3 });
    await settle();

    expect(concealed(booted, 'g')).toBe(true);
  });

  it('a toggle heading turned plain inside a collapsed toggle keeps its child hidden', async () => {
    booted = await bootExact([
      T('t', ['h']),
      { id: 'h', type: 'header', data: { text: 'H', level: 2, isToggleable: true }, parent: 't', content: ['k'] },
      P('k', 'kid', 'h'),
    ]);

    expect(concealed(booted, 'k')).toBe(true);

    await blocksApi(booted).update('h', { isToggleable: false });
    await settle();

    expect(concealed(booted, 'k')).toBe(true);
  });
});
