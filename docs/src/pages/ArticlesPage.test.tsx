import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../contexts/I18nContext';
import { ArticlesList } from './ArticlesPage';
import { ArticleView } from './ArticlePage';
import { MEASURES, parseArticle, scoreOf } from '../articles/markdown';
import { ARTICLES } from '../articles';

const ARTICLE = parseArticle(`---
title: "Sample article"
slug: sample
description: "What the sample says."
date: 2026-12-14
readingTime: "9 min"
---

# Sample article

First paragraph.

## How we ranked them

By facts.

## The ranking

### 1. [Alpha](https://example.com/alpha)

A first editor.

- **License:** MIT

**Pick it if** you need things.

### 2. [Beta](https://example.com/beta)

A second editor.

## Side by side

| Editor | License |
| --- | --- |
| Alpha | MIT |
| Beta | Apache-2.0 |
`);

/** Width and height from a WebP header: lossy (VP8), lossless (VP8L) or extended (VP8X). */
const webpSize = (file: Buffer): number[] => {
  const chunk = file.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return [file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1];
  if (chunk === 'VP8 ') return [file.readUInt16LE(26) & 0x3fff, file.readUInt16LE(28) & 0x3fff];
  const bits = file.readUInt32LE(21);
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
};

/** Typo puts no-break spaces after short words; accessible names compare as plain text. */
const named = (text: string) => (name: string) => name.replace(/ /g, ' ') === text;

const wrap = (node: React.ReactNode) => render(<I18nProvider><MemoryRouter>{node}</MemoryRouter></I18nProvider>);

