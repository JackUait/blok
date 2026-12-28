// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDocumentAgentSession } from '../../../../src/shared/agent/document-session';
import { updateMany } from '../../../../src/shared/tool-actions/peek';
import { createHeadlessAgentSetup } from '../../../../src/view/agent-runtime';

import type { ToolRuntimeRegistry } from '../../../../src/shared/tool-actions/runtime';
import type { OutputData } from '../../../../types/data-formats/output-data';

type Random = (below: number) => number;
type Session = ReturnType<typeof createDocumentAgentSession>;

const setup = createHeadlessAgentSetup({ runtime: 'node' });

const randomFrom = (start: number): Random => {
  const seed = { value: start };

  return (below) => {
    seed.value = (seed.value * 48271) % 2147483647;

    return seed.value % below;
  };
};

const TYPES = ['text', 'number', 'select', 'multiSelect', 'url', 'checkbox', 'date', 'file', 'person'];

/** Values a row may hold, right or wrong for its property: other versions and hosts wrote them. */
const VALUES: unknown[] = [
  'word', '7', 7, true, null, 'o1', ['o1', 'o2'], [], 'https://a.example/x', 'javascript:alert(1)', '<img src=x onerror=alert(1)>',
  [{ url: 'https://a.example/f.png', name: 'f' }], [{ url: 'javascript:alert(1)', name: 'f' }], { start: '2026-01-02' },
  { url: 'javascript:alert(2)' }, { deep: { deeper: { deepest: { value: [1] } } } }, 'a\r\nb', '\u0000',
];

const databaseDocument = (random: Random): OutputData => {
  const ids = Array.from({ length: 6 }, (_, index) => `r${index}`);
  const extra = Array.from({ length: 3 }, (_, index) => ({ id: index === 2 ? 'url' : `p${index}`, type: TYPES[random(TYPES.length)] }));
  const pick = (): unknown => VALUES[random(VALUES.length)];

  return { blocks: [
    { id: 'db', type: 'database', content: ids, data: {
      title: 'T', activeViewId: 'v', views: [{ id: 'v', name: 'V', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['name'] }],
      schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }, ...extra.map((property, index) => ({
        ...property, name: `N${index}`, position: `a${index + 1}`,
        ...(['select', 'multiSelect'].includes(property.type) && { config: { options: [
          { id: 'o1', label: 'One', position: 'a0' }, { id: 'o2', label: 'Two', position: 'a1' },
        ] } }),
      }))],
      ...(random(2) === 0 && { deletedProperties: { gone: { id: 'gone', name: 'Gone', type: 'text', position: 'a9' } } }),
    } },
    ...ids.map((id, index) => ({
      id, type: 'database-row', parent: 'db', data: {
        position: `a${index}`,
        properties: { name: id, ...Object.fromEntries([...extra.map(property => property.id), 'gone'].filter(() => random(4) > 0).map(key => [key, random(3) > 0 ? 'word' : pick()])) },
        ...(random(3) === 0 && { convertedValues: { [extra[0].id]: { type: 'text', value: 'was' }, gone: { type: 'text', value: 'was' } } }),
        ...(random(5) === 0 && { template: true }),
      },
    })),
  ] };
};

const commandOf = (random: Random): { name: string; args: Record<string, unknown> } => {
  const propertyId = ['p0', 'p1', 'url'][random(3)];
  const commands = [
    { name: 'database.duplicateProperty', args: { propertyId } },
    { name: 'database.changePropertyType', args: { propertyId, type: TYPES[random(TYPES.length)] } },
    { name: 'database.deletePropertyPermanently', args: { propertyId: 'gone' } },
    { name: 'database.deleteOption', args: { propertyId, optionId: 'o1', rows: 'keep' } },
    { name: 'database.addProperty', args: { name: 'New', type: TYPES[random(TYPES.length)] } },
  ];
  const command = commands[random(commands.length)];

  return { ...command, args: { id: 'db', ...command.args } };
};

/** Any write a command could ask for, most of them plain. */
const writesOf = (random: Random): Array<{ id: string; patch: Record<string, unknown> }> => Array.from({ length: 4 }, () => {
  const patches: Array<() => Record<string, unknown>> = [
    () => ({ properties: { name: 'x', p0: VALUES[random(VALUES.length)] } }),
    () => ({ properties: { p1: 'javascript:alert(3)' } }),
    () => ({ properties: { url: 'javascript:alert(4)' } }),
    () => ({ properties: null }),
    () => ({ convertedValues: random(2) === 0 ? null : { p0: { type: 'text', value: 'was' } } }),
    () => ({ convertedValues: 'text' }),
    () => ({ cover: 'javascript:alert(5)' }),
    () => ({ position: 'a5', title: 'T' }),
    () => ({}),
  ];
  const plain = random(3) > 0;

  return { id: random(40) === 0 ? 'missing' : `r${random(6)}`, patch: plain ? { properties: { name: `n${random(9)}`, p0: ['a', 'b'] } } : patches[random(patches.length)]() };
});

