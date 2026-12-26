import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';
import type { API, BlockAPI } from '@/types';
import type { BlockToolConstructorOptions } from '@/types/tools/block-tool';
import { Stub, type StubData } from '../../../src/tools/stub';
import { Blok } from '../../../src/blok';
import type { Blok as PublicBlok, OutputData } from '../../../types';

const isSaveableBlok = (candidate: Blok): candidate is Blok & Pick<PublicBlok, 'save'> => {
  return 'save' in candidate && typeof candidate.save === 'function';
};

const hasNested = (value: unknown): value is { nested: unknown } => {
  return typeof value === 'object' && value !== null && 'nested' in value;
};

interface CreateStubOptions {
  data?: Partial<StubData>;
  translator?: MockInstance<(key: string) => string>;
}

const createStub = (
  options: CreateStubOptions = {}
): {
  stub: Stub;
  translator: MockInstance<(key: string) => string>;
  data: StubData;
  savedData: StubData['savedData'];
} => {
  const translator = options.translator ?? vi.fn((key: string) => `translated:${key}`);
  const savedData = options.data?.savedData ?? {
    type: 'missing-tool',
    data: { payload: true },
  };
  const stubData: StubData = {
    title: 'Unavailable tool',
    savedData,
    ...options.data,
  };

  const stub = new Stub({
    data: stubData,
    api: {
      i18n: {
        t: translator,
      },
    } as unknown as API,
    block: {} as BlockAPI,
    readOnly: false,
  } as BlockToolConstructorOptions<StubData>);

  return {
    stub,
    translator,
    data: stubData,
    savedData,
  };
};

describe('Stub tool', () => {
  it('exposes read-only capability flag', () => {
    expect(Stub.isReadOnlySupported).toBe(true);
  });

  it('renders provided title along with translated subtitle', () => {
    const translator = vi.fn((key: string) => `t:${key}`);
    const { stub } = createStub({
      data: {
        title: 'Broken block',
      },
      translator,
    });

    const element = stub.render();
    const titleEl = element.querySelector('[data-blok-stub-title]');
    const subtitleEl = element.querySelector('[data-blok-stub-subtitle]');

    expect(element).toHaveAttribute('data-blok-tool', 'stub');
    expect(titleEl?.textContent).toBe('Broken block');
    expect(subtitleEl?.textContent).toBe('t:tools.stub.blockCannotBeDisplayed');
    expect(translator).toHaveBeenCalledTimes(1);
    expect(translator).toHaveBeenCalledWith('tools.stub.blockCannotBeDisplayed');
  });

  it('shows the words it is given, line by line, and says the block is locked', () => {
    const element = createStub({
      data: { title: 'List', titleKey: 'toolNames.bulletedList', words: [{ text: 'a < b', depth: 0 }, { text: '<i>c</i>', depth: 1 }] },
      translator: vi.fn((key: string) => `t:${key}`),
    }).stub.render();
    const lines = Array.from(element.querySelectorAll('[data-blok-stub-info] > [dir="auto"]'));

    expect(lines.map((line) => line.textContent)).toEqual(['a < b', '<i>c</i>']);
    expect(element.querySelector('[data-blok-stub-title]')?.textContent).toBe('t:toolNames.bulletedList');
    expect(element.querySelector('[data-blok-stub-subtitle]')?.textContent).toBe('t:tools.database.lockedButton');
    expect(element).toHaveAttribute('role', 'note');
    expect(element.querySelector('[contenteditable]')).toBeNull();
  });

  it('shows the name on a chip in the text font, as it is given', () => {
    const { stub } = createStub({ data: { title: 'Kanban board' } });
    const titleEl = stub.render().querySelector('[data-blok-stub-title]');
    const classes = titleEl?.className.split(/\s+/) ?? [];

    expect(titleEl?.textContent).toBe('Kanban board');
    expect(classes).not.toContain('font-mono');
    expect(classes).not.toContain('capitalize');
    expect(classes).toContain('truncate');
    expect(classes).toContain('rounded-(--blok-radius-control)');
  });

  it('is one dashed, hatched row with no warning icon', () => {
    const element = createStub().stub.render();
    const classes = element.className.split(/\s+/);

    expect(element.querySelector('svg')).toBeNull();
    expect(classes).toContain('border-dashed');
    expect(classes).toContain('border-(--blok-line-strong)');
    expect(element.className).toContain('var(--blok-fill-strong-overlay)');
    expect(classes).toContain('items-center');
  });

  it('sets the chip on the top border, at the start side', () => {
    const element = createStub().stub.render();
    const chip = element.querySelector('[data-blok-stub-title]');
    const chipClasses = chip?.className.split(/\s+/) ?? [];

    expect(chipClasses).toEqual(expect.arrayContaining(['absolute', '-top-px', 'start-3', '-translate-y-1/2']));
    expect(chipClasses).toContain('max-w-[calc(100%-1.5rem)]');
    expect(element.className.split(/\s+/)).toContain('relative');
  });

  it('keeps the chip and the message as siblings on the row', () => {
    const element = createStub().stub.render();
    const titleEl = element.querySelector('[data-blok-stub-title]');
    const infoEl = element.querySelector('[data-blok-stub-info]');

    expect(titleEl?.parentElement).toBe(element);
    expect(infoEl?.parentElement).toBe(element);
    expect(infoEl?.querySelector('[data-blok-stub-subtitle]')).not.toBeNull();
  });

  it('falls back to translated error title when data title is missing', () => {
    const translator = vi.fn((key: string) => `t:${key}`);
    const { stub } = createStub({
      data: {
        title: '',
      },
      translator,
    });

    const element = stub.render();
    const titleEl = element.querySelector('[data-blok-stub-title]');

    expect(translator).toHaveBeenNthCalledWith(1, 'tools.stub.error');
    expect(translator).toHaveBeenNthCalledWith(2, 'tools.stub.blockCannotBeDisplayed');
    expect(titleEl?.textContent).toBe('t:tools.stub.error');
  });

  it('returns a deep copy of the saved data, never the retained reference', () => {
    const savedData = {
      id: 'block-1',
      type: 'unsupported',
      data: { text: 'legacy payload', nested: { list: [ 'a' ] } },
    };
    const { stub } = createStub({
      data: {
        savedData,
      },
    });

    const output = stub.save();

    expect(output).toEqual(savedData);
    expect(output).not.toBe(savedData);
    expect(output.data).not.toBe(savedData.data);
    if (!hasNested(output.data)) {
      throw new Error('save() output is missing the expected nested payload');
    }
    expect(output.data.nested).not.toBe(savedData.data.nested);
  });

  it('reuses the same wrapper element between renders', () => {
    const { stub } = createStub();

    const firstRender = stub.render();
    const secondRender = stub.render();

    expect(secondRender).toBe(firstRender);
  });

  it('has setReadOnly method that does not throw', () => {
    const { stub } = createStub();

    expect(() => stub.setReadOnly(true)).not.toThrow();
    expect(() => stub.setReadOnly(false)).not.toThrow();
  });
});

