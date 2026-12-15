/**
 * Paste Lab oracle: case tree <-> saved blocks, normalizing, diff and
 * invariants. A 1:1 port of the lab harness `harness/lib/tree.mjs`; keep the
 * two in step, or jsdom and Chromium verdicts drift apart.
 */

export interface CaseNode {
  tool?: string;
  type?: string;
  data?: Record<string, unknown>;
  tunes?: Record<string, unknown>;
  indent?: number;
  children?: CaseNode[];
}

export interface FlatBlock {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
  [key: string]: unknown;
}

export interface TreeNode {
  type: string;
  data: Record<string, unknown>;
  children?: TreeNode[];
  missingChildren?: string[];
  [key: string]: unknown;
}

export interface Diff {
  path: string;
  expected: unknown;
  actual: unknown;
}

export interface InvariantFailure {
  rule: string;
  at: string;
  detail: unknown;
}

type Obj = Record<string, unknown>;

interface Segment {
  text?: string;
  embed?: { html?: string } & Obj;
  marks?: Obj;
  [key: string]: unknown;
}

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const clone = <T>(v: T): T => structuredClone(v);

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// ---------- expected tree -> flat hierarchical blocks ----------

// String table cells become a paragraph child: a string cell makes 'auto'
// read the whole document as legacy.
export const treeToBlocks = (nodes: CaseNode[], prefix = 'x'): FlatBlock[] => {
  const out: FlatBlock[] = [];
  const counter = { n: 0 };
  const nextId = (): string => {
    counter.n += 1;

    return `${prefix}${counter.n}`;
  };

  const add = (node: CaseNode, parent: string | undefined): string => {
    const type = node.tool ?? node.type;

    if (typeof type !== 'string') {
      throw new Error(`expected node has no tool: ${JSON.stringify(node).slice(0, 120)}`);
    }
    const id = nextId();
    const block: FlatBlock = { id, type, data: clone(node.data ?? {}) };

    if (node.tunes) {
      block.tunes = clone(node.tunes);
    }
    if (node.indent !== undefined) {
      block.indent = node.indent;
    }
    if (parent !== undefined) {
      block.parent = parent;
    }
    out.push(block);
    const content: string[] = [];
    const tableContent = block.data.content;

    if (block.type === 'table' && Array.isArray(tableContent)) {
      block.data.content = tableContent.map((row: unknown) => asArray(row).map((cell: unknown) => {
        const meta: Obj = typeof cell === 'string' || !isObj(cell) ? {} : { ...cell };
        const kids = ((): CaseNode[] | null => {
          if (typeof cell === 'string') {
            return [{ tool: 'paragraph', data: { text: cell } }];
          }
          if (!isObj(cell)) {
            return null;
          }
          if (Array.isArray(cell.children)) {
            return cell.children as CaseNode[];
          }
          if (typeof cell.text === 'string' && !Array.isArray(cell.blocks)) {
            return [{ tool: 'paragraph', data: { text: cell.text } }];
          }

          return null;
        })();

        if (kids === null) {
          return cell;
        }
        delete meta.children;
        delete meta.text;
        const ids = kids.map((k) => add(k, id));

        meta.blocks = ids;
        content.push(...ids);

        return meta;
      }));
    }

    for (const child of node.children ?? []) {
      content.push(add(child, id));
    }
    if (content.length > 0) {
      block.content = content;
    }

    return id;
  };

  nodes.forEach((node) => add(node, undefined));

  return out;
};

// ---------- flat saved blocks -> normalized tree ----------

// Edit metadata: differs on every run.
const STRIP_KEYS = new Set(['id', 'lastEditedAt', 'lastEditedBy', 'lastEditedWith', 'createdAt', 'createdBy', 'createdWith']);
// Layout only: they differ by the width of the container the block sits in.
const STRIP_DATA_KEYS = new Set(['initialColWidth', 'colWidths']);
const STRIP_CELL_KEYS = new Set(['id', 'rowId', 'blocks']);

const isRichText = (v: unknown): v is Segment[] => Array.isArray(v) && v.length > 0
  && v.every((s) => isObj(s) && ('text' in s || 'embed' in s));

