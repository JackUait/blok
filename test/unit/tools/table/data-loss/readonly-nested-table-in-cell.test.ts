import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, settle, type Booted } from './roundtrip-harness';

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

/** Outer table `t` whose second cell holds an inner table `t2`. */
const nested = (inner: OutputBlockData[], innerContent: unknown[][]): OutputData => ({
  blocks: [
    { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['t2'] }]] } },
    { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
    { id: 't2', type: 'table', parent: 't', data: { withHeadings: false, content: innerContent } },
    ...inner,
  ] as OutputBlockData[],
});

const twoLines = (): OutputData => nested([
  { id: 'i1', type: 'paragraph', parent: 't2', data: { text: 'I1' } },
  { id: 'i2', type: 'paragraph', parent: 't2', data: { text: 'I2' } },
] as OutputBlockData[], [[{ blocks: ['i1'] }, { blocks: ['i2'] }]]);

const innerCellTexts = (root: HTMLElement): string[] =>
  Array.from(root.querySelectorAll('[data-blok-id="t2"] [data-blok-table-cell]'))
    .map(c => (c.textContent ?? '').replace(/\s+/g, ''));

describe('read-only boot of a table nested in a cell', () => {
  it.each([
    ['attached', false],
    ['detached', true],
  ])('draws each inner cell line once (%s holder)', async (_name, detached) => {
    const b = await start(twoLines(), { readOnly: true, detached });

    // Count matches: a querySelector check sees only the first copy.
    expect(b.holder.querySelectorAll('[data-blok-id="i1"]')).toHaveLength(1);
    expect(b.holder.querySelectorAll('[data-blok-id="i2"]')).toHaveLength(1);
    expect(innerCellTexts(b.holder)).toEqual(['I1', 'I2']);
    expect(b.onError).not.toHaveBeenCalled();
  });

  it('keeps a nested bullet inside the inner cell', async () => {
    const b = await start(nested([
      { id: 'l', type: 'list', parent: 't2', data: { text: 'L', style: 'unordered' }, content: ['k'] },
      { id: 'k', type: 'list', parent: 'l', data: { text: 'K', style: 'unordered' } },
      { id: 'i2', type: 'paragraph', parent: 't2', data: { text: 'I2' } },
    ] as OutputBlockData[], [[{ blocks: ['l'] }, { blocks: ['i2'] }]]), { readOnly: true });

    expect(b.holder.querySelectorAll('[data-blok-id="k"]')).toHaveLength(1);
    const readOnly = innerCellTexts(b.holder);

    await b.editor.readOnly.toggle(false);
    await settle();

    expect(readOnly).toEqual(innerCellTexts(b.holder));
  });
});