describe('the articles list', () => {
  it('links every article by its title, with its description, date and reading time', () => {
    wrap(<ArticlesList articles={[ARTICLE]} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Articles' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Sample article/ });
    expect(link).toHaveAttribute('href', '/articles/sample/');
    expect(link).toHaveTextContent('What the sample says.');
    expect(link).toHaveTextContent('Dec 14, 2026');
    expect(link).toHaveTextContent('9-minute read');
  });
});

describe('an article', () => {
  it('reads top to bottom: title, intro, sections, ranked entries with facts, and the table', () => {
    const { container } = wrap(<ArticleView article={ARTICLE} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Sample article' })).toBeInTheDocument();
    expect(screen.getByText('First paragraph.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: named('How we ranked them') })).toBeInTheDocument();
    expect(screen.getAllByRole('article').map((e) => e.getAttribute('aria-label'))).toEqual(['1. Alpha', '2. Beta']);
    expect(screen.getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', 'https://example.com/alpha');
    expect(screen.getByTestId('entry-fact')).toHaveTextContent('LicenseMIT');
    expect(container.querySelector('.ar-pick')).toHaveTextContent('Pick it if you need things.');
    expect(screen.getByRole('table')).toHaveTextContent('Apache-2.0');
  });

  it('sets the title as plain text, with no block around its number and no description under it', () => {
    const numbered = { ...ARTICLE, meta: { ...ARTICLE.meta, title: '15 editors. One crown.' } };
    wrap(<ArticleView article={numbered} />);
    const title = screen.getByRole('heading', { level: 1 });

    expect(title.textContent?.replace(/\u00a0/g, ' ')).toBe('15 editors. One crown.');
    expect(title.querySelector('[data-toy]')).toBeNull();
    // The description is the page's search snippet, not a line under the title.
    expect(screen.queryByTestId('article-lead')).toBeNull();
  });

  it('sets the text before the first section as the intro', () => {
    wrap(<ArticleView article={ARTICLE} />);

    expect(screen.getByTestId('article-intro')).toHaveTextContent('First paragraph.');
    expect(screen.getByTestId('article-intro')).not.toHaveTextContent('By facts.');
  });

  it('marks every outside link as external and unendorsed', () => {
    wrap(<ArticleView article={ARTICLE} />);

    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
    }
  });
});

// Ranks and scores move when the ranking is re-scored: read them from the article, never pin them.
const published = () => {
  const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
  if (!article) throw new Error('article missing');
  return article;
};
const entryNamed = (name: string) => {
  const entry = published().blocks.find((b): b is Extract<typeof b, { t: 'entry' }> => b.t === 'entry' && b.name === name);
  if (!entry) throw new Error(`${name} missing`);
  return entry;
};
const articleOf = (name: string) => screen.getByRole('article', { name: `${entryNamed(name).rank}. ${name}` });
const partsOf = (name: string) => {
  const score = scoreOf(entryNamed(name));
  if (!score) throw new Error(`${name} has no score`);
  return score;
};

// The first article: ten ranked editors, each with its facts, and its sources listed.
describe('the published articles', () => {
  it('ship the open-source editors ranking with ten entries', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    const entries = article?.blocks.filter((b) => b.t === 'entry') ?? [];

    expect(entries.map((e) => e.t === 'entry' && e.rank)).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
    expect(article?.meta.description.length).toBeLessThanOrEqual(160);
    expect(article?.blocks.some((b) => b.t === 'h2' && b.text === 'Sources')).toBe(true);
  });

  // The method's counts must add up to the tables below them.
  it('accounts for every checked editor: ranked, scored lower, not an editor, or no longer maintained', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    const blocks = article?.blocks ?? [];
    const ranked = blocks.filter((b) => b.t === 'entry').length;
    const tables = blocks.flatMap((b) => (b.t === 'table' ? [b] : []));
    const lower = tables.find((t) => t.head.includes('What it is'))?.rows ?? [];
    const stopped = tables.find((t) => t.head.includes('Why it is out'))?.rows ?? [];
    const steps = blocks.flatMap((b) => (b.t === 'ul' ? b.items : [])).flatMap((item) => {
      const m = /^\*\*(\d+)\*\* /.exec(item);
      return m ? [Number(m[1])] : [];
    });
    const [checked, maintained, rankedCount] = steps;
    // Editors left out as not editors at all (Gutenberg, a site builder) are named in their own note.
    const notEditors = blocks.flatMap((b) => (b.t === 'p' && b.text.startsWith('**Not an editor.**') ? [...b.text.matchAll(/\]\(/g)] : [])).length;

    expect(rankedCount).toBe(ranked);
    expect(lower.map((row) => Number(row[0]))).toEqual(Array.from({ length: lower.length }, (_, i) => ranked + 1 + i));
    expect(ranked + lower.length).toBe(maintained);
    expect(maintained + stopped.length + notEditors).toBe(checked);
  });

  it('draws a measure worth more than 16 points as a bar, not a row of pips that cannot fit', () => {
    wrap(<ArticleView article={published()} />);
    const card = screen.getAllByTestId('measure-card').find((c) => c.dataset.max === '32');
    if (!card) throw new Error('Block types card missing');
    expect(card.querySelectorAll('.ar-pips i, .ar-measure-max i')).toHaveLength(0);
    const blok = within(card).getAllByTestId('measure-points').find((r) => r.textContent?.startsWith('Blok'));
    const fill = blok?.querySelector<HTMLElement>('[data-blok-testid=measure-bar]')?.style.getPropertyValue('--fill');
    expect(fill).toBe(`${(partsOf('Blok').parts[9] / 32) * 100}%`);
  });

  it('ranks by total, breaks a tie by what you get, and no two of the top 10 share a total', () => {
    const entries = published().blocks.filter((b): b is Extract<typeof b, { t: 'entry' }> => b.t === 'entry');
    const totals = entries.map((e) => partsOf(e.name).total);
    expect(new Set(totals).size).toBe(totals.length);
    const getsOf = (name: string) => partsOf(name).parts.reduce((sum, p, i) => sum + (MEASURES[i].group === 1 ? p : 0), 0);
    for (let i = 1; i < entries.length; i++) {
      const [a, b] = [entries[i - 1].name, entries[i].name];
      const ahead = partsOf(a).total > partsOf(b).total || (partsOf(a).total === partsOf(b).total && getsOf(a) >= getsOf(b));
      expect(ahead, `${a} before ${b}`).toBe(true);
    }
  });

  it('goes from the cover straight to how we ranked them, with no intro text', () => {
    const blocks = published().blocks;
    const firstHeading = blocks.findIndex((b) => b.t === 'h2');
    expect(blocks.slice(0, firstHeading).filter((b) => b.t === 'p')).toEqual([]);
  });

  it('has no note on where the facts come from under the intro', () => {
    const text = published().blocks.flatMap((b) => (b.t === 'p' ? [b.text] : [])).join(' ');
    expect(text).not.toContain('Every fact comes from');
  });

  it('ends every entry with a verdict: when to pick it, when to skip it, and what to know', () => {
    wrap(<ArticleView article={published()} />);
    for (const entry of published().blocks.filter((b): b is Extract<typeof b, { t: 'entry' }> => b.t === 'entry')) {
      const article = articleOf(entry.name);
      const verdict = within(article).getByTestId('entry-verdict');
      for (const kind of ['pick', 'skip', 'know']) {
        expect(verdict.querySelectorAll(`[data-kind=${kind}] li`).length, `${entry.name} ${kind}`).toBeGreaterThan(0);
      }
      // No slab of prose: past the one-line summary, an entry has no paragraph.
      expect(entry.body.filter((b) => b.t === 'p').length, entry.name).toBe(1);
    }
  });

  it('has no side-by-side table: each entry carries its own short answers', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    const sections = article?.blocks.flatMap((b) => (b.t === 'h2' ? [b.text] : [])) ?? [];

    expect(sections).not.toContain('All ten side by side');
    expect(sections).not.toContain('GitHub stars');
    expect(sections).not.toContain('Blok, Editor.js and Tiptap');
    for (const entry of article?.blocks.flatMap((b) => (b.t === 'entry' ? [b] : [])) ?? []) {
      expect(entry.body.some((b) => b.t === 'ul' && b.items.some((i) => i.startsWith('**Saves as:**')))).toBe(true);
      expect(entry.body.some((b) => b.t === 'ul' && b.items.some((i) => i.startsWith('**Works with:**')))).toBe(true);
    }
  });

  it('ends with the note on Blok, after the sources', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    const sections = article?.blocks.flatMap((b) => (b.t === 'h2' ? [b.text] : [])) ?? [];

    expect(sections.slice(-2)).toEqual(['Sources', 'A note on Blok']);
  });

  it('shows the cover, both charts, a score bar per entry and the sources as cards', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    const { container } = wrap(<ArticleView article={article} />);

    expect(screen.getAllByTestId('cover-block')).toHaveLength(10);
    // The scores-at-a-glance chart is gone: the cover already ranks them.
    expect(screen.queryAllByTestId('scores-row')).toHaveLength(0);
    expect(screen.queryByRole('heading', { name: 'The scores at a glance' })).toBeNull();
    expect(screen.queryAllByTestId('stars-row')).toHaveLength(0);
    expect(screen.getAllByTestId('score-bar')).toHaveLength(10);
    expect(screen.getAllByTestId('source-card').length).toBeGreaterThan(20);
  });

  it('shows the method as number steps and one card per measure with its point levels', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    wrap(<ArticleView article={article} />);

    expect(screen.getAllByTestId('method-step').map((s) => s.dataset.value)).toEqual(['80', '62', '10']);
    const cards = screen.getAllByTestId('measure-card');
    expect(cards.map((c) => c.dataset.max)).toEqual(['4', '2', '3', '2', '2', '4', '3', '16', '1', '32', '14', '8', '7', '2']);
    expect(cards[0]).toHaveTextContent('Typed blocks saved as JSON');
    expect(cards[0].querySelectorAll('[data-blok-testid=measure-level]')).toHaveLength(5);
    expect(cards[2]).toHaveTextContent('GitHub stars');
  });

  it('lists each editor\'s block-type points, most first, since that measure is weighted, not levelled', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    wrap(<ArticleView article={article} />);
    const card = screen.getAllByTestId('measure-card').find((c) => c.textContent?.startsWith('Block types'));
    if (!card) throw new Error('block types card missing');

    const rows = within(card).getAllByTestId('measure-points');
    expect(rows[0]).toHaveTextContent(`Blok${partsOf('Blok').parts[9]}`);
    const points = rows.map((r) => Number(r.dataset.points));
    expect(points).toEqual([...points].sort((a, b) => b - a));
    expect(rows).toHaveLength(10);
  });

  it('shows the two groups with their totals, no points strip, and who lands on each level', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    wrap(<ArticleView article={article} />);

    expect(screen.queryByTestId('measure-budget')).toBeNull();
    expect(screen.getAllByTestId('measure-group').map((g) => g.dataset.points)).toEqual(['17', '83']);

    const [block] = screen.getAllByTestId('measure-card');
    const top = block.querySelectorAll('[data-blok-testid=measure-level]')[0];
    const names = within(top as HTMLElement).getAllByRole('link').map((a) => a.textContent);
    const typed = published().blocks.flatMap((b) => (b.t === 'entry' && scoreOf(b)?.parts[0] === 4 ? [b.name] : []));
    expect(names).toEqual(typed);
    expect(names).toContain('Blok');
    expect(within(top as HTMLElement).getByRole('link', { name: 'Blok' })).toHaveAttribute('href', '#blok');
  });

  it('crowns the first entry\'s rank', () => {
    wrap(<ArticleView article={ARTICLE} />);
    const [first, second] = screen.getAllByRole('article');

    expect(first.querySelector('[data-blok-testid=crown]')).not.toBeNull();
    expect(second.querySelector('[data-blok-testid=crown]')).toBeNull();
  });

  it('links each cover block to its editor\'s entry', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    wrap(<ArticleView article={article} />);
    const blocks = screen.getAllByTestId('cover-block');

    for (const block of blocks) {
      const id = block.getAttribute('href')?.slice(1) ?? '';
      expect(block.tagName).toBe('A');
      expect(document.getElementById(id)).toHaveAttribute('aria-label', expect.stringContaining(block.dataset.name ?? '?'));
    }
  });

  it('shows each editor\'s logo in its tile and its rank before its name', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    wrap(<ArticleView article={article} />);
    const tiptap = articleOf('Tiptap');

    expect(within(tiptap).getByTestId('entry-logo').querySelector('img')).toHaveAttribute('src', '/articles/open-source-block-editors-compared/logos/tiptap.svg');
    expect(within(tiptap).getByTestId('entry-rank')).toHaveTextContent(new RegExp(`^${entryNamed('Tiptap').rank}\\.$`));
    // A plain number, not a colored block.
    expect(within(tiptap).getByTestId('entry-rank')).not.toHaveAttribute('data-toy');
    expect(within(tiptap).getByRole('heading', { level: 3 })).toContainElement(within(tiptap).getByTestId('entry-rank'));
    const blokTile = within(articleOf('Blok')).getByTestId('entry-logo');
    expect(blokTile.querySelector('svg[aria-label="Blok"]')).not.toBeNull();
    // The crown sits on Blok's head, so the mark is cropped to his body, leaving the tuft out.
    expect(blokTile.querySelector('svg[aria-label="Blok"]')?.getAttribute('viewBox')).not.toBe('0 0 20 20');
    expect(blokTile.dataset.face).toBe('');
    expect(within(articleOf('Univer')).getByTestId('entry-logo').querySelector('img')).toHaveAttribute('src', '/articles/open-source-block-editors-compared/logos/univer.svg');
  });

  it('points every logo at a file that exists', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    const { container } = wrap(<ArticleView article={article} />);
    const logos = [...container.querySelectorAll<HTMLImageElement>('[data-blok-testid=entry-logo] img')];

    expect(logos.length).toBe(9);
    for (const img of logos) {
      expect(() => readFileSync(join(__dirname, '../../public', img.getAttribute('src') ?? ''))).not.toThrow();
    }
  });

  it('leads each entry with what a reader picks on: score, format, frameworks, cost, then what you get', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    wrap(<ArticleView article={article} />);
    const tiptap = articleOf('Tiptap');

    const stats = within(tiptap).getAllByTestId('entry-stat');
    // The score card splits the total into its two groups, each a run of bricks with its points and its max.
    const parts = partsOf('Tiptap').parts;
    const sumOf = (group: number) => MEASURES.reduce((sum, m, k) => sum + (m.group === group ? parts[k] : 0), 0);
    const maxOf = (group: number) => MEASURES.reduce((sum, m) => sum + (m.group === group ? m.max : 0), 0);
    const runs = within(within(tiptap).getByTestId('score-bar')).getAllByTestId('score-run');
    expect(runs.map((r) => [r.dataset.points, r.dataset.max])).toEqual([[String(sumOf(0)), String(maxOf(0))], [String(sumOf(1)), String(maxOf(1))]]);
    expect(runs[0]).toHaveTextContent(`The project${sumOf(0)}/${maxOf(0)}`);
    expect(runs[1]).toHaveTextContent(`What you get${sumOf(1)}/${maxOf(1)}`);
    expect(stats.map((s) => s.dataset.label)).toEqual(['Score', 'Saves as', 'Works with', 'Free to use']);
    expect(stats[0]).toHaveTextContent(`${partsOf('Tiptap').total}/${MEASURES.reduce((sum, m) => sum + m.max, 0)}`);
    expect(stats[1]).toHaveTextContent('JSON or HTML');
    expect(stats[2]).toHaveTextContent('Plain JS, React, Vue 2, Vue 3');
    expect(stats[3]).toHaveTextContent('Has paid parts');
    expect(stats[3]).toHaveTextContent('MIT');

    // The five measures of what you get, each as reached, partly reached or missed.
    const gets = within(tiptap).getAllByTestId('entry-get');
    expect(gets.map((g) => [g.dataset.label, g.dataset.level])).toEqual([
      ['Nested blocks', 'part'],
      ['Ready-made UI', 'part'],
      ['No paid parts', 'none'],
      ['Block types', partsOf('Tiptap').parts[9] === 32 ? 'full' : 'part'],
      ['Inline tools', partsOf('Tiptap').parts[10] === 14 ? 'full' : 'part'],
      ['Collaboration', 'part'],
      ['Import and export', partsOf('Tiptap').parts[12] === 7 ? 'full' : 'part'],
      ['Rendering and accessibility', 'full'],
    ]);
    // A missed measure is marked with a drawn cross, not a dash.
    for (const get of gets.filter((g) => g.dataset.level === 'none')) {
      expect(get.querySelector('[data-blok-testid=get-cross]')).not.toBeNull();
      expect(get.querySelector('.ar-get-mark')?.textContent).toBe('');
    }

    const rows = within(tiptap).getAllByTestId('entry-fact');
    expect(rows.map((r) => r.dataset.label)).toEqual(['Frameworks', 'License', 'Collaboration', 'Activity', 'GitHub stars', 'Last release']);
    expect(rows[3]).toHaveTextContent('commits');
    expect(rows[4]).toHaveTextContent('39.3k');
    expect(rows[5]).toHaveTextContent('Dec 7, 2026');
    expect(rows[5]).toHaveTextContent('@tiptap/core 3.35.2');
  });

  // A lazy image with no size takes no room until it loads, so a jump to an entry lands short.
  it('shows the screenshots without captions, and says in each entry what its screenshot shows', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    const { container } = wrap(<ArticleView article={article} />);

    expect(container.querySelectorAll('.ar-shot figcaption')).toHaveLength(0);
    // Every screenshot is the editor's richest document from its free packages, and its entry says what it shows.
    for (const entry of published().blocks.filter((b): b is Extract<typeof b, { t: 'entry' }> => b.t === 'entry')) {
      expect(articleOf(entry.name), entry.name).toHaveTextContent(/The screenshot shows .*free/);
    }
  });

  it('serves each screenshot at 1080p, 2K or 4K by screen density, in AVIF, WebP or JPEG', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    if (!article) throw new Error('article missing');
    const { container } = wrap(<ArticleView article={article} />);
    const pictures = [...container.querySelectorAll('.ar-shot picture')];

    expect(pictures.length).toBe(10);
    for (const picture of pictures) {
      const img = picture.querySelector('img');
      const base = (img?.getAttribute('src') ?? '').replace(/-1920\.jpg$/, '');
      const set = (ext: string) => `${base}-1920.${ext} 1x, ${base}-2560.${ext} 2x, ${base}-3840.${ext} 3x`;
      // AVIF first: the browser takes the first source type it can decode.
      expect([...picture.querySelectorAll('source')].map((s) => [s.getAttribute('type'), s.getAttribute('srcset')])).toEqual([
        ['image/avif', set('avif')],
        ['image/webp', set('webp')],
      ]);
      expect(img?.getAttribute('srcset')).toBe(set('jpg'));
      // Room is reserved at the files' 16:10 shape, so a jump to an entry lands where it should.
      expect([img?.getAttribute('width'), img?.getAttribute('height')]).toEqual(['1920', '1200']);
      for (const width of [1920, 2560, 3840]) {
        for (const ext of ['avif', 'webp', 'jpg']) {
          expect(() => readFileSync(join(__dirname, '../../public', `${base}-${width}.${ext}`)), `${base}-${width}.${ext}`).not.toThrow();
        }
        expect(webpSize(readFileSync(join(__dirname, '../../public', `${base}-${width}.webp`)))).toEqual([width, (width * 10) / 16]);
      }
    }
  });
});

describe('the scroll-to-top button', () => {
  const scrollTo = (y: number) => {
    Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
    fireEvent.scroll(window);
  };

  afterEach(() => {
    scrollTo(0);
    vi.restoreAllMocks();
  });

  it('shows once the reader is a screen down, and takes them back to the title', () => {
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    wrap(<ArticleView article={ARTICLE} />);
    // Hidden, it is out of reach: no screen reader, no Tab stop.
    expect(screen.queryByRole('button', { name: 'Scroll to top' })).toBeNull();

    scrollTo(2000);
    const button = screen.getByRole('button', { name: 'Scroll to top' });
    expect(button).toHaveAttribute('data-shown', 'true');

    fireEvent.click(button);
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });
});