/** The setup's tools, with the writes in the place of duplicateProperty, and a host's check on rows for `checks`. */
const toolsThatWrite = (writes: ReturnType<typeof writesOf>, checks: boolean): ToolRuntimeRegistry => {
  const [database, row] = [setup.tools.get('database'), setup.tools.get('database-row')];

  if (database === undefined || row === undefined) {
    throw new Error('Expected the database tools.');
  }

  return new Map(setup.tools)
    .set('database', { ...database, actions: { ...database.actions, duplicateProperty: { run: ctx => updateMany(ctx, writes) } } })
    .set('database-row', { ...row, ...(checks && { rejectWrite: data => (JSON.stringify(data).includes('n3') ? 'No n3 here.' : undefined) }) });
};

/** `oneByOne`: ports that promise nothing about text, so every row goes through the full write. */
const open = (document: OutputData, oneByOne: boolean, tools: ToolRuntimeRegistry = setup.tools): Session => {
  const ids = { next: 0 };

  return createDocumentAgentSession({
    document, tools, contract: setup.contract, actor: { id: 'agent:c', name: 'c', kind: 'agent' },
    ports: { ...setup.ports, newId: () => `n${++ids.next}`, ...(oneByOne && { keepsText: undefined }) },
  });
};

describe('a command that writes many rows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Date, 'now').mockImplementation(() => 1_800_000_000_000);
    vi.spyOn(Math, 'random').mockImplementation(() => 0.5);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes, warns and refuses as it does row by row, and writes nothing when it refuses', async () => {
    const outcomes: Record<string, number> = {};

    for (const seed of Array.from({ length: 1500 }, (_, index) => index + 1)) {
      const random = randomFrom(seed * 7919);
      const document = databaseDocument(random);
      const [many, single] = [open(document, false), open(document, true)];
      const before = many.outputText();

      for (const step of [1, 2]) {
        const batch = { commands: Array.from({ length: 1 + random(2) }, () => commandOf(random)) };
        const answers = [await many.execute(batch), await single.execute(batch)];
        const [answer] = answers;
        const where = `seed ${seed} step ${step} ${JSON.stringify(batch)}`;

        expect(JSON.stringify(answer), where).toBe(JSON.stringify(answers[1]));
        expect(JSON.stringify(many.lastEdits()), where).toBe(JSON.stringify(single.lastEdits()));
        expect(many.outputText(), where).toBe(single.outputText());
        if (step === 1 && !answer.ok) {
          expect(many.outputText(), where).toBe(before);
        }
        const outcome = answer.ok ? 'ok' : answer.error.code;

        outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      }
    }

    expect(outcomes.ok).toBeGreaterThan(500);
    expect(outcomes.DATA_REJECTED).toBeGreaterThan(50);
  }, 60_000);

  it('checks every patch as a write of one row does', async () => {
    const outcomes: Record<string, number> = {};

    for (const seed of Array.from({ length: 1000 }, (_, index) => index + 1)) {
      const random = randomFrom(seed * 104_729);
      const document = databaseDocument(random);
      const tools = toolsThatWrite(writesOf(random), random(4) === 0);
      const [many, single] = [open(document, false, tools), open(document, true, tools)];
      const before = many.outputText();
      const batch = { commands: [{ name: 'database.duplicateProperty', args: { id: 'db', propertyId: 'p0' } }] };
      const answers = [await many.execute(batch), await single.execute(batch)];
      const [answer] = answers;
      const outcome = answer.ok ? 'ok' : answer.error.code;

      expect(JSON.stringify(answer), `seed ${seed}`).toBe(JSON.stringify(answers[1]));
      expect(JSON.stringify(many.lastEdits()), `seed ${seed}`).toBe(JSON.stringify(single.lastEdits()));
      expect(many.outputText(), `seed ${seed}`).toBe(answer.ok ? single.outputText() : before);
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
    }

    expect(outcomes.ok).toBeGreaterThan(200);
    expect(outcomes.DATA_REJECTED).toBeGreaterThan(100);
    expect(outcomes.BLOCK_NOT_FOUND).toBeGreaterThan(20);
  }, 60_000);
});
