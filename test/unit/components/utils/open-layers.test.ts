import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openLayer, watchLayers } from '../../../../src/components/utils/open-layers';
import type { LayerChangedPayload } from '../../../../types/events/editor-events';

const editor = (): HTMLElement => {
  const root = document.createElement('div');

  root.setAttribute('data-blok-editor', '');
  document.body.append(root);

  return root;
};

const partOf = (parent: HTMLElement): HTMLElement => {
  const part = document.createElement('div');

  parent.append(part);

  return part;
};

describe('open layers', () => {
  const stops: Array<() => void> = [];
  let root: HTMLElement;
  let told: LayerChangedPayload[];

  const watch = (of: HTMLElement, into: LayerChangedPayload[]): (() => void) => {
    const stop = watchLayers(() => of, (layer) => into.push(layer));

    stops.push(stop);

    return stop;
  };
  const seen = (): Array<[boolean, string]> => told.map(({ open, id }) => [open, id]);

  beforeEach(() => {
    root = editor();
    told = [];
    watch(root, told);
  });

  afterEach(() => {
    stops.splice(0).forEach((stop) => stop());
    document.body.replaceChildren();
  });

  it('tells once that a layer opens and once that it is gone, with one id', () => {
    const layer = openLayer({ kind: 'sheet', coversWindow: false, element: partOf(document.body), from: [partOf(root)], close: vi.fn() });

    layer.end();
    layer.end();

    expect(told).toHaveLength(2);
    expect(told[0]).toMatchObject({ kind: 'sheet', coversWindow: false, open: true });
    expect(told[1]).toMatchObject({ id: told[0].id, kind: 'sheet', coversWindow: false, open: false });
  });

  it('gives each layer an id of its own', () => {
    const open = (): void => openLayer({ kind: 'dialog', coversWindow: true, element: partOf(document.body), from: [root], close: vi.fn() }).end();

    open();
    open();

    expect(new Set(told.map(({ id }) => id)).size).toBe(2);
  });

  it('close() says true when the layer went, and has told so before it returns', () => {
    const layer = openLayer({ kind: 'dialog', coversWindow: false, element: partOf(document.body), from: [root], close: () => layer.end() });

    expect(told[0].close()).toBe(true);
    expect(told).toHaveLength(2);
  });

  it('close() says false when the layer stays, and nothing is told', () => {
    openLayer({ kind: 'dialog', coversWindow: false, element: partOf(document.body), from: [root], close: vi.fn() });

    expect(told[0].close()).toBe(false);
    expect(told).toHaveLength(1);
  });

  it('close() of a layer that is gone does nothing and says true', () => {
    const close = vi.fn();
    const layer = openLayer({ kind: 'dialog', coversWindow: false, element: partOf(document.body), from: [root], close });

    layer.end();

    expect(told[0].close()).toBe(true);
    expect(close).not.toHaveBeenCalled();
  });

  it('a page of a sheet is told gone before the sheet under it', () => {
    const sheet = openLayer({ kind: 'sheet', coversWindow: false, element: partOf(document.body), from: [root], close: vi.fn() });

    openLayer({ kind: 'sheet', coversWindow: false, element: partOf(document.body), under: sheet, from: [], close: vi.fn() });
    sheet.end();

    const [menu, page] = [told[0].id, told[1].id];

    expect(seen()).toEqual([[true, menu], [true, page], [false, page], [false, menu]]);
  });

  it('a layer opened from another one belongs to the same editor', () => {
    const element = partOf(document.body);

    openLayer({ kind: 'sheet', coversWindow: false, element, from: [root], close: vi.fn() });
    openLayer({ kind: 'dialog', coversWindow: false, element: partOf(document.body), from: [partOf(element)], close: vi.fn() });

    expect(told).toHaveLength(2);
  });

  it('a second question opened from a layer that has just gone still finds its editor', () => {
    const element = partOf(document.body);
    const other: LayerChangedPayload[] = [];

    watch(editor(), other);
    openLayer({ kind: 'sheet', coversWindow: false, element, from: [root], close: vi.fn() }).end();
    openLayer({ kind: 'dialog', coversWindow: false, element: partOf(document.body), from: [partOf(element)], close: vi.fn() });

    expect(told).toHaveLength(3);
    expect(other).toHaveLength(0);
  });

  it('each editor is told of its own layers only', () => {
    const other: LayerChangedPayload[] = [];
    const second = editor();

    watch(second, other);
    openLayer({ kind: 'dialog', coversWindow: false, element: partOf(document.body), from: [partOf(second)], close: vi.fn() });

    expect(told).toHaveLength(0);
    expect(other).toHaveLength(1);
  });

  it('a layer of an editor inside a row page is told to the outer editor, once', () => {
    const inner = partOf(root);
    const innerTold: LayerChangedPayload[] = [];

    inner.setAttribute('data-blok-editor', '');
    watch(inner, innerTold);
    openLayer({ kind: 'sheet', coversWindow: false, element: partOf(document.body), from: [partOf(inner)], close: vi.fn() });

    expect(told).toHaveLength(1);
    expect(innerTold).toHaveLength(0);
  });

  it('a layer from the page title outside the editor belongs to the editor of that title', () => {
    const header = partOf(document.body);

    root.setAttribute('data-blok-instance', '7');
    header.setAttribute('data-blok-page-header', '');
    header.setAttribute('data-blok-instance', '7');
    watch(editor(), []);
    openLayer({ kind: 'sheet', coversWindow: false, element: partOf(document.body), from: [partOf(header)], close: vi.fn() });

    expect(told).toHaveLength(1);
  });

  it('a layer with no known place belongs to the only editor there is, and to none of two', () => {
    openLayer({ kind: 'dialog', coversWindow: false, element: partOf(document.body), from: [null, undefined, document.body], close: vi.fn() });
    expect(told).toHaveLength(1);

    const other: LayerChangedPayload[] = [];

    watch(editor(), other);
    openLayer({ kind: 'dialog', coversWindow: false, element: partOf(document.body), from: [document.body], close: vi.fn() });

    expect(told).toHaveLength(1);
    expect(other).toHaveLength(0);
  });

  it('an editor that goes away tells that its layers are gone, newest first, and nothing after', () => {
    const own: LayerChangedPayload[] = [];
    const second = editor();
    const stop = watch(second, own);
    const open = (): { end: () => void } =>
      openLayer({ kind: 'dialog', coversWindow: false, element: partOf(document.body), from: [second], close: vi.fn() });
    const first = open();

    open();
    stop();
    first.end();

    expect(own.map(({ open: isOpen, id }) => [isOpen, id])).toEqual([[true, own[0].id], [true, own[1].id], [false, own[1].id], [false, own[0].id]]);
    expect(told).toHaveLength(0);
  });
});
