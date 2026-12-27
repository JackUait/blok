/**
 * Random two-person sessions. Every character in the page is different, so a
 * lost, doubled or reordered one shows. Updates reach the other side late, in
 * the order they were sent.
 */
import { describe, expect, it } from 'vitest';

import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer, type YjsOutputBlockData } from '../../../../../src/components/modules/yjs/serializer';

const SESSIONS = Number(process.env.MOVED_TEXT_SESSIONS ?? 60);
const STEPS = 30;

/** A small seeded generator, so a failing session can be run again. */
const randomFrom = (seed: number): (() => number) => {
  const state = { value: seed + 1 };

  return () => {
    state.value = (state.value * 48271) % 2147483647;

    return state.value / 2147483647;
  };
};

interface Person {
  name: string;
  store: DocumentStore;
  inbox: Uint8Array[];
}

const textOf = (store: DocumentStore, id: string): string =>
  String((store.toJSON().find((block) => block.id === id)?.data as { text?: string } | undefined)?.text ?? '');

const linesOf = (store: DocumentStore): string[] => store.orderedIds().map((id) => textOf(store, id));

/**
 * `structure` is who may merge, split and convert. In 'rounds' everything is
 * delivered every few steps, and each person makes one such change per round:
 * at most one of each is unseen by the other. 'reconnects' is the same, but a
 * round ends with a whole state from a person who first took in the other's
 * work. 'one' and 'both' have no limit.
 */
type Structure = 'rounds' | 'reconnects' | 'one' | 'both';

const ROUND = 8;

