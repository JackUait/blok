import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { ListItem } from '../../../../src/tools/list';
import type { OutputData } from '../../../../types';
import type { MentionPeople } from '../../../../types/configs/people';

interface Runtime {
  isReady: Promise<unknown>;
  destroy: () => void;
  save: () => Promise<OutputData>;
}

const settle = (): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, 0);
});

const PEOPLE: MentionPeople = {
  list: () => [
    { id: 'u1', name: 'Ann Lee', avatarUrl: 'https://example.com/ann.png' },
    { id: 'u2', name: 'Bob Ray' },
  ],
  me: () => 'u2',
};

describe('to-do assignees and due date in the editor', () => {
  const state: { editor?: Runtime; holder?: HTMLDivElement } = {};

  beforeEach(() => {
    vi.clearAllMocks();
    state.holder = document.createElement('div');
    document.body.appendChild(state.holder);
  });

  afterEach(() => {
    state.editor?.destroy();
    state.holder?.remove();
    vi.restoreAllMocks();
  });

  const open = async (data: Record<string, unknown>, people?: MentionPeople): Promise<Runtime> => {
    const editor = new Blok({
      holder: state.holder,
      tools: { list: ListItem },
      ...(people === undefined ? {} : { people }),
      data: { blocks: [{ id: 't', type: 'list', data: { text: 'Ship it', style: 'checklist', ...data } }] },
    }) as unknown as Runtime;

    state.editor = editor;
    await editor.isReady;
    await settle();
    await settle();

    return editor;
  };

  const box = (): HTMLElement => {
    const found = state.holder?.querySelector<HTMLElement>('[data-blok-todo-box]');

    if (found === null || found === undefined) {
      throw new Error('no to-do box');
    }

    return found;
  };

  it('paints each assignee as an 18px avatar and names them for a screen reader', async () => {
    await open({ assignees: [{ id: 'u1' }, { id: 'u2' }] }, PEOPLE);
    const button = box().querySelector<HTMLElement>('[data-blok-todo-assignee]');

    expect(button?.getAttribute('aria-label')).toBe('Assignee: Ann Lee, Bob Ray');
    expect(button?.children).toHaveLength(2);
    expect(button?.querySelector('img')?.getAttribute('src')).toBe('https://example.com/ann.png');
    expect(button?.children[0].classList.contains('size-[18px]')).toBe(true);
  });

  for (const [when, delay] of [['at once', 0], ['after a delay', 5]] as const) {
    it(`asks for the people once when the list fails ${when}, and names the assignee after a later load works`, async () => {
      const answer = { fails: true };
      const list = vi.fn(async () => {
        // An endless loop of failures would never let this test end.
        if (list.mock.calls.length > 20) {
          return new Promise<never>(() => undefined);
        }
        if (delay > 0) {
          await new Promise((resolve) => {
            setTimeout(resolve, delay);
          });
        }
        if (answer.fails) {
          throw new Error('down');
        }

        return [{ id: 'u1', name: 'Ann Lee' }];
      });

      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      await open({ assignees: [{ id: 'u1' }] }, { list });
      await new Promise((resolve) => {
        setTimeout(resolve, 200);
      });
      const button = box().querySelector<HTMLElement>('[data-blok-todo-assignee]');

      expect(list).toHaveBeenCalledTimes(1);
      expect(button?.getAttribute('aria-label')).not.toContain('Ann Lee');

      answer.fails = false;
      button?.click();
      await vi.waitFor(() => expect(button?.getAttribute('aria-label')).toBe('Assignee: Ann Lee'), { timeout: 10000 });
      expect(list).toHaveBeenCalledTimes(2);
    });
  }

  it('offers Add assignee only when the editor has people', async () => {
    await open({}, PEOPLE);
    expect(box().querySelector('[data-blok-todo-add="assignee"]')).not.toBeNull();
    state.editor?.destroy();
    state.holder?.replaceChildren();

    await open({});
    expect(box().querySelector('[data-blok-todo-add="assignee"]')).toBeNull();
    expect(box().querySelector('[data-blok-todo-add="due"]')).not.toBeNull();
  });

  it('opens the date picker from Add due date', async () => {
    await open({}, PEOPLE);
    box().querySelector<HTMLElement>('[data-blok-todo-add="due"]')?.click();
    await vi.waitFor(() => expect(document.querySelector('[data-blok-database-date-editor]')).not.toBeNull(), { timeout: 10000 });
  });

  it('opens the person picker from Add assignee', async () => {
    await open({}, PEOPLE);
    box().querySelector<HTMLElement>('[data-blok-todo-add="assignee"]')?.click();
    await vi.waitFor(() => expect(document.querySelector('[data-blok-database-person-editor]')).not.toBeNull(), { timeout: 10000 });
  });
});
