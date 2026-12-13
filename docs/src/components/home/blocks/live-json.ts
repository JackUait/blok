/** One block as the editor's `save()` returns it. */
export interface SavedBlock {
  id: string;
  type: string;
  data?: unknown;
  parent?: unknown;
  [key: string]: unknown;
}

/** What the editor's `save()` returns. */
export interface SavedData {
  blocks: SavedBlock[];
  [key: string]: unknown;
}

export type Tint = 'yellow' | 'pink' | 'blue' | 'green' | 'orange' | 'paper';

/** A run of one line: a key, a text value, a plain value, or what sits between them. */
export interface Piece {
  kind: '' | 'jk' | 'jv' | 'jl';
  before: string;
  /** The part that just changed. */
  mark: string;
  after: string;
}

export interface Row {
  indent: number;
  pieces: Piece[];
  tail: string;
}

export interface Card {
  id: string;
  type: string;
  tint: Tint;
  core: string;
  /** What the card held before its last change. `null` draws no marks. */
  old: string | null;
  comma: string;
  /** Grows on every redraw, so the marks play again. */
  rev: number;
  /** Added after the first save. */
  fresh: boolean;
  parent: string | null;
}

export interface Panel {
  top: string;
  cards: Card[];
  /** The card changed last. */
  lit: string | null;
  /** The card this save changed, if any. */
  hit: string | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const isSavedData = (v: unknown): v is SavedData =>
  isRecord(v) &&
  Array.isArray(v.blocks) &&
  v.blocks.every((b) => isRecord(b) && typeof b.id === 'string' && typeof b.type === 'string');

/** JSON on one line, with a space after each comma and colon. */
const oneLine = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(oneLine).join(', ')}]`;
  if (isRecord(v)) {
    return `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${oneLine(x)}`).join(', ')} }`;
  }

  return JSON.stringify(v);
};

const TINTS: Record<string, Tint> = {
  header: 'pink',
  paragraph: 'paper',
  quote: 'orange',
  callout: 'pink',
  code: 'paper',
  toggle: 'green',
};

export const tintOf = (block: SavedBlock): Tint => {
  if (block.type === 'list') {
    return isRecord(block.data) && block.data.style === 'checklist' ? 'green' : 'blue';
  }

  return Object.hasOwn(TINTS, block.type) ? TINTS[block.type] : 'yellow';
};

const LONG_LIST = 40;

const dataBody = (data: Record<string, unknown>): string => {
  const entries = Object.entries(data);

  if (entries.length === 0) return '{}';

  const lines = entries.map(([k, v]) => {
    const one = oneLine(v);
    const value = Array.isArray(v) && one.length > LONG_LIST
      ? `[\n${v.map((x) => `      ${oneLine(x)}`).join(',\n')}\n    ]`
      : one;

    return `    ${JSON.stringify(k)}: ${value}`;
  });

  return `{\n${lines.join(',\n')}\n  }`;
};

/** A block printed top to bottom, exactly what `save()` returned. */
export const blockBody = (block: SavedBlock): string => {
  const lines = Object.entries(block).map(
    ([k, v]) => `  ${JSON.stringify(k)}: ${k === 'data' && isRecord(v) ? dataBody(v) : oneLine(v)}`,
  );

  return `{\n${lines.join(',\n')}\n}`;
};

/** The top-level fields, then the opening of the block list. */
export const topOf = (data: SavedData): string => {
  const fields = Object.entries(data)
    .filter(([k]) => k !== 'blocks')
    .map(([k, v]) => `  ${JSON.stringify(k)}: ${oneLine(v)},\n`)
    .join('');

  return `{\n${fields}  "blocks": [`;
};

export const PANEL_END = '  ]\n}';

const TOKEN = /"(?:[^"\\]|\\.)*"(\s*:)?|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?\b/g;

const indentOf = (line: string): number => line.length - line.trimStart().length;

/** One line cut into pieces; `from` to `to` is the part that just changed. */
const rowOf = (line: string, from: number, to: number, tail: string): Row => {
  const pieces: Piece[] = [];
  const cursor = { at: 0 };
  const put = (text: string, kind: Piece['kind']): void => {
    const start = cursor.at;

    cursor.at += text.length;

    const i = Math.min(text.length, Math.max(0, from - start));
    const j = Math.min(text.length, Math.max(0, to - start));

    pieces.push({ kind, before: text.slice(0, i), mark: j > i ? text.slice(i, j) : '', after: text.slice(Math.max(i, j)) });
  };
  const last = { end: 0 };

  for (const match of line.matchAll(TOKEN)) {
    const text = match[0];

    if (match.index > last.end) put(line.slice(last.end, match.index), '');
    if (match[1] !== undefined) put(text, 'jk');
    else put(text, text.startsWith('"') ? 'jv' : 'jl');
    last.end = match.index + text.length;
  }
  if (last.end < line.length) put(line.slice(last.end), '');

  return { indent: indentOf(line), pieces, tail };
};

/** The changed span of a new line, measured against the removed line it most resembles. */
const changedSpan = (line: string, gone: string[]): [number, number] => {
  const indent = indentOf(line);
  const found = { best: -1, from: indent, to: line.length };

  gone.forEach((other) => {
    const limit = Math.min(line.length, other.length);
    const head = { n: 0 };

    while (head.n < limit && line[head.n] === other[head.n]) head.n++;

    const tail = { n: 0 };

    while (
      tail.n < line.length - head.n &&
      tail.n < other.length - head.n &&
      line[line.length - 1 - tail.n] === other[other.length - 1 - tail.n]
    ) tail.n++;

    if (head.n > indent && head.n + tail.n > found.best) {
      found.best = head.n + tail.n;
      found.from = head.n;
      found.to = line.length - tail.n;
    }
  });

  return [found.from, found.to];
};

/** The lines of `now`. With `old` given, the parts that differ from it are marked. */
export const drawRows = (now: string, old: string | null, comma: string): Row[] => {
  const lines = now.split('\n');
  const before = old === null ? [] : old.split('\n');
  const keep = new Set(lines);
  const had = new Set(before);
  const gone = before.filter((line) => !keep.has(line));

  return lines.map((line, k) => {
    const [from, to] = old !== null && !had.has(line) ? changedSpan(line, gone) : [0, 0];

    return rowOf(line, from, to, k === lines.length - 1 ? comma : '');
  });
};

/** The panel after a save. A card that did not change is the same object as before. */
export const nextPanel = (prev: Panel | null, data: SavedData): Panel => {
  const known = new Map((prev?.cards ?? []).map((card) => [card.id, card]));
  const result = { hit: null as string | null };

  const cards = data.blocks.map((block, k): Card => {
    const core = blockBody(block);
    const comma = k < data.blocks.length - 1 ? ',' : '';
    const was = known.get(block.id);
    const tint = tintOf(block);
    const parent = typeof block.parent === 'string' ? block.parent : null;

    if (was === undefined) {
      if (prev !== null) result.hit = block.id;

      return { id: block.id, type: block.type, tint, core, old: null, comma, rev: 0, fresh: prev !== null, parent };
    }
    if (was.core !== core) result.hit = block.id;
    if (was.core === core && was.comma === comma && !was.fresh && was.tint === tint && was.type === block.type && was.parent === parent) {
      return was;
    }
    if (was.core === core && was.comma === comma) {
      return { ...was, type: block.type, tint, fresh: false, parent };
    }

    return { id: block.id, type: block.type, tint, core, old: was.core, comma, rev: was.rev + 1, fresh: false, parent };
  });

  return { top: topOf(data), cards, lit: result.hit ?? prev?.lit ?? null, hit: result.hit };
};