const canon = (v: unknown): unknown => {
  if (Array.isArray(v)) {
    return v.map(canon);
  }
  if (!isObj(v)) {
    return v;
  }
  const o: Obj = {};

  for (const k of Object.keys(v).sort()) {
    if (v[k] === null || v[k] === undefined) {
      continue;
    }
    o[k] = canon(v[k]);
  }

  return o;
};

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const mergeIntoPrevious = (out: Segment[], seg: Segment): boolean => {
  const prev = out[out.length - 1];

  if (prev === undefined || typeof prev.text !== 'string' || typeof seg.text !== 'string' || !sameJson(prev.marks ?? null, seg.marks ?? null)) {
    return false;
  }
  prev.text = (prev.text + seg.text).replace(/ +/g, ' ');

  return true;
};

// Canonical mark order, no empty runs, equal neighbours merged, whitespace
// runs (space, tab, nbsp) collapsed to one space. "\n" is kept.
export const normalizeRichText = (segments: Segment[]): Segment[] => {
  const out: Segment[] = [];

  for (const raw of segments) {
    const seg = canon(raw) as Segment;

    if (seg.marks && Object.keys(seg.marks).length === 0) {
      delete seg.marks;
    }
    if (typeof seg.text === 'string') {
      seg.text = seg.text.replace(/[ \t ]+/g, ' ');
    }
    if (seg.text === '' || mergeIntoPrevious(out, seg)) {
      continue;
    }
    out.push(seg);
  }

  return out;
};

const normalizeData = (data: Obj | undefined): Obj => {
  const o: Obj = {};
  const src = data ?? {};

  for (const k of Object.keys(src).sort()) {
    const v = src[k];

    if (v === null || v === undefined || STRIP_DATA_KEYS.has(k)) {
      continue;
    }
    o[k] = isRichText(v) ? normalizeRichText(v) : canon(v);
  }

  return o;
};

const isEmptyParagraph = (node: TreeNode | undefined): boolean => node !== undefined && node.type === 'paragraph'
  && (node.data.text === undefined || node.data.text === '' || (Array.isArray(node.data.text) && node.data.text.length === 0))
  && !(node.children?.length);

// One leading empty paragraph is the paste seed: a paste after it equals Blok->Blok.
export const dropLeadingEmpty = (nodes: TreeNode[]): TreeNode[] => (nodes.length > 1 && isEmptyParagraph(nodes[0]) ? nodes.slice(1) : nodes);

// Read from the loaded file, so they differ by how far the media loaded,
// not by the paste. Stripped on both sides.
const MEASURED_MEDIA_KEYS = ['naturalWidth', 'naturalHeight', 'aspectRatio', 'duration', 'peaks', 'motion'];
const MEDIA_TYPES = new Set(['image', 'video', 'audio']);

export const blocksToTree = (blocks: FlatBlock[]): TreeNode[] => {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const used = new Set<string>();

  const build = (b: FlatBlock): TreeNode => {
    used.add(b.id);
    const data = normalizeData(b.data);
    const node: TreeNode = {
      type: b.type,
      data: MEDIA_TYPES.has(b.type) ? Object.fromEntries(Object.entries(data).filter(([k]) => !MEASURED_MEDIA_KEYS.includes(k))) : data,
    };
    for (const k of Object.keys(b)) {
      if (['type', 'data', 'parent', 'content'].includes(k) || STRIP_KEYS.has(k)) {
        continue;
      }
      if (b[k] === null || b[k] === undefined) {
        continue;
      }
      if (k === 'indent' && b[k] === 0) {
        continue;
      }
      node[k] = canon(b[k]);
    }
    const ownIds = Array.isArray(b.content) ? b.content : blocks.filter((x) => x.parent === b.id).map((x) => x.id);
    const missing = ownIds.filter((id) => !byId.has(id));

    if (missing.length > 0) {
      node.missingChildren = missing;
    }

    const inCells = new Set<string>();
    const tableContent = b.data?.content;

    if (b.type === 'table' && Array.isArray(tableContent)) {
      node.data.content = tableContent.map((row: unknown) => asArray(row).map((cell: unknown) => {
        if (!isObj(cell)) {
          return cell;
        }
        const c: Obj = {};

        for (const k of Object.keys(cell).sort()) {
          if (!STRIP_CELL_KEYS.has(k) && cell[k] !== null && cell[k] !== undefined) {
            c[k] = canon(cell[k]);
          }
        }
        c.children = asArray(cell.blocks).map((id) => {
          const key = String(id);
          const kid = byId.get(key);

          inCells.add(key);

          return kid !== undefined ? build(kid) : { type: '?missing', id: key };
        });

        return c;
      }));
    }

    const kids = ownIds
      .filter((id) => !inCells.has(id) && byId.has(id) && !used.has(id))
      .map((id) => byId.get(id))
      .filter((kid): kid is FlatBlock => kid !== undefined)
      .map(build);

    if (kids.length > 0) {
      node.children = kids;
    }

    return node;
  };

  const roots = blocks.filter((b) => b.parent === undefined || !byId.has(b.parent)).map(build);
  const orphans = blocks.filter((b) => !used.has(b.id)).map(build);

  return orphans.length > 0 ? [...roots, { type: '?orphans', data: {}, children: orphans }] : roots;
};