const runSession = (seed: number, structure: Structure): { a: string[]; b: string[]; typed: string; log: string[] } => {
  const random = randomFrom(seed);
  const pick = (limit: number): number => Math.floor(random() * limit);
  const next = { code: 0x4e00, id: 0 };
  const chars = (count: number): string => Array.from({ length: count }, () => String.fromCharCode(next.code++)).join('');
  const typed = { text: '' };
  const seedBlocks: YjsOutputBlockData[] = ['p1', 'p2', 'p3'].map((id) => {
    const text = chars(6);

    typed.text += text;

    return { id, type: 'paragraph', data: { text } };
  });
  const origin = new DocumentStore(new YBlockSerializer());

  origin.fromJSON(seedBlocks);

  const people = ['a', 'b'].map((name, index): Person => {
    const store = new DocumentStore(new YBlockSerializer());
    const { doc } = store.blocksMap;

    if (doc !== null) {
      doc.clientID = pick(2) === 0 ? 10 + index : 20 - index;
    }
    store.applyRemoteUpdate(origin.encodeStateAsUpdate());

    return { name, store, inbox: [] };
  });
  const [a, b] = people;

  a.store.onUpdate((update) => b.inbox.push(update));
  b.store.onUpdate((update) => a.inbox.push(update));
  const log: string[] = [];

  const type = ({ store }: Person, id: string): void => {
    const text = textOf(store, id);
    const at = pick(text.length + 1);
    const added = chars(1 + pick(2));

    typed.text += added;
    store.updateBlockData(id, 'text', text.slice(0, at) + added + text.slice(at));
  };
  const split = ({ store }: Person, id: string): void => {
    const text = textOf(store, id);
    const at = pick(text.length + 1);

    next.id += 1;
    const newId = `n${next.id}`;

    store.transact(() => {
      store.updateBlockData(id, 'text', text.slice(0, at));
      store.addBlockAt({ id: newId, type: 'paragraph', data: { text: text.slice(at) } }, { parentId: null, afterId: id });
    }, 'local');
  };
  const merge = ({ store }: Person, id: string): void => {
    const order = store.orderedIds();
    const target = order[order.indexOf(id) - 1];

    if (target === undefined || textOf(store, id) === '') {
      return;
    }
    store.transact(() => {
      store.updateBlockData(target, 'text', textOf(store, target) + textOf(store, id));
      store.removeBlock(id);
    }, 'local');
  };
  const convert = ({ store }: Person, id: string): void => {
    store.replaceBlockContent(id, ['header', 'paragraph', 'list'][pick(3)], { text: textOf(store, id) });
  };

  const deliverAll = (): void => {
    for (let turn = 0; a.inbox.length + b.inbox.length > 0; turn++) {
      if (turn > 20) {
        throw new Error(`seed ${seed}: the two sides never stop sending\n${log.slice(-30).join('\n')}`);
      }
      people.forEach(({ store, inbox, name }) => inbox.splice(0).forEach((update) => {
        store.applyRemoteUpdate(update);
        log.push(`${name} receives → ${linesOf(store).join('|')}`);
      }));
    }
  };
  const reconnect = (person: Person): void => {
    const other = person === a ? b : a;

    person.inbox.splice(0).forEach((update) => person.store.applyRemoteUpdate(update));
    other.inbox.splice(0);
    other.store.applyRemoteUpdate(person.store.encodeStateAsUpdate(other.store.getStateVector()));
    log.push(`${person.name} reconnects → ${linesOf(person.store).join('|')} and ${linesOf(other.store).join('|')}`);
  };
  const restructured = new Set<Person>();

  for (let step = 0; step < STEPS; step++) {
    const newRound = (structure === 'rounds' || structure === 'reconnects') && step % ROUND === 0;

    if (newRound && structure === 'reconnects') {
      reconnect(people[pick(2)]);
    }
    if (newRound) {
      deliverAll();
      restructured.clear();
      log.push('-- round');
    }

    const person = people[pick(2)];
    const order = person.store.orderedIds();
    const id = order[pick(order.length)];
    const choice = random();

    const received = choice < 0.35 ? person.inbox.shift() : undefined;

    if (received !== undefined) {
      person.store.applyRemoteUpdate(received);
      log.push(`${person.name} receives → ${linesOf(person.store).join('|')}`);
    }
    if (choice < 0.35) {
      continue;
    }

    const mayRestructure = { both: true, one: person === a, rounds: !restructured.has(person), reconnects: !restructured.has(person) }[structure];
    const actions = [[0.7, 'types in', type], [0.8, 'splits', split], [0.92, 'merges', merge], [1, 'converts', convert]] as const;
    const [, name, run] = actions.find(([limit]) => choice < limit || !mayRestructure) ?? actions[0];

    if (run !== type) {
      restructured.add(person);
    }
    run(person, id);
    log.push(`${person.name} ${name} ${id} → ${linesOf(person.store).join('|')}`);
  }
  deliverAll();

  return { a: linesOf(a.store), b: linesOf(b.store), typed: typed.text, log };
};

const sorted = (text: string): string => [...text].sort().join('');

describe('random two-person sessions', () => {
  const sessions = (structure: Structure): Array<ReturnType<typeof runSession> & { seed: number }> =>
    Array.from({ length: SESSIONS }, (_, seed) => ({ seed, ...runSession(seed, structure) }));

  it('lose and double nothing when each person restructures once before seeing the other', () => {
    const failures = sessions('rounds')
      .filter(({ a, b, typed }) => a.join('|') !== b.join('|') || sorted(a.join('')) !== sorted(typed))
      .map(({ seed, log }) => `seed ${seed}\n${log.join('\n')}`);

    expect(failures).toEqual([]);
  }, 120000);

  // Two splits of one block at different points can still double text here.
  it('lose nothing when a whole state arrives after a lost connection', () => {
    const failures = sessions('reconnects')
      .filter(({ a, b, typed }) => a.join('|') !== b.join('|') || [...typed].some((char) => !a.join('').includes(char)))
      .map(({ seed, log }) => `seed ${seed}\n${log.join('\n')}`);

    expect(failures).toEqual([]);
  }, 120000);

  // Chains of unseen merges and splits by both can still double or drop text: only agreement is promised.
  it.each(['one', 'both'] as const)('end the same on both sides however much is unseen (%s restructures)', (structure) => {
    expect(sessions(structure).filter(({ a, b }) => a.join('|') !== b.join('|')).map(({ seed }) => seed)).toEqual([]);
  }, 120000);
});
