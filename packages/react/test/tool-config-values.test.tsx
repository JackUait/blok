/** Values a host may put in a tool `config`: elements, Sets, refs, classes, shared objects. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { Component, memo, type ReactElement, type ReactNode } from 'react';
import { BlokEditor, createReactBlock } from '../src';
import type { Blok } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { blockDoc, CrashBoundary, doc, ready, settle, toolsWith } from './helpers/real-editor';

vi.setConfig({ testTimeout: 30000 });
afterEach(async () => {
  await settle(20);
  vi.restoreAllMocks();
});

type ParagraphOptions = ConstructorParameters<typeof Paragraph>[0];

const configBlock = <Config,>(draw: (config: Readonly<Partial<Config>>) => ReactNode): ReturnType<typeof createReactBlock> =>
  createReactBlock<Record<string, never>, Config>({
    type: 'c',
    propSchema: {},
    component: ({ config }) => <b data-testid="c">{draw(config)}</b>,
  });

const mount = async (ui: (step: number, onReady: (editor: Blok) => void) => ReactElement): Promise<{
  view: ReturnType<typeof render>;
  show: (step: number) => Promise<void>;
}> => {
  const live: { editor: Blok | null } = { editor: null };
  const tree = (step: number): ReactElement => <CrashBoundary>{ui(step, (editor) => { live.editor = editor; })}</CrashBoundary>;
  const view = render(tree(1));

  await ready(() => live.editor);

  return {
    view,
    show: async (step) => {
      view.rerender(tree(step));
      await settle(50);
    },
  };
};

describe('tool config values', () => {
  it('draws a React element from config across host renders', async () => {
    const Icon = (): ReactNode => <i>icon</i>;
    const Block = configBlock<{ icon: ReactNode }>((config) => config.icon);
    // Built inside a component: only then does the element point back at a fiber.
    const Host = ({ step, onReady }: { step: number; onReady: (editor: Blok) => void }): ReactElement => (
      <BlokEditor title={String(step)} tools={toolsWith({ c: { class: Block, config: { icon: <Icon /> } } })} data={blockDoc('c')} onReady={onReady} />
    );
    const { view, show } = await mount((step, onReady) => <Host step={step} onReady={onReady} />);

    await show(2);
    await show(3);

    expect(view.queryByTestId('crash')).toBeNull();
    expect(view.getByTestId('c').textContent).toBe('icon');
  });

  it('shows a changed React element', async () => {
    const Block = configBlock<{ icon: ReactNode }>((config) => config.icon);
    const { view, show } = await mount((step, onReady) => (
      <BlokEditor tools={toolsWith({ c: { class: Block, config: { icon: <i>{`icon ${step}`}</i> } } })} data={blockDoc('c')} onReady={onReady} />
    ));

    await show(2);

    expect(view.getByTestId('c').textContent).toBe('icon 2');
  });

  it('draws class and memo components from config', async () => {
    class ClassIcon extends Component {
      public render(): ReactNode {
        return <i>class</i>;
      }
    }
    const MemoIcon = memo((): ReactNode => <i>memo</i>);
    const Block = configBlock<{ element: ReactNode; Type: typeof ClassIcon; Memo: typeof MemoIcon }>(({ element, Type, Memo }) => (
      <>{element}{Type === undefined ? null : <Type />}{Memo === undefined ? null : <Memo />}</>
    ));
    const { view } = await mount((_step, onReady) => (
      <BlokEditor tools={toolsWith({ c: { class: Block, config: { element: <ClassIcon />, Type: ClassIcon, Memo: MemoIcon } } })} data={blockDoc('c')} onReady={onReady} />
    ));

    expect(view.getByTestId('c').textContent).toBe('classclassmemo');
  });

  it.each<[string, (step: number) => unknown, (value: unknown) => string]>([
    ['Set', (step) => new Set([step === 1 ? 'read' : 'write']), (value) => value instanceof Set ? [...value].join() : ''],
    ['Map', (step) => new Map([['mode', step === 1 ? 'read' : 'write']]), (value) => value instanceof Map ? String(value.get('mode')) : ''],
    ['Date', (step) => new Date(step), (value) => value instanceof Date ? ['', 'read', 'write'][value.getTime()] : ''],
  ])('pushes a changed %s', async (_name, make, read) => {
    const Block = configBlock<{ value: unknown }>((config) => read(config.value));
    const { view, show } = await mount((step, onReady) => (
      <BlokEditor tools={toolsWith({ c: { class: Block, config: { value: make(step) } } })} data={blockDoc('c')} onReady={onReady} />
    ));

    expect(view.getByTestId('c').textContent).toBe('read');
    await show(2);
    expect(view.getByTestId('c').textContent).toBe('write');
  });

  it('keeps the config object when a new Set and Date hold the same values', async () => {
    const seen: unknown[] = [];
    const Block = configBlock((config) => {
      seen.push(config);

      return 'x';
    });
    const { show } = await mount((step, onReady) => (
      <BlokEditor title={String(step)} tools={toolsWith({ c: { class: Block, config: { allowed: new Set(['read']), at: new Date(1) } } })} data={blockDoc('c')} onReady={onReady} />
    ));
    const before = seen.at(-1);

    await show(2);

    expect(before).toBeDefined();
    expect(seen.at(-1)).toBe(before);
  });

  it('keeps the config object when a new element or RegExp is the same', async () => {
    const seen: unknown[] = [];
    const Icon = ({ name }: { name: string }): ReactNode => name;
    const Block = configBlock((config) => {
      seen.push(config);

      return 'x';
    });
    const Host = ({ step, onReady }: { step: number; onReady: (editor: Blok) => void }): ReactElement => (
      <BlokEditor title={String(step)} tools={toolsWith({ c: { class: Block, config: { icon: <b><Icon name="pen" /></b>, allowed: /^a/i } } })} data={blockDoc('c')} onReady={onReady} />
    );
    const { show } = await mount((step, onReady) => <Host step={step} onReady={onReady} />);
    const before = seen.at(-1);

    await show(2);

    expect(before).toBeDefined();
    // Compared outside `expect`: a failure cannot print an element.
    expect(seen.at(-1) === before).toBe(true);
  });

  it('pushes a changed RegExp', async () => {
    const Block = configBlock<{ allowed: RegExp }>((config) => String(config.allowed));
    const { view, show } = await mount((step, onReady) => (
      <BlokEditor tools={toolsWith({ c: { class: Block, config: { allowed: step === 1 ? /a/ : /b/ } } })} data={blockDoc('c')} onReady={onReady} />
    ));

    await show(2);

    expect(view.getByTestId('c').textContent).toBe('/b/');
  });

  it('hands over a ref itself, not a copy', async () => {
    const ref = { current: 'old' };
    const seen: Array<string | undefined> = [];
    const Block = createReactBlock<Record<string, never>, { host: { current: string } }>({
      type: 'c',
      propSchema: {},
      component: ({ config }) => <button data-testid="c" onClick={() => { seen.push(config.host?.current); }} />,
    });
    const { view } = await mount((_step, onReady) => (
      <BlokEditor tools={toolsWith({ c: { class: Block, config: { host: ref } } })} data={blockDoc('c')} onReady={onReady} />
    ));

    ref.current = 'new';
    act(() => view.getByTestId('c').click());

    expect(seen).toEqual(['new']);
  });

  it('survives a config that points at itself', async () => {
    const Block = configBlock<{ name: string }>((config) => config.name);
    const { view, show } = await mount((step, onReady) => {
      const config: Record<string, unknown> = { name: `n${step}` };

      config.self = config;

      return <BlokEditor tools={toolsWith({ c: { class: Block, config } })} data={blockDoc('c')} onReady={onReady} />;
    });

    await show(2);

    expect(view.queryByTestId('crash')).toBeNull();
    expect(view.getByTestId('c').textContent).toBe('n2');
  });

  it('lets a vanilla tool construct, subclass and read statics of a class', async () => {
    class Client {
      public static version = 3;
      public value = 7;
    }
    const got: unknown[] = [];

    class Reader extends Paragraph {
      constructor(options: ParagraphOptions) {
        super(options);
        const { Client: Given } = options.config as unknown as { Client: typeof Client };

        class Sub extends Given {}
        got.push(new Given().value, Given.version, new Given() instanceof Given, new Sub() instanceof Sub);
      }
    }
    await mount((_step, onReady) => (
      <BlokEditor tools={toolsWith({ paragraph: { class: Reader, config: { Client } } })} data={doc('x')} onReady={onReady} />
    ));

    expect(got.slice(0, 4)).toEqual([7, 3, true, true]);
  });

  it('keeps one handler object live in both of its slots', async () => {
    type Slots = { a: { f: () => number }; b: { f: () => number } };
    const held: { config: Slots | null } = { config: null };

    class Holder extends Paragraph {
      constructor(options: ParagraphOptions) {
        super(options);
        held.config = options.config as unknown as Slots;
      }
    }
    const { show } = await mount((step, onReady) => {
      const handler = { f: (): number => step };

      return <BlokEditor tools={toolsWith({ paragraph: { class: Holder, config: { a: handler, b: handler } } })} data={doc('x')} onReady={onReady} />;
    });

    await show(2);

    expect([held.config?.a.f(), held.config?.b.f()]).toEqual([2, 2]);
  });
});
