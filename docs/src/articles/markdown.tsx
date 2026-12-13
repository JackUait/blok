import { Fragment } from 'react';

/**
 * The small Markdown the articles are written in: front matter, h1–h3, paragraphs,
 * "- " lists, pipe tables, and inline **bold**, `code`, [links](…) and <links>.
 * An h3 of the form "N. [Name](url)" starts a ranked entry that holds the blocks under it.
 */
export interface ArticleMeta {
  title: string;
  slug: string;
  description: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  readingMinutes: number;
}

export type ArticleBlock =
  | { t: 'h2'; text: string }
  | { t: 'p'; text: string }
  | { t: 'ul'; items: string[] }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'figure'; name: string }
  | { t: 'img'; alt: string; src: string; caption: string }
  | { t: 'entry'; rank: number; name: string; url: string; body: ArticleBlock[] };

export interface Article {
  meta: ArticleMeta;
  blocks: ArticleBlock[];
}

const unquote = (value: string): string => value.trim().replace(/^"(.*)"$/, '$1');
const cells = (line: string): string[] => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
const ENTRY = /^###\s+(\d+)\.\s+\[([^\]]+)\]\(([^)]+)\)\s*$/;

export const parseArticle = (source: string): Article => {
  const [, front = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source) ?? [];
  const fields = Object.fromEntries(
    front.split('\n').filter(Boolean).map((line) => {
      const at = line.indexOf(':');
      return [line.slice(0, at).trim(), unquote(line.slice(at + 1))];
    }),
  );
  const meta: ArticleMeta = {
    title: fields.title ?? '',
    slug: fields.slug ?? '',
    description: fields.description ?? '',
    date: fields.date ?? '',
    readingMinutes: Number.parseInt(fields.readingTime ?? '0', 10),
  };

  const blocks: ArticleBlock[] = [];
  // Blocks go to the open entry until the next h2 or entry closes it.
  let entry: Extract<ArticleBlock, { t: 'entry' }> | null = null;
  const push = (block: ArticleBlock) => (entry ? entry.body : blocks).push(block);
  const lines = body.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('# ')) continue;

    const figure = /^::figure\s+(\S+)$/.exec(trimmed);
    if (figure) {
      push({ t: 'figure', name: figure[1] });
      continue;
    }
    const picture = /^!\[([^\]]*)\]\((\S+)(?:\s+"([^"]*)")?\)$/.exec(trimmed);
    if (picture) {
      push({ t: 'img', alt: picture[1], src: picture[2], caption: picture[3] ?? '' });
      continue;
    }
    const ranked = ENTRY.exec(trimmed);
    if (ranked) {
      entry = { t: 'entry', rank: Number(ranked[1]), name: ranked[2], url: ranked[3], body: [] };
      blocks.push(entry);
      continue;
    }
    if (trimmed.startsWith('## ')) {
      entry = null;
      blocks.push({ t: 'h2', text: trimmed.slice(3) });
      continue;
    }
    if (trimmed.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(cells(lines[i]));
        i++;
      }
      i--;
      // The second row is the --- divider.
      push({ t: 'table', head: rows[0], rows: rows.slice(2) });
      continue;
    }
    if (trimmed.startsWith('- ')) {
      const items: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('- ')) {
        items.push(lines[i].trim().slice(2));
        i++;
      }
      i--;
      push({ t: 'ul', items });
      continue;
    }
    const paragraph = [trimmed];
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|\||- )/.test(lines[i + 1].trim())) {
      paragraph.push(lines[++i].trim());
    }
    push({ t: 'p', text: paragraph.join(' ') });
  }

  return { meta, blocks };
};

export type Entry = Extract<ArticleBlock, { t: 'entry' }>;

/** The anchor of an entry: "CKEditor 5" → "ckeditor-5". */
export const entryId = (entry: Pick<Entry, 'name'>): string =>
  entry.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The value of an entry's "**Label:** value" fact. */
export const factOf = (entry: Entry, label: string): string | undefined => {
  for (const block of entry.body) {
    if (block.t !== 'ul') continue;
    for (const item of block.items) {
      const fact = /^\*\*(.+?):\*\*\s*(.*)$/.exec(item);
      if (fact?.[1] === label) return fact[2];
    }
  }
  return undefined;
};

/** The ten measures, in the order the Score fact lists them. */
export const MEASURES = [
  { label: 'Block model', max: 4, group: 0 },
  { label: 'Maintenance', max: 2, group: 0 },
  { label: 'Adoption', max: 3, group: 0 },
  { label: 'License', max: 2, group: 0 },
  { label: 'Framework reach', max: 2, group: 0 },
  { label: 'Nested blocks', max: 1, group: 1 },
  { label: 'Ready-made UI', max: 2, group: 1 },
  { label: 'No paid parts', max: 1, group: 1 },
  { label: 'Blocks in the package', max: 2, group: 1 },
  { label: 'Free collaboration', max: 1, group: 1 },
] as const;

/** The two groups the measures fall in: how the project is run, and what you get when you install it. */
export const MEASURE_GROUPS = ['The project', 'What you get'] as const;

/** "10 of 13 (block 4, maintenance 2, adoption 0, license 2, reach 2)" → its total and five parts. */
export const scoreOf = (entry: Entry): { total: number; parts: number[] } | undefined => parseScore(factOf(entry, 'Score') ?? '');

export const parseScore = (text: string): { total: number; parts: number[] } | undefined => {
  const score = /^(\d+) of \d+ \((.*)\)/.exec(text);
  if (!score) return undefined;
  const parts = [...score[2].matchAll(/\d+/g)].map((m) => Number(m[0]));
  return parts.length === MEASURES.length ? { total: Number(score[1]), parts } : undefined;
};

/** "≈39.3k as of …" → 39300; "68 as of …" → 68. */
export const starsOf = (entry: Entry): number | undefined => {
  const stars = /([\d.]+)(k?)/.exec(factOf(entry, 'GitHub stars') ?? '');
  if (!stars) return undefined;
  return Math.round(Number(stars[1]) * (stars[2] ? 1000 : 1));
};

// Rivals' sites: a new tab, no referrer, and no endorsement passed on to search engines.
export const OUTSIDE = { target: '_blank', rel: 'noopener noreferrer nofollow' } as const;

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|<https?:\/\/[^>]+>)/g;

/** Inline Markdown: **bold**, `code`, [text](url) and <url>. */
export const Inline: React.FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(INLINE).map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
      if (part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
      if (link) return <a key={i} href={link[2]} {...OUTSIDE}>{link[1]}</a>;
      if (part.startsWith('<http') && part.endsWith('>')) {
        const url = part.slice(1, -1);
        return <a key={i} href={url} {...OUTSIDE}>{url}</a>;
      }
      return <Fragment key={i}>{part}</Fragment>;
    })}
  </>
);

/** "2026-12-14" → "Dec 14, 2026", built from its parts so no time zone moves the day. */
export const articleDate = (iso: string): string => {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
