import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onCleanup } from 'solid-js';
import type { BlockAPI } from '@/types';
import type { SolidBlockRenderProps } from '../src/block-types';
import { BlockChildren } from '../src/BlockChildren';
import { createSolidBlock } from '../src/createSolidBlock';
import { solid } from '../src/solid-runtime';
import {
  ContainerBlock,
  CounterBlock,
  ListBlock,
  ViewBlock,
  type ContainerData,
  type CounterData,
  type ListData,
} from './fixtures/components';
import { el } from './fixtures/element';
import { cleanup, hostEffect, renderComponent, renderView, settle } from './fixtures/harness';
import { appScope, fakeEditor, makeChild, type FakeEditor } from './fixtures/tool-options';

const counterSpec = {
  type: 'counter',
  propSchema: { count: { default: 0 }, label: { default: 'n' } },
  component: CounterBlock,
};
const Counter = createSolidBlock<CounterData>(counterSpec);
const Container = createSolidBlock<ContainerData>({
  type: 'container',
  propSchema: { open: { default: true }, mark: { default: 'a' } },
  component: ContainerBlock,
});

const List = createSolidBlock<ListData>({
  type: 'list',
  propSchema: { rows: { default: [] } },
  component: ListBlock,
});

const place = (tool: { render(): HTMLElement }): HTMLElement => {
  const host = tool.render();

  document.body.appendChild(host);

  return host;
};

const pick = (root: Element, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);

  if (found === null) {
    throw new Error(`no ${selector}`);
  }

  return found;
};

const click = async (root: Element, selector: string): Promise<void> => {
  pick(root, selector).click();
  await settle();
};

