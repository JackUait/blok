/** Components the tests draw. No JSX: each major has its own compiler for it. */
import { onCleanup } from 'solid-js';
import type { BlockAPI } from '@/types';
import type { ChildAttributes, SolidBlockRenderProps, SolidBlockViewProps } from '../../src/block-types';
import { useInlineTool, type SolidInlineToolRenderProps } from '../../src/inline-tool';
import { solid } from '../../src/solid-runtime';
import { el } from './element';
import { useTheme } from './harness';

export interface ProbeProps {
  label?: string;
  config?: Record<string, unknown>;
  onGone?: () => void;
}

/** Shows its context, a prop, its own state and its config. */
export const Probe = (props: ProbeProps): unknown => {
  const theme = useTheme() ?? 'default';
  const clicks = solid.cell(0);

  onCleanup(() => solid.untrack(() => props.onGone?.()));

  return el(
    'button',
    { class: 'probe', onClick: () => clicks.set(clicks.get() + 1) },
    () => () => `${theme}:${props.label ?? ''}:${clicks.get()}:${JSON.stringify(props.config ?? null)}`
  );
};

/** Throws while `bad` is true. It reads the prop once, as a component that destructures its props. */
export const Fragile = (props: { bad: boolean }): unknown => {
  if (solid.untrack(() => props.bad)) {
    throw new Error('bad data');
  }

  return el('p', { class: 'fragile' }, () => () => {
    if (props.bad) {
      throw new Error('bad data');
    }

    return 'fine';
  });
};

export const ThrowOnDestroy = (): unknown => {
  onCleanup(() => {
    throw new Error('cleanup broke');
  });

  return el('b', {}, () => 'bad');
};

export type CounterData = { count: number; label: string };
export type CounterConfig = {
  onProps?: (props: unknown) => void;
  onGone?: () => void;
  onDraw?: () => void;
  accent?: string;
};

export const CounterBlock = (props: SolidBlockRenderProps<CounterData, CounterConfig>): unknown => {
  const theme = useTheme() ?? 'none';
  const clicks = solid.cell(0);

  solid.untrack(() => props.config.onProps?.(props));
  onCleanup(() => solid.untrack(() => props.config.onGone?.()));
  solid.effect(() => props.data, () => props.config.onDraw?.());

  return [
    el(
      'span',
      {
        class: 'view',
        contenteditable: 'true',
        'data-theme': theme,
        get 'data-read-only'() {
          return String(props.readOnly);
        },
        get 'data-accent'() {
          return props.config.accent;
        },
        get 'data-clicks'() {
          return String(clicks.get());
        },
      },
      () => () => `${props.data.label}:${props.data.count}`
    ),
    el('button', { class: 'click', onClick: () => clicks.set(clicks.get() + 1) }, () => 'click'),
    el('button', { class: 'add', onClick: () => props.commit({ count: props.data.count + 1 }) }, () => 'add'),
    el('button', { class: 'same', onClick: () => props.commit({ count: props.data.count }) }, () => 'same'),
  ];
};

/** The names of the props a `viewComponent` gets. */
export const ViewBlock = (props: SolidBlockViewProps<CounterData>): unknown =>
  el('em', { class: 'read-view' }, () => Object.keys(props).sort((a, b) => a.localeCompare(b)).join(','));

type Decorator = (child: BlockAPI, index: number) => ChildAttributes;
export type ContainerData = { open: boolean; mark: string };
export type ContainerConfig = { childAttributes?: Decorator; childContentAttributes?: Decorator };

export const ContainerBlock = (props: SolidBlockRenderProps<ContainerData, ContainerConfig>): unknown => {
  const local = solid.cell('one');
  const isOpen = solid.memo(() => props.data.open);

  return [
    el('header', { ref: (element: HTMLElement) => props.toolbarAnchorRef(element) }, () => [
      el('button', { class: 'fold', onClick: () => props.commit({ open: !props.data.open }) }, () => 'fold'),
      el('button', { class: 'local', onClick: () => local.set('two') }, () => 'local'),
    ]),
    solid.memo(() =>
      isOpen()
        ? solid.component(solid.untrack(() => props.BlockChildren), {
            childAttributes: (child: BlockAPI, index: number) => ({
              'data-step-index': String(index),
              'data-local': local.get(),
              [`data-mark-${props.data.mark}`]: '',
              ...props.config.childAttributes?.(child, index),
            }),
            get childContentAttributes() {
              return props.config.childContentAttributes;
            },
          })
        : null
    ),
  ];
};

export type ListData = { rows: { name: string }[] };

/** Edits rows it owns, in place, and commits the same list again. */
export const ListBlock = (props: SolidBlockRenderProps<ListData>): unknown => {
  const rows = solid.untrack(() => props.data.rows.map((row) => ({ ...row })));

  return [
    el('ul', {}, () => {
      const items = solid.mapList(() => props.data.rows, (row) => el('li', {}, () => row.name));

      return () => items();
    }),
    el('button', {
      class: 'push',
      onClick: () => {
        rows.push({ name: `row ${rows.length}` });
        props.commit({ rows });
      },
    }, () => 'push'),
    el('button', {
      class: 'rename',
      onClick: () => {
        rows[0].name = 'renamed';
        props.commit({ rows });
      },
    }, () => 'rename'),
  ];
};

export const ToolIcon = (): unknown =>
  el('svg', { 'data-testid': 'icon', viewBox: '0 0 20 20' }, () => [el('path', { d: 'M0 0' }), () => null]);

export const ToolTitle = (): unknown => {
  const theme = useTheme();

  return el('span', { 'data-testid': 'live-title' }, () => theme ?? 'Quote');
};

export type InlineConfig = { color?: string; onGone?: () => void };

/** Reads the tool from context, one component below the icon. */
export const InlineNested = (): unknown => {
  const tool = useInlineTool<InlineConfig, { color: string }>();

  return el(
    'button',
    {
      class: 'nested',
      'data-has-api': String(tool.api !== undefined),
      'data-has-mark': String(tool.mark !== null),
      onClick: () => tool.mark?.apply({ color: 'red' }),
    },
    () => () => `${tool.active}:${tool.config.color ?? ''}`
  );
};

export const InlineIcon = (props: SolidInlineToolRenderProps<InlineConfig>): unknown => {
  const clicks = solid.cell(0);

  onCleanup(() => solid.untrack(() => props.config.onGone?.()));

  return [
    el(
      'button',
      {
        class: 'inline-icon',
        get 'data-clicks'() {
          return String(clicks.get());
        },
        onClick: () => clicks.set(clicks.get() + 1),
      },
      () => () => `${props.active}:${props.config.color ?? ''}`
    ),
    solid.component(InlineNested, {}),
  ];
};
