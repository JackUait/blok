import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Blok } from '../../../../src/blok';
import { openModalDialog } from '../../../../src/components/utils/modal-dialog';
import type { Events } from '../../../../types/api';
import type { LayerChangedPayload } from '../../../../types/events/editor-events';

interface Editor {
  destroy: () => void;
  told: LayerChangedPayload[];
  holder: HTMLElement;
}

const editors: Editor[] = [];

const createEditor = async (): Promise<Editor> => {
  const holder = document.createElement('div');

  document.body.append(holder);
  const blok = new Blok({ holder, minHeight: 50, tabSync: false });

  await blok.isReady;
  // `events` reaches the instance through the API prototype swap; the class type does not list it.
  const { events } = blok as unknown as { events: Events };
  const told: LayerChangedPayload[] = [];

  events.on('layer:changed', (layer) => told.push(layer));
  const editor = { destroy: (): void => blok.destroy(), told, holder };

  editors.push(editor);

  return editor;
};

const ask = ({ holder }: Editor): void => {
  const handle = openModalDialog({ content: document.createElement('div'), directionSource: holder.querySelector('[data-blok-editor]'), onDismiss: () => handle.close() });
};

describe("the editor's event layer:changed", () => {
  beforeEach(() => {
    editors.length = 0;
  });

  afterEach(() => {
    editors.forEach(({ destroy }) => destroy());
    document.body.replaceChildren();
  });

  it('tells a host of a dialog, and lets it close the dialog', async () => {
    const editor = await createEditor();

    ask(editor);
    expect(editor.told).toHaveLength(1);
    expect(editor.told[0]).toMatchObject({ kind: 'dialog', open: true });
    expect(editor.told[0].close()).toBe(true);
    expect(editor.told[1]).toMatchObject({ id: editor.told[0].id, open: false });
  });

  it('of two editors on a page only the one with the dialog tells', async () => {
    const [first, second] = [await createEditor(), await createEditor()];

    ask(second);
    expect(first.told).toHaveLength(0);
    expect(second.told).toHaveLength(1);
  });

  it('an editor that is destroyed still tells that its dialog is gone, once', async () => {
    const editor = await createEditor();

    ask(editor);
    editor.destroy();
    editors.length = 0;

    expect(editor.told.map(({ open }) => open)).toEqual([true, false]);
  });
});