/**
 * Regression: editor.save() output for stub-substituted blocks (unregistered
 * tool types) must not alias the stub's retained internals — a consumer that
 * mutates a save() result must not corrupt subsequent saves.
 */
describe('Stub tool save output through editor.save()', () => {
  let holder: HTMLElement;
  let editor: Blok | null = null;

  const buildDocument = (): OutputData => ({
    blocks: [
      {
        id: 'mystery-1',
        type: 'mystery',
        data: {
          text: 'original',
          nested: { deep: { value: 'keep' }, list: [ 'a', 'b' ] },
        },
      },
    ],
  });

  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (editor !== null) {
      await editor.isReady;
      editor.destroy();
      editor = null;
    }
    holder.remove();
  });

  const createEditor = (data: OutputData): Blok => {
    return new Blok({
      holder,
      data,
    });
  };

  it('an unknown block whose data contains itself does not stop the editor', async () => {
    const data: Record<string, unknown> = { text: 'original' };

    data.self = data;
    editor = createEditor({ blocks: [{ id: 'mystery-1', type: 'mystery', data }] });
    await editor.isReady;

    if (!isSaveableBlok(editor)) {
      throw new Error('editor did not expose save() after isReady');
    }

    expect((await editor.save()).blocks).toMatchObject([{ id: 'mystery-1', type: 'mystery', data: { text: 'original' } }]);
    expect(JSON.stringify(await editor.save())).toContain('original');
  });

  it('mutating a save() result does not corrupt subsequent saves', async () => {
    editor = createEditor(buildDocument());
    await editor.isReady;

    // The public save() lands on the instance only after isReady (prototype swap).
    if (!isSaveableBlok(editor)) {
      throw new Error('editor did not expose save() after isReady');
    }

    const first = await editor.save();
    const firstBlock = first.blocks[0];

    expect(firstBlock.type).toBe('mystery');
    expect(firstBlock.data.text).toBe('original');

    // Consumer mutates the returned object — top-level and deeply nested.
    firstBlock.data.text = 'TAMPERED';
    (firstBlock.data.nested as { deep: { value: string } }).deep.value = 'TAMPERED-DEEP';
    (firstBlock.data.nested as { list: string[] }).list.push('TAMPERED-ITEM');

    const second = await editor.save();
    const secondBlock = second.blocks[0];

    expect(secondBlock.data.text).toBe('original');
    expect(secondBlock.data.nested).toEqual({
      deep: { value: 'keep' },
      list: [ 'a', 'b' ],
    });
  });

  it('two consecutive saves return structurally equal but not identity-shared data', async () => {
    editor = createEditor(buildDocument());
    await editor.isReady;

    // The public save() lands on the instance only after isReady (prototype swap).
    if (!isSaveableBlok(editor)) {
      throw new Error('editor did not expose save() after isReady');
    }

    const first = await editor.save();
    const second = await editor.save();

    expect(second.blocks[0].data).toEqual(first.blocks[0].data);
    expect(second.blocks[0].data).not.toBe(first.blocks[0].data);
    expect(second.blocks[0].data.nested).not.toBe(first.blocks[0].data.nested);
  });
});
