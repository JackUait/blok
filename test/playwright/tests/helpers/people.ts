import type { Page } from '@playwright/test';
import { Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { Doc } from 'yjs';

import type { OutputBlockData } from '@/types';

/** Somebody else in the room, who has no editor: only the messages a real one would send. */
export interface Person {
  awareness: Awareness;
  clientId: number;
}

export const people = (count: number): Person[] => Array.from({ length: count }, (_, index) => {
  const doc = new Doc();

  doc.clientID = 1000 + index;

  return { awareness: new Awareness(doc), clientId: doc.clientID };
});

/** The awareness message a person sends: `[1][length][update]`. */
export const caretMessage = ({ awareness, clientId }: Person, block: string, head: number, anchor = head): number[] => {
  awareness.setLocalState({
    user: { name: `Person ${clientId}` },
    blockId: block,
    caret: { blockId: block, inputIndex: 0, anchor, head },
    activeAt: Date.now(),
  });

  const update = Array.from(encodeAwarenessUpdate(awareness, [clientId]));
  const length = update.length < 128 ? [update.length] : [(update.length % 128) + 128, Math.floor(update.length / 128)];

  return [1, ...length, ...update];
};

/** Gives a page of the collaboration harness these messages, each in its own task, as a real socket does. */
export const sendToRoom = (page: Page, doc: string, messages: number[][]): Promise<void> => page.evaluate(async ([room, all]) => {
  const channel = new BroadcastChannel(`blok-collab:${room}`);

  all.forEach((message) => channel.postMessage(new Uint8Array(message)));
  await new Promise((resolve) => {
    setTimeout(resolve, 400);
  });
  channel.close();
}, [doc, messages] as const);

export const insertBlocks = async (page: Page, name: string, blocks: OutputBlockData[]): Promise<void> => {
  await page.evaluate(([editor, payload]) => {
    window.__collabEditors?.[editor].blocks.insertMany(payload, 0);
  }, [name, blocks] as const);
  await page.locator(`[data-blok-id="${blocks[blocks.length - 1].id}"]`).waitFor({ state: 'attached' });
};
