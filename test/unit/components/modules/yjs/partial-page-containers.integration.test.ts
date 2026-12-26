import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bootExact, P, settle, type Booted } from '../../../undo-audit/helpers/exactness';

interface PartialYjs {
  isPartial: boolean;
  applyRemoteUpdate: (update: Uint8Array, origin: unknown) => void;
  onDocUpdate: (callback: (update: Uint8Array) => void) => () => void;
  toJSON: () => Array<{ id?: string }>;
}

/** Containers as a peer's page holds them, their children left out. */
const containers = (listed: boolean): Uint8Array => {
  const doc = new Y.Doc();
  const add = (id: string, type: string, parentId: string | null, children: string[]): void => {
    const block = new Y.Map<unknown>();

    doc.getMap('blocks').set(id, block);
    block.set('id', id);
    block.set('type', type);
    block.set('data', new Y.Map());
    block.set('contentIds', Y.Array.from(children));
    if (parentId === null) {
      doc.getArray('root').push([id]);
    } else {
      block.set('parentId', parentId);
    }
  };
  const missing = (id: string): string[] => (listed ? [id] : []);

  add('callout', 'callout', null, missing('callout-line'));
  add('columns', 'column_list', null, ['left', 'right']);
  add('left', 'column', 'columns', missing('left-line'));
  add('right', 'column', 'columns', missing('right-line'));
  add('bare-columns', 'column_list', null, missing('gone-column'));
  add('tabs', 'tabs', null, ['tab', ...missing('gone-tab')]);
  add('tab', 'tab', 'tabs', missing('tab-line'));
  add('toggle', 'toggle', null, missing('toggle-line'));

  return Y.encodeStateAsUpdate(doc);
};

const booted: Booted[] = [];

afterEach(async () => {
  await Promise.all(booted.splice(0).map((one) => one.destroy()));
});

describe('containers on a part of the page', () => {
  it.each([
    { name: 'their children are named but not here yet', listed: true },
    { name: 'their children are not even named yet', listed: false },
  ])('write nothing while $name', async ({ listed }) => {
    const editor = await bootExact([P('p', 'text')]);

    booted.push(editor);
    const yjs = editor.editor.module.yjsManager as unknown as PartialYjs;
    const writes: Uint8Array[] = [];

    yjs.isPartial = true;
    yjs.applyRemoteUpdate(containers(listed), {});
    const before = yjs.toJSON();

    yjs.onDocUpdate((update) => writes.push(update));
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(before.map((block) => block.id)).toEqual(expect.arrayContaining(['callout', 'left', 'right', 'tabs', 'toggle']));
    expect(yjs.toJSON()).toEqual(before);
    expect(writes).toHaveLength(0);
  });
});
