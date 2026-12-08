import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, saveOrThrow, type Booted } from './roundtrip-harness';

const booted: Booted[] = [];

const start = async (data: OutputData, options: Parameters<typeof boot>[1] = {}): Promise<Booted> => {
  const b = await boot(data, options);

  booted.push(b);

  return b;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NODE_ENV', 'production');
});

afterEach(() => {
  booted.forEach(b => {
    b.editor.destroy();
    b.holder.remove();
  });
  booted.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const selfRef = (): OutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['t'] }]] } },
    { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
  ] as OutputBlockData[],
});

const crossRef = (): OutputData => ({
  blocks: [
    { id: 't', type: 'table', parent: 't2', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['t2'] }]] } },
    { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
    { id: 't2', type: 'table', parent: 't', data: { withHeadings: false, content: [[{ blocks: ['t'] }, { blocks: ['e'] }]] } },
    { id: 'e', type: 'paragraph', parent: 't2', data: { text: 'E' } },
  ] as OutputBlockData[],
});

describe('a table cell that lists its own table', () => {
  it('save does not make the table its own parent or keep the id in the cell', async () => {
    const b = await start(selfRef());
    const out = await b.editor.save();
    const table = out?.blocks.find(x => x.id === 't');

    expect(table?.parent).toBeUndefined();
    expect(JSON.stringify(table?.data)).not.toContain('"t"');
    expect(out?.blocks.find(x => x.id === 'a')?.parent).toBe('t');
  });

  it('switching to read-only keeps the cell text', async () => {
    const b = await start(selfRef());

    await expect(b.editor.readOnly.toggle(true)).resolves.toBe(true);
    expect(b.holder.textContent).toContain('A');
  });

  it('a read-only boot can switch to edit', async () => {
    const b = await start(selfRef(), { readOnly: true });

    await expect(b.editor.readOnly.toggle(false)).resolves.toBe(false);
    expect(b.holder.textContent).toContain('A');
  });

  it('two tables whose cells list each other can switch to read-only', async () => {
    const b = await start(crossRef());

    await expect(b.editor.readOnly.toggle(true)).resolves.toBe(true);
  });

  it('keeps the cell text through a read-only round trip and a re-render', async () => {
    const b = await start(selfRef());

    await b.editor.readOnly.toggle(true);
    await b.editor.readOnly.toggle(false);
    const saved = await saveOrThrow(b.editor);

    await b.editor.render(saved);
    const again = await saveOrThrow(b.editor);
    const table = again.blocks.find(x => x.id === 't');

    expect(table?.parent).toBeUndefined();
    expect(again.blocks.find(x => x.id === 'a')?.parent).toBe('t');
    expect(JSON.stringify(table?.data)).toContain('"a"');
    expect(b.holder.textContent).toContain('A');
  });
});