// ---------- readable text ----------

const MARK_TAGS: Record<string, string> = { bold: 'b', italic: 'i', underline: 'u', strikethrough: 's', code: 'code', sup: 'sup', sub: 'sub', highlight: 'mark' };

export const richTextToReadable = (segs: Segment[]): string => segs.map((s) => {
  const base = typeof s.text === 'string' ? s.text.replace(/\n/g, '<br>') : `{${JSON.stringify(s.embed)}}`;

  return Object.entries(s.marks ?? {}).reduce<string>((inner, [k, v]) => {
    const tag = MARK_TAGS[k];

    if (tag !== undefined) {
      return `<${tag}>${inner}</${tag}>`;
    }
    if (k === 'link' && isObj(v)) {
      return `<a href="${String(v.href)}">${inner}</a>`;
    }

    return `<${k}=${typeof v === 'string' ? v : JSON.stringify(v)}>${inner}</${k}>`;
  }, base);
}).join('');

// ---------- diff ----------

const show = (v: unknown): string => (v === undefined ? '(absent)' : JSON.stringify(v));

export const diffTrees = (expected: TreeNode[], actual: TreeNode[]): Diff[] => {
  const diffs: Diff[] = [];
  const walkItem = (e: unknown[], a: unknown[], i: number, path: string): void => {
    if (i >= e.length) {
      diffs.push({ path: `${path}[${i}]`, expected: '(absent)', actual: show(a[i]).slice(0, 300) });
    } else if (i >= a.length) {
      diffs.push({ path: `${path}[${i}]`, expected: show(e[i]).slice(0, 300), actual: '(absent)' });
    } else {
      walk(e[i], a[i], `${path}[${i}]`);
    }
  };
  const walk = (e: unknown, a: unknown, path: string): void => {
    if (isRichText(e) || isRichText(a)) {
      if (!sameJson(e, a)) {
        diffs.push({
          path,
          expected: Array.isArray(e) ? richTextToReadable(e as Segment[]) : show(e),
          actual: Array.isArray(a) ? richTextToReadable(a as Segment[]) : show(a),
        });
      }

      return;
    }
    if (Array.isArray(e) && Array.isArray(a)) {
      if (e.length !== a.length) {
        diffs.push({ path: `${path}.length`, expected: e.length, actual: a.length });
      }
      const n = Math.max(e.length, a.length);

      for (let i = 0; i < n; i++) {
        walkItem(e, a, i, path);
      }

      return;
    }
    if (isObj(e) && isObj(a)) {
      for (const k of new Set([...Object.keys(e), ...Object.keys(a)])) {
        walk(e[k], a[k], `${path}.${k}`);
      }

      return;
    }
    if (!sameJson(e, a)) {
      diffs.push({ path, expected: show(e).slice(0, 300), actual: show(a).slice(0, 300) });
    }
  };
  // Children lists compared as a whole: [] and absent are the same.
  const fill = (nodes: TreeNode[]): TreeNode[] => nodes.map((n) => ({ ...n, children: fill(n.children ?? []) }));

  walk(fill(expected), fill(actual), '$');

  return diffs;
};

