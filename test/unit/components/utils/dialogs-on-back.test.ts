import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchLayers } from '../../../../src/components/utils/open-layers';
import { PageLayoutBuilder, type PageLayoutBuilderOptions } from '../../../../src/tools/database/page-layout-builder';
import { openFilePreview } from '../../../../src/tools/file/preview-modal';
import { openAltPopover } from '../../../../src/tools/image/alt-popover';
import type { LayerChangedPayload } from '../../../../types/events/editor-events';

describe('dialogs with an answer of their own to Back', () => {
  let anchor: HTMLButtonElement;
  let told: LayerChangedPayload[];
  let stop: () => void;

  beforeEach(() => {
    const root = document.createElement('div');

    root.setAttribute('data-blok-editor', '');
    anchor = document.createElement('button');
    root.append(anchor);
    document.body.append(root);
    told = [];
    stop = watchLayers(() => root, (layer) => told.push(layer));
  });

  afterEach(() => {
    stop();
    document.body.replaceChildren();
  });

  it('the text of a picture is kept, where Escape throws it away', () => {
    const [onSave, onCancel] = [vi.fn(), vi.fn()];

    openAltPopover({ anchor, value: 'Harbour', onSave, onCancel });
    const field = document.querySelector('textarea');

    if (field === null) {
      throw new Error('no field');
    }
    field.value = 'Harbour at dawn';

    expect(told[0].close()).toBe(true);
    expect(onSave).toHaveBeenCalledWith('Harbour at dawn');
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('after Back the text of a picture opens again at once', () => {
    const open = (): (() => void) => openAltPopover({ anchor, value: '', onSave: vi.fn(), onCancel: vi.fn() });

    open();
    told[0].close();
    open();

    expect(told).toHaveLength(3);
  });

  it('a file shown large is a preview', () => {
    openFilePreview({ url: 'https://example.com/a.pdf', fileName: 'a.pdf', directionSource: anchor, labels: { close: 'Close', download: 'Download', preview: 'Preview' } });

    expect(told[0]).toMatchObject({ kind: 'preview', coversWindow: true });
    expect(told[0].close()).toBe(true);
  });

  it.each([[false, true], [true, false]])('the layout of a page with edits %s goes: %s', (edited, goes) => {
    const onDiscard = vi.fn();
    const options: PageLayoutBuilderOptions = {
      title: 'Garden', directionSource: anchor, anchor, hasEdits: () => edited, onApply: vi.fn(), onReset: vi.fn(),
      onDiscard: () => {
        onDiscard();
        builder.close();
      },
      layout: () => ({}) as never, edit: vi.fn(), pages: () => [], previewId: () => null, onPreview: vi.fn(), properties: () => [],
      onAddPin: vi.fn(), onAddToGroup: vi.fn(), onAddToSection: vi.fn(), visibility: () => 'always' as never, setVisibility: vi.fn(), onAddModule: vi.fn(),
    };
    const builder = new PageLayoutBuilder(options);

    expect(told[0].close()).toBe(goes);
    expect(onDiscard).toHaveBeenCalledTimes(goes ? 1 : 0);
    // With edits it asks: the question is a layer of its own, over the builder.
    expect(told.filter(({ open }) => open)).toHaveLength(goes ? 1 : 2);
    builder.close();
  });
});
