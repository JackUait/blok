import { describe, it, expect } from 'vitest';
import { blockBody, drawRows, nextPanel, tintOf, topOf, type Row } from './live-json';

const textOf = (rows: Row[]): string =>
  rows.map((row) => row.pieces.map((p) => p.before + p.mark + p.after).join('') + row.tail).join('\n');

const marksOf = (rows: Row[]): string[] =>
  rows.flatMap((row) => row.pieces.map((p) => p.mark).filter((m) => m !== ''));

describe('live JSON panel', () => {
  describe('tintOf', () => {
    it('gives each block type the color the lab gives it', () => {
      expect(tintOf({ id: 'a', type: 'header' })).toBe('pink');
      expect(tintOf({ id: 'a', type: 'paragraph' })).toBe('paper');
      expect(tintOf({ id: 'a', type: 'quote' })).toBe('orange');
      expect(tintOf({ id: 'a', type: 'callout' })).toBe('pink');
      expect(tintOf({ id: 'a', type: 'code' })).toBe('paper');
      expect(tintOf({ id: 'a', type: 'toggle' })).toBe('green');
      expect(tintOf({ id: 'a', type: 'list', data: { style: 'checklist' } })).toBe('green');
      expect(tintOf({ id: 'a', type: 'list', data: { style: 'unordered' } })).toBe('blue');
      expect(tintOf({ id: 'a', type: 'table' })).toBe('yellow');
    });
  });

  describe('blockBody', () => {
    it('prints a block as save() returned it, with its data one field per line', () => {
      expect(blockBody({ id: 'h', type: 'header', data: { text: 'Spring launch', level: 1 } })).toBe(
        '{\n  "id": "h",\n  "type": "header",\n  "data": {\n    "text": "Spring launch",\n    "level": 1\n  }\n}',
      );
    });

    it('prints empty data as a pair of braces', () => {
      expect(blockBody({ id: 'd', type: 'divider', data: {} })).toBe('{\n  "id": "d",\n  "type": "divider",\n  "data": {}\n}');
    });

    it('breaks a long list in the data onto one line per entry', () => {
      const content = ['aaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbb'];

      expect(blockBody({ id: 't', type: 'toggle', data: { content } })).toBe(
        '{\n  "id": "t",\n  "type": "toggle",\n  "data": {\n    "content": [\n      "aaaaaaaaaaaaaaaaaaaa",\n      "bbbbbbbbbbbbbbbbbbbb"\n    ]\n  }\n}',
      );
    });

    it('keeps a short list and a nested object on one line', () => {
      expect(blockBody({ id: 'x', type: 'x', data: { a: [1, 2], b: { c: true } } })).toBe(
        '{\n  "id": "x",\n  "type": "x",\n  "data": {\n    "a": [1, 2],\n    "b": { "c": true }\n  }\n}',
      );
    });
  });

  describe('topOf', () => {
    it('prints the top-level fields and opens the block list', () => {
      expect(topOf({ time: 5, blocks: [], version: '3.0.0' })).toBe('{\n  "time": 5,\n  "version": "3.0.0",\n  "blocks": [');
    });
  });

  describe('drawRows', () => {
    it('sorts a line into keys, text values and plain values', () => {
      const [row] = drawRows('  "level": 1', null, ',');

      expect(row.indent).toBe(2);
      expect(row.tail).toBe(',');
      expect(row.pieces.map((p) => [p.kind, p.before + p.mark + p.after])).toEqual([
        ['', '  '],
        ['jk', '"level":'],
        ['', ' '],
        ['jl', '1'],
      ]);
    });

    it('marks a string value as text', () => {
      const [row] = drawRows('"text": "a \\" b"', null, '');

      expect(row.pieces.map((p) => [p.kind, p.before + p.mark + p.after])).toEqual([
        ['jk', '"text":'],
        ['', ' '],
        ['jv', '"a \\" b"'],
      ]);
    });

    it('puts the comma on the last line only', () => {
      expect(drawRows('{\n}', null, ',').map((row) => row.tail)).toEqual(['', ',']);
    });

    it('marks nothing on the first draw', () => {
      expect(marksOf(drawRows('{\n  "text": "abc"\n}', null, ''))).toEqual([]);
    });

    it('marks only the part of a line that changed', () => {
      const rows = drawRows('{\n  "text": "abXc"\n}', '{\n  "text": "abc"\n}', '');

      expect(marksOf(rows)).toEqual(['X']);
      expect(textOf(rows)).toBe('{\n  "text": "abXc"\n}');
    });

    it('marks a whole new line, without its indent', () => {
      const rows = drawRows('{\n  "b": 2,\n  "a": 1\n}', '{\n  "a": 1\n}', '');

      expect(marksOf(rows).join('')).toBe('"b": 2,');
    });
  });

  describe('nextPanel', () => {
    const first = nextPanel(null, {
      time: 1,
      blocks: [
        { id: 'h', type: 'header', data: { text: 'A', level: 1 } },
        { id: 'p', type: 'paragraph', data: { text: 'B' } },
      ],
    });

    it('makes one card per saved block, with a comma on all but the last', () => {
      expect(first.cards.map((c) => [c.id, c.type, c.tint, c.comma])).toEqual([
        ['h', 'header', 'pink', ','],
        ['p', 'paragraph', 'paper', ''],
      ]);
    });

    it('lights nothing on the first save', () => {
      expect(first.hit).toBeNull();
      expect(first.lit).toBeNull();
      expect(first.cards.every((c) => !c.fresh && c.old === null)).toBe(true);
    });

    it('lights the card that changed and remembers what it held', () => {
      const next = nextPanel(first, {
        time: 2,
        blocks: [
          { id: 'h', type: 'header', data: { text: 'A', level: 1 } },
          { id: 'p', type: 'paragraph', data: { text: 'Bc' } },
        ],
      });

      expect(next.hit).toBe('p');
      expect(next.lit).toBe('p');
      expect(next.cards[1].old).toBe(first.cards[1].core);
      expect(next.cards[1].rev).toBe(first.cards[1].rev + 1);
    });

    it('leaves a card that did not change as it was', () => {
      const next = nextPanel(first, {
        time: 2,
        blocks: [
          { id: 'h', type: 'header', data: { text: 'A', level: 1 } },
          { id: 'p', type: 'paragraph', data: { text: 'Bc' } },
        ],
      });

      expect(next.cards[0]).toBe(first.cards[0]);
    });

    it('keeps the last lit card lit when a save changes nothing', () => {
      const changed = nextPanel(first, { blocks: [{ id: 'h', type: 'header', data: { text: 'Z', level: 1 } }, { id: 'p', type: 'paragraph', data: { text: 'B' } }] });
      const same = nextPanel(changed, { blocks: [{ id: 'h', type: 'header', data: { text: 'Z', level: 1 } }, { id: 'p', type: 'paragraph', data: { text: 'B' } }] });

      expect(same.hit).toBeNull();
      expect(same.lit).toBe('h');
    });

    it('marks a block added later as new, and lights it', () => {
      const next = nextPanel(first, {
        blocks: [
          { id: 'h', type: 'header', data: { text: 'A', level: 1 } },
          { id: 'p', type: 'paragraph', data: { text: 'B' } },
          { id: 'n', type: 'quote', data: { text: '' } },
        ],
      });

      expect(next.cards[2].fresh).toBe(true);
      expect(next.hit).toBe('n');
      // The old last card gains a comma, but nothing in it is marked as changed.
      expect(next.cards[1].comma).toBe(',');
      expect(next.cards[1].old).toBe(next.cards[1].core);
    });

    it('drops the card of a removed block', () => {
      const next = nextPanel(first, { blocks: [{ id: 'p', type: 'paragraph', data: { text: 'B' } }] });

      expect(next.cards.map((c) => c.id)).toEqual(['p']);
    });

    it('keeps the parent of a nested block', () => {
      const next = nextPanel(null, { blocks: [{ id: 't', type: 'toggle', data: {} }, { id: 'c', type: 'paragraph', data: {}, parent: 't' }] });

      expect(next.cards[1].parent).toBe('t');
    });
  });
});
