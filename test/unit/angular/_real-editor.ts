import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Type } from '@angular/core';
import type { Blok, OutputData } from '@/types';

/** Helpers for tests that boot the real core inside an Angular host. */
export interface EditorHost {
  editor: Blok | null;
}

export interface MountedHost<T> {
  fixture: ComponentFixture<T>;
  host: T;
  root: HTMLElement;
}

const mounted: ComponentFixture<unknown>[] = [];

export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const doc = (text: string, id = 'p1'): OutputData => ({ blocks: [{ id, type: 'paragraph', data: { text } }] });

/** Waits for the host's current editor and for its boot save window to pass. */
export const whenReady = async (host: EditorHost): Promise<Blok> => {
  const start = Date.now();

  while (host.editor === null) {
    if (Date.now() - start > 20000) {
      throw new Error('editor never became ready');
    }
    await wait(20);
  }
  await wait(500);

  return host.editor;
};

export const mountHost = async <T extends EditorHost>(type: Type<T>): Promise<MountedHost<T>> => {
  const fixture = TestBed.createComponent(type);
  const root = fixture.nativeElement as HTMLElement;

  mounted.push(fixture);
  document.body.appendChild(root);
  fixture.autoDetectChanges();
  await whenReady(fixture.componentInstance);

  return { fixture, host: fixture.componentInstance, root };
};

export const destroyHosts = (): void => {
  mounted.splice(0).forEach((fixture) => fixture.destroy());
  document.body.innerHTML = '';
};

export const typeInto = (root: Element, text: string, id = 'p1'): void => {
  const editable = root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [data-blok-tool="paragraph"]`);

  if (editable === null) {
    throw new Error(`no editable for ${id}`);
  }
  editable.textContent = text;
  editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'x' }));
};

export const shownText = (root: Element, id = 'p1'): string | null =>
  root.querySelector(`[data-blok-id="${id}"]`)?.textContent ?? null;

/** Text of a saved block, whether its field is a string or rich-text segments. */
export const savedText = (data: OutputData | null | undefined, index = 0): string | null => {
  const text: unknown = data?.blocks[index]?.data.text;

  if (Array.isArray(text)) {
    return text.map((segment: { text?: string }) => segment.text ?? '').join('');
  }

  return typeof text === 'string' ? text : null;
};