// ---------- invariants ----------

const GRAY = /gray|grey|^#?([0-9a-f]{2})\1\1$|^rgba?\(\s*(\d+),\s*\2,\s*\2/i;

const walkNodes = (nodes: TreeNode[], fn: (n: TreeNode, p: string) => void, path = '$'): void => nodes.forEach((n, i) => {
  const p = `${path}[${i}]`;

  fn(n, p);
  if (n.type === 'table' && Array.isArray(n.data.content)) {
    n.data.content.forEach((row: unknown, r: number) => asArray(row).forEach((c, ci) => {
      walkNodes(isObj(c) ? asArray(c.children) as TreeNode[] : [], fn, `${p}.cell[${r},${ci}]`);
    }));
  }
  walkNodes(n.children ?? [], fn, `${p}.children`);
});

const grayBackgrounds = (tree: TreeNode[]): string[] => {
  const hits: string[] = [];

  walkNodes(tree, (n, p) => {
    for (const [k, v] of Object.entries(n.data)) {
      if (/background/i.test(k) && typeof v === 'string' && GRAY.test(v)) {
        hits.push(`${p}.data.${k}=${v}`);
      }
      if (isRichText(v)) {
        v.forEach((s, i) => {
          const bg = s.marks?.background;

          if (typeof bg === 'string' && GRAY.test(bg)) {
            hits.push(`${p}.data.${k}[${i}] background=${bg}`);
          }
        });
      }
    }
    if (n.type === 'table') {
      asArray(n.data.content).flatMap(asArray).forEach((c, i) => {
        if (isObj(c) && typeof c.color === 'string' && GRAY.test(c.color)) {
          hits.push(`${p}.cell#${i}.color=${c.color}`);
        }
      });
    }
  });

  return hits;
};

const STRAY = /<span\b|\bstyle\s*=/i;

// USER RULE: a pasted color is a preset name or a var(--blok-color-*) token, never a literal.
const COLOR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;
// Q13c: a table cell keeps Blok's own picker format, the preset hex of either
// theme (src/shared/color-presets.ts COLOR_PRESETS + COLOR_PRESETS_DARK).
const PICKER_HEXES = new Set([
  '#787774', '#f1f1ef', '#9f6b53', '#f4eeee', '#d9730d', '#fbecdd', '#cb9b00', '#fbf3db', '#448361', '#edf3ec',
  '#337ea9', '#e7f3f8', '#9065b0', '#f6f3f9', '#c14c8a', '#f9f0f5', '#d44c47', '#fdebec',
  '#9b9b9b', '#2f2f2f', '#c59177', '#452a1c', '#dc8c47', '#4d2f14', '#d4ab49', '#544012', '#5db184', '#1e432f',
  '#5c9fcc', '#123a54', '#a67dca', '#341d49', '#d45e99', '#4b1b33', '#dd5e5a', '#4e1a18',
]);
const COLOR_KEY = /color|background/i;
const STYLE_ATTR = /\bstyle\s*=\s*"([^"]*)"|\bstyle\s*=\s*'([^']*)'/gi;

