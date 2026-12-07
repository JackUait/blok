import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent, OutputData } from '../../../../../types';
import { openJsonSession, openStoreSession } from '../../../agent/harness';
import { allTexts, boot, type Booted } from './roundtrip-harness';

let booted: Booted | null = null;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  booted?.editor.destroy();
  booted?.holder.remove();
  booted = null;
  vi.restoreAllMocks();
});

// Legacy table: cells are plain strings, no cell blocks.
const legacy = (): OutputData => ({
  blocks: [{ id: 't', type: 'table', data: { withHeadings: false, content: [['a', 'b'], ['c', 'd']] } }],
});

const merge = (toRow: number, toCol: number): { name: string; args: Record<string, unknown> } => ({
  name: 'table.mergeCells',
  args: { id: 't', range: { fromRow: 0, fromCol: 0, toRow, toCol } },
});

const sessions = [['stored (json)', openJsonSession], ['live (Yjs store)', openStoreSession]] as const;

describe('headless table.mergeCells on a table whose cells are plain strings', () => {
  it.each(sessions)('%s session: the editor then shows every merged cell\'s text', async (_name, open) => {
    const session = open(legacy());
    const result = await session.execute({ commands: [merge(1, 1)] });

    expect(result.ok).toBe(true);
    booted = await boot(session.output());

    const saved = await booted.editor.save();

    expect(allTexts(saved)).toEqual(['paragraph:a', 'paragraph:b', 'paragraph:c', 'paragraph:d']);

    await booted.editor.render(saved);

    expect(allTexts(await booted.editor.save())).toEqual(['paragraph:a', 'paragraph:b', 'paragraph:c', 'paragraph:d']);
  });

  it.each(sessions)('%s session: a merge of one row keeps the cells outside it', async (_name, open) => {
    const session = open(legacy());
    const result = await session.execute({ commands: [merge(0, 1)] });

    expect(result.ok).toBe(true);
    booted = await boot(session.output());

    expect(allTexts(await booted.editor.save())).toEqual(['paragraph:a', 'paragraph:b', 'paragraph:c', 'paragraph:d']);
  });

  it('the editor\'s own agent keeps them', async () => {
    booted = await boot(legacy());
    const turn = (booted.editor as unknown as { agent: Agent }).agent.begin({ agent: { id: 'bot', name: 'Bot' } });
    const result = await turn.execute({ commands: [merge(1, 1)] });

    turn.end();
    expect(result.ok).toBe(true);
    expect(allTexts(await booted.editor.save())).toEqual(['paragraph:a', 'paragraph:b', 'paragraph:c', 'paragraph:d']);
  });
});
