/**
 * Moving unsent changes off a refused one. Each change still waits for the
 * server when an earlier one is refused, so it is written anew for a page that
 * never had the refused change.
 */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { moveChanges } from '../../../../../src/components/modules/yjs/move-changes';
import { YBlockSerializer, type YjsOutputBlockData } from '../../../../../src/components/modules/yjs/serializer';

const ROUNDS = Number(process.env.MOVE_CHANGES_ROUNDS ?? 2000);
const FIRST_SEED = Number(process.env.MOVE_CHANGES_SEED ?? 1);
const LINES = ['p', 'l', 'c'];
const TEXT = 'words of the plan';

const PAGE: YjsOutputBlockData[] = [
  { id: 'p', type: 'paragraph', data: { text: TEXT } },
  { id: 'l', type: 'list', data: { text: TEXT, style: 'unordered' } },
  { id: 't', type: 'table', data: { content: [[{ blocks: ['c'] }]] }, content: ['c'] },
  { id: 'c', type: 'paragraph', parent: 't', data: { text: TEXT } },
];

const randomFrom = (seed: number): (() => number) => {
  const state = { value: seed + 1 };

  return () => {
    state.value = (state.value * 48271) % 2147483647;

    return state.value / 2147483647;
  };
};

/** A store whose client id is fixed: Yjs orders letters typed at one place by it. */
const storeAs = (client: number, updates: readonly Uint8Array[] = []): DocumentStore => {
  const store = new DocumentStore(new YBlockSerializer());
  const { doc } = store.blocksMap;

  if (doc !== null) {
    doc.clientID = client;
  }
  updates.forEach((update) => store.applyRemoteUpdate(update));

  return store;
};

const textOf = (store: DocumentStore, id: string): string => {
  const text: unknown = store.toJSON().find((block) => block.id === id)?.data.text;

  if (text === undefined) {
    return '';
  }

  return typeof text === 'string' ? text : JSON.stringify(text);
};

/** Runs one edit and hands back its change, as the outbox would keep it. */
const changeOf = (store: DocumentStore, edit: () => void): Uint8Array => {
  const updates: Uint8Array[] = [];
  const stop = store.onUpdate((update) => updates.push(update));

  edit();
  stop();

  return Y.mergeUpdates(updates);
};

const kept = (updates: readonly (Uint8Array | null)[]): Uint8Array[] =>
  updates.filter((update): update is Uint8Array => update !== null);

/** Every letter a change carries, whatever it hangs on. */
const lettersIn = (updates: readonly Uint8Array[]): string =>
  updates.flatMap((update) => Y.decodeUpdate(update).structs)
    .map((struct) => (struct instanceof Y.Item && struct.content instanceof Y.ContentString ? struct.content.str : ''))
    .join('');

const start = (): { room: DocumentStore; mine: DocumentStore } => {
  const room = storeAs(1);

  room.fromJSON(PAGE);

  return { room, mine: storeAs(500, [room.encodeStateAsUpdate()]) };
};

const insertAt = (text: string, at: number, more: string): string => `${text.slice(0, at)}${more}${text.slice(at)}`;

