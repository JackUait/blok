/** Hosts of an editor from `createBlok`, and what the tests do to them. */
import * as Solid from 'solid-js';
import { solid } from '../../src/solid-runtime';
import { BlokContent } from '../../src/BlokContent';
import { useBlokInstance } from '../../src/blok-instance';
import { createBlok } from '../../src/createBlok';
import { BlokProvider } from '../../src/provider';
import type { Accessor } from '../../src/runtime-contract';
import type { CreateBlokConfig } from '../../src/types';
import type { Blok, OutputData } from '@/types';
import { el } from './element';
import { isSolid2, renderComponent, settle, useTheme, type RenderedComponent } from './harness';
import { lastBlok, type MockBlok } from './mock-blok';

export interface HostProps {
  config: CreateBlokConfig;
  recreateKey: unknown;
  defaults: Partial<CreateBlokConfig>;
  shown: boolean;
  onEditor: (editor: Accessor<Blok | null>) => void;
}

/** Hides and shows the editor div without an owner of its own: `shown` gives it no editor. */
const EditorHost = (props: HostProps): unknown => {
  const editor = createBlok(() => props.config, () => props.recreateKey);

  solid.untrack(() => props.onEditor(editor));

  return solid.component(BlokContent, {
    class: 'target',
    get editor() {
      return props.shown ? editor() : null;
    },
  });
};

export const CreateBlokHost = (props: HostProps): unknown =>
  solid.component(BlokProvider, {
    get defaults() {
      return props.defaults;
    },
    get children() {
      return solid.component(EditorHost, props);
    },
  });

export interface Host extends RenderedComponent<HostProps> {
  current(): Blok | null;
}

/** One step for every write inside. Solid 2 does it by itself, Solid 1 runs effects after each write. */
export const batched = (write: () => void): void => {
  if (isSolid2) {
    write();
    solid.settle();

    return;
  }
  (Solid as unknown as { batch(run: () => void): void }).batch(write);
};

/** Render a host. The editor is built when this ends, and it is not ready. */
export const boot = async (props: Partial<HostProps>, options: { theme?: string } = {}): Promise<Host> => {
  const seen: { editor: Accessor<Blok | null> } = { editor: () => null };
  const view = renderComponent(
    CreateBlokHost,
    {
      config: {},
      recreateKey: undefined,
      defaults: {},
      shown: true,
      onEditor: (editor) => {
        seen.editor = editor;
      },
      ...props,
    },
    options
  );

  await settle();

  return { ...view, set: (patch) => batched(() => view.set(patch)), current: () => solid.untrack(() => seen.editor()) };
};

export const start = async (props: Partial<HostProps>, options: { theme?: string } = {}): Promise<{ view: Host; blok: MockBlok }> => {
  const view = await boot(props, options);
  const blok = lastBlok();

  blok.resolveReady();
  await settle();

  return { view, blok };
};

export const doc = (text: string, id = 'a'): OutputData => ({ blocks: [{ id, type: 'paragraph', data: { text } }] });

/** What core holds for one callback. */
export const wired = (key: string, blok: MockBlok = lastBlok()): ((...args: unknown[]) => unknown) => {
  const value = blok.config[key];

  if (typeof value !== 'function') {
    throw new Error(`${key} is not wired`);
  }

  return value as (...args: unknown[]) => unknown;
};

/** What core does when it saves. */
export const emitSave = (blok: MockBlok, data: OutputData): void => {
  wired('onSave', blok)(data, {});
};

/** A block component that shows the context around it. */
export const InstanceProbe = (props: { onEditor?: (editor: Blok | null) => void }): unknown => {
  const theme = useTheme() ?? 'none';
  const editor = useBlokInstance();

  solid.untrack(() => props.onEditor?.(editor()));

  return el('p', { class: 'probe' }, () => () => `${theme} ${editor() === null ? 'none' : 'ready'}`);
};
