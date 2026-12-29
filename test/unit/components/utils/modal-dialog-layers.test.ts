import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openModalDialog } from '../../../../src/components/utils/modal-dialog';
import type { ModalDialogHandle, OpenModalDialogOptions } from '../../../../src/components/utils/modal-dialog';
import { watchLayers } from '../../../../src/components/utils/open-layers';
import type { LayerChangedPayload } from '../../../../types/events/editor-events';

describe('a dialog tells that it is open', () => {
  let root: HTMLElement;
  let told: LayerChangedPayload[];
  let stop: () => void;

  const open = (options: Partial<OpenModalDialogOptions> = {}): ModalDialogHandle => {
    const content = document.createElement('div');

    content.append(document.createElement('button'));
    const handle: ModalDialogHandle = openModalDialog({ content, directionSource: root, onDismiss: () => handle.close(), ...options });

    return handle;
  };
  const states = (): boolean[] => told.map((layer) => layer.open);

  beforeEach(() => {
    root = document.createElement('div');
    root.setAttribute('data-blok-editor', '');
    document.body.append(root);
    told = [];
    stop = watchLayers(() => root, (layer) => told.push(layer));
  });

  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('once when it opens and once when it closes', () => {
    const handle = open();

    handle.close();
    handle.close();

    expect(told[0]).toMatchObject({ kind: 'dialog', coversWindow: false });
    expect(states()).toEqual([true, false]);
  });

  it('close() does what Escape does, and the focus goes back', () => {
    const opener = document.createElement('button');

    root.append(opener);
    opener.focus();
    const reasons: string[] = [];
    const handle: ModalDialogHandle = open({ onDismiss: (reason) => {
      reasons.push(reason);
      handle.close();
    } });

    expect(told[0].close()).toBe(true);
    expect(reasons).toEqual(['escape']);
    expect(opener).toHaveFocus();
  });

  it('a dialog that loses words on Escape says what Back does instead', () => {
    const onDismiss = vi.fn();
    const handle: ModalDialogHandle = open({ onDismiss, onBack: () => handle.close() });

    expect(told[0].close()).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('close() of one that asks first says that it stays', () => {
    open({ onDismiss: vi.fn() });

    expect(told[0].close()).toBe(false);
    expect(states()).toEqual([true]);
  });

  it('it is gone when the closing motion starts, not when it ends', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Chrome/140');
    const style = document.createElement('div').style;

    style.animationName = 'fade';
    vi.spyOn(window, 'getComputedStyle').mockReturnValue(style);
    const handle = open();

    handle.closeAnimated();
    expect(handle.content.isConnected).toBe(true);
    expect(states()).toEqual([true, false]);
    handle.close();
    expect(states()).toEqual([true, false]);
  });

  it.each([
    ['fills the window', 1024, 768, true],
    ['is a card over it', 400, 300, false],
    ['is as wide as the window and not as high', 1024, 300, false],
  ])('%s', (_name, width, height, covers) => {
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
    const surface = document.createElement('div');

    Object.defineProperties(surface, { offsetWidth: { value: width }, offsetHeight: { value: height } });
    open({ content: surface }).close();

    expect(told[0].coversWindow).toBe(covers);
  });

  it('a preview is named so, and covers the window', () => {
    open({ kind: 'preview' }).close();

    expect(told[0]).toMatchObject({ kind: 'preview', coversWindow: true });
  });

  it('a question that is put into the page later is told once it is there', async () => {
    const handle = open({ container: null });

    root.append(handle.content);
    await Promise.resolve();
    expect(states()).toEqual([true]);
    handle.close();
    expect(states()).toEqual([true, false]);
  });
});