describe('moving unsent changes off a refused one', () => {
  it('keeps letters in an old line and in a new line, and what a peer typed there', () => {
    const { room, mine } = start();
    const refused = changeOf(mine, () => mine.addBlock({ id: 'copy', type: 'paragraph', data: { text: 'copy' } }, 1));
    const changes = [
      changeOf(mine, () => mine.updateBlockData('p', 'text', `${TEXT} abc`)),
      changeOf(mine, () => mine.addBlock({ id: 'new', type: 'paragraph', data: { text: 'typed' } }, 2)),
    ];

    room.updateBlockData('p', 'text', `Peer: ${TEXT}`);

    const { moved, aside } = moveChanges({ room: room.encodeStateAsUpdate(), refused: [refused], changes, clientID: 501 });

    kept(moved).forEach((update) => room.applyRemoteUpdate(update));

    expect(aside).toEqual([null, null]);
    expect(textOf(room, 'p')).toBe(`Peer: ${TEXT} abc`);
    expect(room.orderedIds()).toEqual(['p', 'new', 'l', 't', 'c']);
    expect(textOf(room, 'new')).toBe('typed');
  });

  it('puts aside only what hangs on the refused change', () => {
    const { room, mine } = start();
    const refused = changeOf(mine, () => mine.addBlock({ id: 'copy', type: 'paragraph', data: { text: 'copy' } }, 1));
    const both = Y.mergeUpdates([
      changeOf(mine, () => mine.updateBlockData('copy', 'text', 'copy inside')),
      changeOf(mine, () => mine.updateBlockData('p', 'text', `${TEXT} beside`)),
    ]);
    const { moved, aside } = moveChanges({ room: room.encodeStateAsUpdate(), refused: [refused], changes: [both], clientID: 501 });

    kept(moved).forEach((update) => room.applyRemoteUpdate(update));

    expect(textOf(room, 'p')).toBe(`${TEXT} beside`);
    expect(lettersIn(kept(aside)), 'the words that have no line').toBe(' inside');
    expect(lettersIn(kept(moved)), 'the same words went to the room as well').toBe(' beside');
  });

  it('puts letters aside in a line of the old shape, which the refused letter had rewritten', () => {
    const { room, mine } = start();
    const data = room.getBlockById('p')?.get('data');

    if (data instanceof Y.Map) {
      data.set('text', new Y.Text(TEXT));
    }
    mine.applyRemoteUpdate(room.encodeStateAsUpdate());

    const refused = changeOf(mine, () => mine.updateBlockData('p', 'text', `${TEXT}#`));
    const changes = [changeOf(mine, () => mine.updateBlockData('p', 'text', `${TEXT}# abc`))];
    const { moved, aside } = moveChanges({ room: room.encodeStateAsUpdate(), refused: [refused], changes, clientID: 501 });

    kept(moved).forEach((update) => room.applyRemoteUpdate(update));

    expect(textOf(room, 'p')).toBe(TEXT);
    expect(lettersIn(kept(aside))).toBe(' abc');
  });

  it('leaves a line that the refused change had deleted, and the letters typed elsewhere', () => {
    const { room, mine } = start();
    const refused = changeOf(mine, () => mine.removeBlock('l'));
    const changes = [changeOf(mine, () => mine.updateBlockData('p', 'text', `${TEXT}!`))];
    const { moved } = moveChanges({ room: room.encodeStateAsUpdate(), refused: [refused], changes, clientID: 501 });

    kept(moved).forEach((update) => room.applyRemoteUpdate(update));

    expect(room.orderedIds()).toEqual(['p', 'l', 't', 'c']);
    expect([textOf(room, 'p'), textOf(room, 'l')]).toEqual([`${TEXT}!`, TEXT]);
  });

  it('keeps a value that was set again after a refused one', () => {
    const { room, mine } = start();
    const refused = changeOf(mine, () => mine.updateBlockData('l', 'style', 'ordered'));
    const changes = [changeOf(mine, () => mine.updateBlockData('l', 'style', 'checklist'))];
    const { moved } = moveChanges({ room: room.encodeStateAsUpdate(), refused: [refused], changes, clientID: 501 });

    kept(moved).forEach((update) => room.applyRemoteUpdate(update));

    expect(room.toJSON().find(({ id }) => id === 'l')?.data).toMatchObject({ style: 'checklist' });
  });

  it('does not write a change twice that the room took without an answer', () => {
    const { room, mine } = start();
    const changes = [
      changeOf(mine, () => mine.updateBlockData('p', 'text', `${TEXT} one`)),
      changeOf(mine, () => mine.updateBlockData('p', 'text', `${TEXT} one two`)),
    ];

    room.applyRemoteUpdate(changes[0]);

    const { moved, aside } = moveChanges({ room: room.encodeStateAsUpdate(), refused: [], changes, clientID: 501 });

    kept(moved).forEach((update) => room.applyRemoteUpdate(update));

    expect(aside).toEqual([null, null]);
    expect(textOf(room, 'p')).toBe(`${TEXT} one two`);
  });

  it('answers for each change on its own, so that one more refusal takes only that one', () => {
    const { room, mine } = start();
    const refused = changeOf(mine, () => mine.updateBlockData('p', 'text', `# ${TEXT}`));
    const changes = ['1', '2', '3'].map((digit) => changeOf(mine, () => mine.updateBlockData('p', 'text', `${textOf(mine, 'p')}${digit}`)));
    const { moved, aside } = moveChanges({ room: room.encodeStateAsUpdate(), refused: [refused], changes, clientID: 501 });

    expect([moved.length, aside.length]).toEqual([3, 3]);
    expect(moved.map((update) => (update === null ? '' : lettersIn([update])))).toEqual(['1', '2', '3']);
  });

  /**
   * Digits are the person's, `#` is refused at once, `@` is refused later, and
   * capitals are the peer's. Each is typed once, so a lost, doubled or moved one shows.
   */
  const play = (seed: number): string[] => {
    const random = randomFrom(seed);
    const pick = (limit: number): number => Math.floor(random() * limit);
    const { room, mine } = start();
    const line = (): string => LINES[pick(LINES.length)];
    const edit = (store: DocumentStore, typed: string): Uint8Array => {
      const id = line();
      const text = textOf(store, id);
      const cut = text.search(/[a-z]{2}/);
      // Only letters of the page are deleted, so every digit has to arrive.
      const left = cut >= 0 && pick(4) === 0 ? `${text.slice(0, cut)}${text.slice(cut + 2)}` : text;

      return changeOf(store, () => store.updateBlockData(id, 'text', insertAt(left, pick(left.length + 1), typed)));
    };
    const refused = edit(mine, '#');
    const second = pick(10);
    const changes = [...'0123456789'].map((digit, at) => edit(mine, at === second ? '@' : digit));
    const wanted = LINES.map((id) => textOf(mine, id).replace(/[^0-9]/g, ''));

    edit(room, 'P');

    const once = moveChanges({ room: room.encodeStateAsUpdate(), refused: [refused], changes, clientID: 501 });

    kept(once.moved.slice(0, second)).forEach((update) => room.applyRemoteUpdate(update));
    edit(room, 'Q');

    const twice = moveChanges({
      room: room.encodeStateAsUpdate(),
      refused: kept([once.moved[second]]),
      changes: kept(once.moved.slice(second + 1)),
      clientID: 502,
    });

    kept(twice.moved).forEach((update) => room.applyRemoteUpdate(update));

    const lines = LINES.map((id) => textOf(room, id));
    const all = lines.join('|');
    const again = storeAs(900, [room.encodeStateAsUpdate()]);

    return [
      ...LINES.flatMap((id, at) => (lines[at].replace(/[^0-9]/g, '') === wanted[at] ? [] : [`${id}: "${lines[at]}", typed ${wanted[at]}`])),
      ...(/[#@]/.test(all) ? [`a refused letter stayed: ${all}`] : []),
      ...(all.replace(/[^PQ]/g, '').length === 2 ? [] : [`a peer's letter is gone or doubled: ${all}`]),
      ...(kept([...once.aside, ...twice.aside]).length === 0 ? [] : ['words with a line of their own were put aside']),
      ...(LINES.every((id, at) => textOf(again, id) === lines[at]) ? [] : ['a newcomer reads another page']),
    ];
  };

  it(`keeps every letter through two refusals, in ${ROUNDS} random rounds`, () => {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + ROUNDS; seed += 1) {
      expect(play(seed), `MOVE_CHANGES_SEED=${seed} MOVE_CHANGES_ROUNDS=1 plays this round again`).toEqual([]);
    }
  }, 120_000);
});