describe('createSolidBlock', () => {
  let editor: FakeEditor;

  beforeEach(() => {
    vi.clearAllMocks();
    editor = fakeEditor({ theme: 'dark' });
  });

  afterEach(async () => {
    editor.detach();
    await cleanup();
    vi.restoreAllMocks();
  });

  describe('drawing and data', () => {
    // JSX reads `<props.BlockChildren />` in the body, and Solid 2 warns there about a value that can change.
    it('lets the body of a component read what never changes', () => {
      const Fixed = (props: SolidBlockRenderProps<CounterData>): unknown => {
        const found = [props.block.id, typeof props.api, typeof props.commit, typeof props.toolbarAnchorRef].join(' ');

        return [
          el('i', {}, () => found),
          solid.component(props.BlockChildren, {}),
        ];
      };
      const FixedBlock = createSolidBlock<CounterData>({ ...counterSpec, component: Fixed });
      const host = place(new FixedBlock(editor.options({ id: 'fixed' })));

      // The afterEach of setup.ts fails on a warning of Solid.
      expect(pick(host, 'i').textContent).toBe('fixed object function function');
      expect(host.querySelector('[data-blok-nested-blocks]')).not.toBeNull();
    });

    it('draws the component at once, in a mutation-free host, with the defaults and the host context', () => {
      const host = place(new Counter(editor.options({ data: { count: 3 } })));

      expect(host.getAttribute('data-blok-mutation-free')).toBe('true');
      expect(pick(host, '.view').textContent).toBe('n:3');
      expect(pick(host, '.view').dataset.theme).toBe('dark');
    });

    it('saves the whole data shape and nothing else', () => {
      const tool = new Counter(editor.options({ data: { count: 3, stray: 1 } }));

      expect(tool.save()).toStrictEqual({ count: 3, label: 'n' });
    });

    it('takes new data in place and keeps the local state', async () => {
      const tool = new Counter(editor.options());
      const host = place(tool);

      await click(host, '.click');
      await expect(tool.setData({ count: 9, label: 'x' })).resolves.toBe(true);

      expect(pick(host, '.view').textContent).toBe('x:9');
      expect(pick(host, '.view').dataset.clicks).toBe('1');
    });

    it('has drawn new data when the setData promise settles', async () => {
      const tool = new Counter(editor.options());
      const host = place(tool);

      await tool.setData({ count: 2 });

      expect(pick(host, '.view').textContent).toBe('n:2');
    });

    it('does not draw equal data again', async () => {
      const onDraw = vi.fn();
      const tool = new Counter(editor.options({ data: { count: 1 }, config: { onDraw } }));

      place(tool);
      await settle();
      onDraw.mockClear();
      await tool.setData({ count: 1, label: 'n' });
      await settle();

      expect(onDraw).not.toHaveBeenCalled();
    });

    it('commits a patch as one change', async () => {
      const options = editor.options({ data: { count: 1, label: 'x' } });
      const tool = new Counter(options);
      const host = place(tool);

      await click(host, '.add');

      expect(tool.save()).toStrictEqual({ count: 2, label: 'x' });
      expect(pick(host, '.view').textContent).toBe('x:2');
      expect(options.dispatchChange).toHaveBeenCalledTimes(1);
    });

    it('ignores a commit that changes nothing', async () => {
      const options = editor.options();
      const host = place(new Counter(options));

      await click(host, '.same');

      expect(options.dispatchChange).not.toHaveBeenCalled();
    });

    it('sees an edit of a list the block commits again and again', async () => {
      const options = editor.options();
      const tool = new List(options);
      const host = place(tool);

      await click(host, '.push');
      await click(host, '.push');
      await click(host, '.rename');

      expect(options.dispatchChange).toHaveBeenCalledTimes(3);
      expect(tool.save()).toStrictEqual({ rows: [{ name: 'renamed' }, { name: 'row 1' }] });
      expect(() => structuredClone(tool.save())).not.toThrow();
    });

    it('keeps the rows that new data did not change', async () => {
      const tool = new List(editor.options({ data: { rows: [{ name: 'a' }, { name: 'b' }] } }));
      const host = place(tool);
      const [first] = host.querySelectorAll('li');

      await tool.setData({ rows: [{ name: 'a' }, { name: 'c' }] });

      expect([...host.querySelectorAll('li')].map((row) => row.textContent)).toEqual(['a', 'c']);
      expect(host.querySelector('li')).toBe(first);
    });

    it('keeps its rows when a commit changes one', async () => {
      const host = place(new List(editor.options({ data: { rows: [{ name: 'a' }, { name: 'b' }] } })));
      const second = host.querySelectorAll('li')[1];

      await click(host, '.rename');

      expect([...host.querySelectorAll('li')].map((row) => row.textContent)).toEqual(['renamed', 'b']);
      expect(host.querySelectorAll('li')[1]).toBe(second);
    });

    it('shows what it saves when a commit follows new data at once', async () => {
      const tool = new Counter(editor.options({ data: { count: 1 } }));
      const host = place(tool);
      const done = tool.setData({ count: 5, label: 'x' });

      pick(host, '.add').click();
      await done;
      await settle();

      expect(pick(host, '.view').textContent).toBe(`${tool.save().label}:${tool.save().count}`);
    });

    it('has drawn new data when the promise settles, also when an effect of the host sent it', async () => {
      const tool = new Counter(editor.options());
      const host = place(tool);
      const seen: Promise<string | null>[] = [];

      renderView(() => {
        hostEffect(
          () => 1,
          () => {
            seen.push(tool.setData({ count: 2 }).then(() => pick(host, '.view').textContent));
          }
        );

        return null;
      });

      expect(await Promise.all(seen)).toEqual(['n:2']);
    });

    it('gives the component frozen data', () => {
      const seen: SolidBlockRenderProps<CounterData>[] = [];

      place(new Counter(editor.options({ config: { onProps: (p: never) => seen.push(p) } })));

      expect(Object.isFrozen(solid.untrack(() => seen[0].data))).toBe(true);
    });

    it('never mounts a component for a probe, which core does not destroy', () => {
      const tool = new Counter(editor.options({ origin: 'probe' }));

      expect(tool.render().childElementCount).toBe(0);
      expect(editor.registry.size).toBe(0);
      expect(tool.save()).toStrictEqual({ count: 0, label: 'n' });
    });
  });

  describe('read-only mode', () => {
    it('supports it, with setReadOnly on the prototype for the in-place switch', () => {
      expect(Counter.isReadOnlySupported).toBe(true);
      expect(typeof (Counter.prototype as { setReadOnly?: unknown }).setReadOnly).toBe('function');
    });

    it('starts read-only and switches in place', () => {
      const tool = new Counter(editor.options({ readOnly: true }));
      const host = place(tool);
      const view = pick(host, '.view');

      expect(view.dataset.readOnly).toBe('true');
      tool.setReadOnly(false);
      expect(view.dataset.readOnly).toBe('false');
      expect(view.isConnected).toBe(true);
    });

    it('draws viewComponent while read-only, without commit and readOnly', () => {
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, viewComponent: ViewBlock });
      const tool = new Tool(editor.options({ readOnly: true }));
      const host = place(tool);

      expect(pick(host, '.read-view').textContent).toBe('api,block,BlockChildren,config,data,toolbarAnchorRef');
      tool.setReadOnly(false);
      expect(host.querySelector('.read-view')).toBeNull();
      expect(pick(host, '.view').textContent).toBe('n:0');
    });

    it('keeps what the component commits as it leaves for the view', async () => {
      const Tool = createSolidBlock<CounterData>({
        ...counterSpec,
        component: (props: SolidBlockRenderProps<CounterData>) => {
          onCleanup(() => props.commit({ label: 'draft' }));

          return null;
        },
        viewComponent: (props) => el('em', { class: 'read-view' }, () => () => props.data.label),
      });
      const options = editor.options();
      const tool = new Tool(options);
      const host = place(tool);

      tool.setReadOnly(true);
      await settle();

      expect(pick(host, '.read-view').textContent).toBe('draft');
      expect(tool.save()).toStrictEqual({ count: 0, label: 'draft' });
      expect(options.dispatchChange).toHaveBeenCalledTimes(1);
    });
  });

  describe('config', () => {
    it('gives the component the tool options without the internal keys', () => {
      const seen: SolidBlockRenderProps<CounterData>[] = [];
      const onProps = (props: SolidBlockRenderProps<CounterData>): void => {
        seen.push(props);
      };
      const options = editor.options({ config: { onProps, accent: 'red' } });

      place(new Counter(options));

      expect(Object.keys(seen[0].config).sort()).toEqual(['accent', 'onProps']);
      expect(seen[0].api).toBe(options.api);
      expect(seen[0].block).toBe(options.block);
    });

    it('passes a component or a Map in the options by reference', () => {
      const seen: SolidBlockRenderProps<CounterData>[] = [];
      const map = new Map([['a', 1]]);

      place(new Counter(editor.options({ config: { onProps: (p: never) => seen.push(p), icon: CounterBlock, map } })));

      expect(seen[0].config.icon).toBe(CounterBlock);
      expect(seen[0].config.map).toBe(map);
    });

    it('updates mounted blocks when the host passes new options', async () => {
      const host = place(new Counter(editor.options({ config: { accent: 'red' }, toolName: 'counter' })));

      await click(host, '.click');
      editor.registry.setToolConfig('counter', { accent: 'blue' });

      expect(pick(host, '.view').dataset.accent).toBe('blue');
      expect(pick(host, '.view').dataset.clicks).toBe('1');
    });
  });

  describe('the end of a block', () => {
    it('unmounts the component on removed()', async () => {
      const onGone = vi.fn();
      const tool = new Counter(editor.options({ config: { onGone } }));
      const host = place(tool);

      await settle();
      tool.removed();

      expect(onGone).toHaveBeenCalledTimes(1);
      expect(host.querySelector('.view')).toBeNull();
      expect(editor.registry.size).toBe(0);
    });

    it('leaves the block that replaced it alone', () => {
      const first = new Counter(editor.options());

      place(first);
      const host = place(new Counter(editor.options({ data: { count: 5 } })));

      first.removed();

      expect(pick(host, '.view').textContent).toBe('n:5');
      expect(editor.registry.size).toBe(1);
    });

    it('tells onRemoved whether an edit deleted the block', () => {
      const onRemoved = vi.fn();
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, onRemoved });
      const options = editor.options();
      const tool = new Tool(options);

      place(tool);
      tool.removed({ deleted: true });

      expect(onRemoved).toHaveBeenCalledWith(options.block, { deleted: true });
    });
  });

  describe('a commit during a pointer drag', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('is recorded once, after the drag', async () => {
      const options = editor.options();
      const host = place(new Counter(options));

      editor.drag.active = true;
      await click(host, '.add');
      await click(host, '.add');
      vi.advanceTimersByTime(100);
      expect(options.dispatchChange).not.toHaveBeenCalled();
      editor.drag.active = false;
      vi.advanceTimersByTime(100);

      expect(options.dispatchChange).toHaveBeenCalledTimes(1);
    });

    it('is dropped when the block is removed first', async () => {
      const options = editor.options();
      const tool = new Counter(options);
      const host = place(tool);

      editor.drag.active = true;
      await click(host, '.add');
      tool.removed();
      editor.drag.active = false;
      vi.advanceTimersByTime(100);

      expect(options.dispatchChange).not.toHaveBeenCalled();
    });
  });

  describe('onMounted and onCreated', () => {
    it.each(['user', 'api', 'convert'] as const)('calls both, in order, for a new block (%s)', async (origin) => {
      const calls: string[] = [];
      const onMounted = vi.fn(() => calls.push('mounted'));
      const onCreated = vi.fn(() => calls.push('created'));
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, onMounted, onCreated });
      const options = editor.options({ origin });

      place(new Tool(options));
      await settle();

      expect(onMounted).toHaveBeenCalledWith(options.block, { origin, api: options.api });
      expect(onCreated).toHaveBeenCalledWith(options.block, { origin, api: options.api });
      expect(calls).toEqual(['mounted', 'created']);
    });

    it.each(['load', 'replay', 'paste'] as const)('does not call onCreated for %s', async (origin) => {
      const onMounted = vi.fn();
      const onCreated = vi.fn();
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, onMounted, onCreated });

      place(new Tool(editor.options({ origin })));
      await settle();

      expect(onMounted).toHaveBeenCalledTimes(1);
      expect(onCreated).not.toHaveBeenCalled();
    });

    it('takes a missing origin as api', async () => {
      const onCreated = vi.fn();
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, onCreated });
      const options = editor.options();

      place(new Tool(options));
      await settle();

      expect(onCreated).toHaveBeenCalledWith(options.block, { origin: 'api', api: options.api });
    });

    it('says whose change a replay is', async () => {
      const onMounted = vi.fn();
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, onMounted });
      const options = editor.options({ origin: 'replay', replaySource: 'remote' });

      place(new Tool(options));
      await settle();

      expect(onMounted).toHaveBeenCalledWith(options.block, { origin: 'replay', replaySource: 'remote', api: options.api });
    });

    it('calls each once when a hidden editor is shown again', async () => {
      const onMounted = vi.fn();
      const onCreated = vi.fn();
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, onMounted, onCreated });

      place(new Tool(editor.options({ origin: 'user' })));
      await settle();
      editor.detach();
      editor.detach = editor.registry.attach(appScope(), () => null);
      await settle();

      expect(onMounted).toHaveBeenCalledTimes(1);
      expect(onCreated).toHaveBeenCalledTimes(1);
    });

    it('has the child holders in the slot by then', async () => {
      const child = makeChild('a');
      const seen: unknown[] = [];
      const Tool = createSolidBlock<ContainerData>({
        type: 'container',
        propSchema: { open: { default: true }, mark: { default: 'a' } },
        component: ContainerBlock,
        onMounted: () => seen.push(child.holder.parentElement?.hasAttribute('data-blok-nested-blocks')),
      });

      editor.children.b1 = [child];
      place(new Tool(editor.options()));
      await settle();

      expect(seen).toEqual([true]);
    });
  });

  describe('the toolbar anchor', () => {
    it('is the element with the ref, while it is in the page', async () => {
      const tool = new Container(editor.options());
      const host = place(tool);

      await settle();
      expect(tool.getToolbarAnchorElement()).toBe(pick(host, 'header'));
      host.remove();
      expect(tool.getToolbarAnchorElement()).toBeUndefined();
    });

    it('is what the spec finds in the host, asked at call time', () => {
      const getToolbarAnchorElement = vi.fn((host: HTMLElement) => host.querySelector<HTMLElement>('.view'));
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, getToolbarAnchorElement });
      const options = editor.options();
      const tool = new Tool(options);

      expect(tool.getToolbarAnchorElement()).toBeUndefined();
      const host = place(tool);

      expect(tool.getToolbarAnchorElement()).toBe(pick(host, '.view'));
      expect(getToolbarAnchorElement).toHaveBeenCalledWith(host, options.block);
    });

    it('is left to core when nobody names one', () => {
      const tool = new Counter(editor.options());

      place(tool);

      expect(tool.getToolbarAnchorElement()).toBeUndefined();
    });
  });

  describe('BlockChildren', () => {
    const start = async (config: Record<string, unknown> = {}) => {
      const tool = new Container(editor.options({ config }));
      const host = place(tool);

      await settle();

      return { tool, host, slot: pick(host, '[data-blok-nested-blocks]') };
    };

    it('puts the holders straight into the slot and marks each one', async () => {
      const [a, b] = [makeChild('a'), makeChild('b')];

      editor.children.b1 = [a, b];
      const { slot } = await start({ childAttributes: (child: BlockAPI) => ({ 'data-child': child.id }) });

      expect([...slot.children]).toEqual([a.holder, b.holder]);
      expect(a.holder.getAttribute('data-step-index')).toBe('0');
      expect(b.holder.getAttribute('data-step-index')).toBe('1');
      expect(b.holder.getAttribute('data-child')).toBe('b');
    });

    it('marks the content wrapper of a child, not the holder', async () => {
      const a = makeChild('a');

      editor.children.b1 = [a];
      await start({ childContentAttributes: (_child: BlockAPI, index: number) => ({ 'data-body': index }) });

      expect(a.holder.querySelector('[data-blok-element-content]')?.getAttribute('data-body')).toBe('0');
      expect(a.holder.hasAttribute('data-body')).toBe(false);
    });

    it('puts the children of a slotless child right after it, without marks', async () => {
      const [a, a1, b] = [makeChild('a'), makeChild('a1'), makeChild('b')];

      editor.children.b1 = [a, b];
      editor.children.a = [a1];
      const { slot } = await start();

      expect([...slot.children]).toEqual([a.holder, a1.holder, b.holder]);
      expect(a1.holder.hasAttribute('data-step-index')).toBe(false);
    });

    it('marks again when a value the callback reads changes, and drops the old mark', async () => {
      const a = makeChild('a');

      editor.children.b1 = [a];
      const { tool, host } = await start();

      expect(a.holder.hasAttribute('data-mark-a')).toBe(true);
      await tool.setData({ open: true, mark: 'b' });
      expect(a.holder.hasAttribute('data-mark-a')).toBe(false);
      expect(a.holder.hasAttribute('data-mark-b')).toBe(true);

      expect(a.holder.getAttribute('data-local')).toBe('one');
      await click(host, '.local');
      expect(a.holder.getAttribute('data-local')).toBe('two');
    });

    it('gives the children back after a fold and an unfold', async () => {
      const a = makeChild('a');

      editor.children.b1 = [a];
      const { host } = await start();

      await click(host, '.fold');
      expect(a.holder.isConnected).toBe(false);
      await click(host, '.fold');
      expect(a.holder.parentElement).toBe(pick(host, '[data-blok-nested-blocks]'));
    });

    it('takes a child that comes while it asks for the marks', async () => {
      const [a, b] = [makeChild('a'), makeChild('b')];

      editor.children.b1 = [a];
      const { slot } = await start({
        childAttributes: () => {
          editor.children.b1 = [a, b];

          return {};
        },
      });

      expect([...slot.children]).toEqual([a.holder, b.holder]);
      expect(b.holder.getAttribute('data-step-index')).toBe('1');
    });

    it('marks again when a signal of the app changes', async () => {
      const a = makeChild('a');
      const active = solid.cell('no');

      editor.children.b1 = [a];
      await start({ childAttributes: () => ({ 'data-active': active.get() }) });
      active.set('yes');
      await settle();

      expect(a.holder.getAttribute('data-active')).toBe('yes');
    });

    it('puts the children back in order after someone moved the holders', async () => {
      const [a, b] = [makeChild('a'), makeChild('b')];

      editor.children.b1 = [a, b];
      const { slot } = await start();

      editor.emit.mockClear();
      editor.children.b1 = [b, a];
      slot.insertBefore(b.holder, a.holder);
      await settle();
      await settle();

      expect([b.holder.dataset.stepIndex, a.holder.dataset.stepIndex]).toEqual(['0', '1']);
      expect(editor.emit).toHaveBeenCalledTimes(1);
    });

    it.each([1, 100])('looks at the children once for %i changes in one tick', async (count) => {
      const options = editor.options();
      const host = place(new Container(options));

      await settle();
      const tell = vi.mocked(options.api.events.on).mock.calls[0][1];
      const added = Array.from({ length: count }, (_, index) => makeChild(`c${index}`));

      editor.emit.mockClear();
      added.forEach((child, index) => {
        editor.children.b1 = added.slice(0, index + 1);
        // As core does, before it tells about the block.
        pick(host, '[data-blok-nested-blocks]').appendChild(child.holder);
        tell({ event: { type: 'block-added', detail: { target: { id: options.block.id } } } });
      });
      await settle();

      expect(editor.emit).toHaveBeenCalledTimes(1);
      expect(added.map(({ holder }) => holder.dataset.stepIndex)).toEqual(added.map((_, index) => String(index)));
    });

    it('works only in a block', () => {
      expect(() => renderComponent(BlockChildren, {})).toThrow('<BlockChildren> works only in');
    });

    it('announces the children on the editor', async () => {
      editor.children.b1 = [makeChild('a'), makeChild('b')];
      await start();

      expect(editor.emit).toHaveBeenCalledWith('block:childrenMounted', { blockId: 'b1', childIds: ['a', 'b'] });
      expect(editor.emit).toHaveBeenCalledTimes(1);
    });

    it('takes children that core places after the container was drawn', async () => {
      const { tool, slot } = await start();
      const late = makeChild('late');

      editor.children.b1 = [late];
      tool.rendered();
      await settle();

      expect([...slot.children]).toEqual([late.holder]);
    });
  });

  describe('the members core reads', () => {
    it('hands navigation keys to the spec, with the block', () => {
      const onNavigationEnter = vi.fn(() => true);
      const onNavigationFullScreen = vi.fn(() => true);
      const onNavigationStep = vi.fn(() => true);
      const Tool = createSolidBlock<CounterData>({
        ...counterSpec, onNavigationEnter, onNavigationFullScreen, onNavigationStep,
      });
      const options = editor.options();
      const tool = new Tool(options);
      const event = new KeyboardEvent('keydown', { key: 'Enter' });
      const step = { direction: 'down' } as unknown as Parameters<typeof tool.onNavigationStep>[0];

      expect(tool.onNavigationEnter(event)).toBe(true);
      expect(tool.onNavigationFullScreen()).toBe(true);
      expect(tool.onNavigationStep(step)).toBe(true);
      expect(onNavigationEnter).toHaveBeenCalledWith(event, options.block);
      expect(onNavigationFullScreen).toHaveBeenCalledWith(options.block);
      expect(onNavigationStep).toHaveBeenCalledWith(step, options.block);
    });

    it('opens with Cmd+Enter like with Enter, unless the spec has its own answer', () => {
      const onNavigationEnter = vi.fn(() => true);
      const event = new KeyboardEvent('keydown', { key: 'Enter', metaKey: true });
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, onNavigationEnter });
      const Own = createSolidBlock<CounterData>({ ...counterSpec, onNavigationEnter, onNavigationActivate: () => false });

      expect(new Tool(editor.options()).onNavigationActivate(event)).toBe(true);
      expect(new Own(editor.options()).onNavigationActivate(event)).toBe(false);
    });

    it('leaves keys and locks alone when the spec says nothing', () => {
      const tool = new Counter(editor.options());

      expect(tool.onNavigationEnter(new KeyboardEvent('keydown'))).toBe(false);
      expect(tool.onNavigationFullScreen()).toBe(false);
      expect(tool.isReadOnly()).toBe(false);
      expect(tool.isDataReadOnly()).toBe(false);
    });

    it('hands the lock questions to the spec, with the block', () => {
      const isReadOnly = vi.fn(() => true);
      const isDataReadOnly = vi.fn(() => true);
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, isReadOnly, isDataReadOnly });
      const options = editor.options();
      const tool = new Tool(options);

      expect([tool.isReadOnly(), tool.isDataReadOnly()]).toEqual([true, true]);
      expect(isReadOnly).toHaveBeenCalledWith(options.block);
      expect(isDataReadOnly).toHaveBeenCalledWith(options.block);
    });

    it('forwards the authored statics', () => {
      const Tool = createSolidBlock<CounterData>({
        ...counterSpec,
        statics: { ownsChildren: true, conversionConfig: { export: 'label', import: 'label' } },
      });

      expect(Tool.ownsChildren).toBe(true);
      expect(Tool.conversionConfig).toEqual({ export: 'label', import: 'label' });
    });

    it('never lets statics replace what the factory owns', () => {
      const statics = { isReadOnlySupported: false, toolbox: { title: 'No' }, ownsChildren: true };
      const Tool = createSolidBlock<CounterData>({ ...counterSpec, statics });

      expect(Tool.isReadOnlySupported).toBe(true);
      expect(Tool.toolbox).toBeUndefined();
    });

    it('describes itself from the propSchema, unless the spec does', () => {
      const own = { summary: 'mine', data: { type: 'object' } };
      const Own = createSolidBlock<CounterData>({ ...counterSpec, statics: { describe: () => own } });
      const Titled = createSolidBlock<CounterData>({ ...counterSpec, toolbox: { title: 'Counter' } });

      expect(Titled.describe?.({})).toMatchObject({ summary: 'Counter block', defaultData: { count: 0, label: 'n' } });
      expect(Own.describe?.({})).toBe(own);
    });
  });
});