// Only color-bearing places: block color keys, color marks, style attributes
// in markup, cell colors. Free text and code may hold "#fff" legitimately.
export const colorLiterals = (tree: TreeNode[]): Array<{ at: string; detail: string }> => {
  const hits: Array<{ at: string; detail: string }> = [];
  const styleHits = (html: string, at: string): void => {
    for (const m of html.matchAll(STYLE_ATTR)) {
      const style = m[1] ?? m[2] ?? '';

      if (COLOR_LITERAL.test(style)) {
        hits.push({ at, detail: style.slice(0, 120) });
      }
    }
  };

  walkNodes(tree, (n, p) => {
    for (const [k, v] of Object.entries(n.data)) {
      if (isRichText(v)) {
        v.forEach((s, i) => {
          for (const [mk, mv] of Object.entries(s.marks ?? {})) {
            const val = typeof mv === 'string' ? mv : JSON.stringify(mv);

            if (COLOR_KEY.test(mk) && COLOR_LITERAL.test(val)) {
              hits.push({ at: `${p}.data.${k}[${i}].marks.${mk}`, detail: val.slice(0, 120) });
            }
          }
          if (typeof s.embed?.html === 'string') {
            styleHits(s.embed.html, `${p}.data.${k}[${i}].embed.html`);
          }
        });
      } else if (typeof v === 'string' && k !== 'code') {
        hits.push(...(COLOR_KEY.test(k) && COLOR_LITERAL.test(v) ? [{ at: `${p}.data.${k}`, detail: v.slice(0, 120) }] : []));
        styleHits(v, `${p}.data.${k}`);
      }
    }
    if (n.type === 'table') {
      asArray(n.data.content).forEach((row, r) => asArray(row).forEach((c, ci) => {
        for (const ck of ['color', 'textColor']) {
          const val = isObj(c) ? c[ck] : undefined;

          if (typeof val === 'string' && COLOR_LITERAL.test(val) && !PICKER_HEXES.has(val.toLowerCase())) {
            hits.push({ at: `${p}.cell[${r},${ci}].${ck}`, detail: val });
          }
        }
      }));
    }
  });

  return hits;
};

export const checkInvariants = (actualTree: TreeNode[], nativeTree: TreeNode[] | null): InvariantFailure[] => {
  const fails: InvariantFailure[] = [];

  walkNodes(actualTree, (n, p) => {
    for (const [k, v] of Object.entries(n.data)) {
      if (isRichText(v)) {
        v.forEach((s, i) => {
          if (typeof s.text === 'string' && STRAY.test(s.text)) {
            fails.push({ rule: 'no-stray-span-or-style', at: `${p}.data.${k}[${i}]`, detail: s.text.slice(0, 120) });
          }
          if (typeof s.embed?.html === 'string' && STRAY.test(s.embed.html)) {
            fails.push({ rule: 'no-stray-span-or-style', at: `${p}.data.${k}[${i}].embed.html`, detail: s.embed.html.slice(0, 120) });
          }
          for (const mk of Object.keys(s.marks ?? {})) {
            if (/^tag:span$/i.test(mk)) {
              fails.push({ rule: 'no-stray-span-or-style', at: `${p}.data.${k}[${i}].marks`, detail: mk });
            }
          }
        });
      } else if (typeof v === 'string' && STRAY.test(v) && k !== 'code') {
        fails.push({ rule: 'no-stray-span-or-style', at: `${p}.data.${k}`, detail: v.slice(0, 120) });
      }
    }
    const calloutText = n.type === 'callout'
      ? ['text', 'title'].filter((k) => {
        const v = n.data[k];

        return (typeof v === 'string' && v.trim() !== '') || (Array.isArray(v) && v.length > 0);
      })
      : [];

    calloutText.forEach((k) => {
      const v = n.data[k];

      fails.push({ rule: 'callout-body-is-child-paragraph', at: `${p}.data.${k}`, detail: isRichText(v) ? richTextToReadable(v) : v });
    });
    if (n.type === 'toggleList' || (n.type === 'list' && Array.isArray(n.data.items)) || (n.type === 'callout' && n.data.body !== undefined)) {
      fails.push({ rule: 'no-legacy-shape', at: p, detail: n.type });
    }
    if (n.type.startsWith('?')) {
      fails.push({ rule: 'tree-integrity', at: p, detail: n.type });
    }
    if (n.missingChildren) {
      fails.push({ rule: 'tree-integrity', at: p, detail: `missing children ${n.missingChildren.join(',')}` });
    }
  });
  for (const h of colorLiterals(actualTree)) {
    fails.push({ rule: 'no-color-literal', ...h });
  }
  const grayA = grayBackgrounds(actualTree);
  const grayN = nativeTree ? grayBackgrounds(nativeTree) : [];

  if (grayA.length > grayN.length) {
    fails.push({ rule: 'no-spurious-gray-background', at: '$', detail: grayA.join('; ') });
  }

  return fails;
};
