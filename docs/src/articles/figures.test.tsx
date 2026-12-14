import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { factOf, parseArticle, scoreOf } from './markdown';
import { ArticleCover, ScoresChart, SourceList } from './figures';
import { ARTICLES } from '.';

const article = ARTICLES[0];
const entries = article.blocks.flatMap((b) => (b.t === 'entry' ? [b] : []));

describe('article Markdown, figures and pictures', () => {
  it('reads a figure line and a picture with its caption', () => {
    const { blocks } = parseArticle('---\ntitle: "T"\n---\n\n::figure scores\n\n![Alt text](/a/b.webp "The caption")\n');

    expect(blocks).toEqual([
      { t: 'figure', name: 'scores' },
      { t: 'img', alt: 'Alt text', src: '/a/b.webp', caption: 'The caption' },
    ]);
  });

  it('reads each entry\'s score from its own facts', () => {
    const blok = entries.find((e) => e.name === 'Blok');
    if (!blok) throw new Error('Blok missing');

    const score = scoreOf(blok);
    expect(score?.parts).toHaveLength(14);
    // The parts add up to the total the article states.
    for (const entry of entries) {
      const each = scoreOf(entry);
      expect(each?.parts.reduce((a, b) => a + b, 0)).toBe(each?.total);
    }
  });

  it('states the same inline-tools count in What you get as in the score', () => {
    for (const entry of entries) {
      const said = /Inline tools: (\d+) of Notion's 14/.exec(factOf(entry, 'What you get') ?? '');
      expect(Number(said?.[1]), entry.name).toBe(scoreOf(entry)?.parts[10]);
    }
  });

  it('scores ready-made UI out of 16 and collaboration out of 8', () => {
    const blok = entries.find((e) => e.name === 'Blok');
    const parts = (blok && scoreOf(blok)?.parts) ?? [];
    // Blok ships all 16 of Notion's controls ready to use.
    expect(parts[7]).toBe(16);
    for (const entry of entries) {
      const each = scoreOf(entry)?.parts ?? [];
      expect(each[7], entry.name).toBeLessThanOrEqual(16);
      expect(each[11], entry.name).toBeLessThanOrEqual(8);
    }
  });

  it('gives full nesting points only where any block can hold any block', () => {
    // Only Blok and BlockNote let any block hold any other block, as in Notion.
    const full = entries.filter((e) => scoreOf(e)?.parts[6] === 3).map((e) => e.name);
    expect(full.sort()).toEqual(['BlockNote', 'Blok']);
  });

  it('counts only released inline tools, and a page mention only when one ships', () => {
    // Plate's smart chip is beta-only (not in npm latest), and its mention is a generic one, like Tiptap's.
    const plate = entries.find((e) => e.name === 'Plate');
    if (!plate) throw new Error('Plate missing');
    expect(scoreOf(plate)?.parts[10]).toBe(12);
  });
});

describe('the cover', () => {
  it('stands every ranked editor as a block as tall as its score, Blok wearing its face', () => {
    render(<ArticleCover entries={entries} />);
    const blocks = screen.getAllByTestId('cover-block');

    expect(blocks).toHaveLength(10);
    expect(blocks.map((b) => b.dataset.score)).toEqual(entries.map((e) => String(scoreOf(e)?.total)));
    expect(blocks[0].querySelector('.ar-cover-face svg')).not.toBeNull();
  });

  // The shelf: each block wears its editor's logo, shows its score, and sits over its rank and name.
  it('puts every editor on a shelf, wearing its logo, with its score, rank and name', () => {
    render(<ArticleCover entries={entries} slug="open-source-block-editors-compared" />);
    const blocks = screen.getAllByTestId('cover-block');

    const tiptap = blocks.find((b) => b.dataset.name === 'Tiptap');
    const tiptapEntry = entries.find((e) => e.name === 'Tiptap');
    if (!tiptap || !tiptapEntry) throw new Error('Tiptap missing');
    expect(tiptap.querySelector('img')).toHaveAttribute('src', '/articles/open-source-block-editors-compared/logos/tiptap.svg');
    expect(tiptap).toHaveTextContent(String(scoreOf(tiptapEntry)?.total));
    expect(tiptap).toHaveTextContent(String(tiptapEntry.rank));
    expect(tiptap).toHaveTextContent('Tiptap');
    // No logo of its own: its initial.
    expect(screen.getAllByTestId('cover-guide').map((g) => g.dataset.at)).toEqual(['80', '70', '60', '50', '40', '30', '20', '10']);
    expect(screen.getByTestId('cover-shelf')).toBeInTheDocument();
  });

  // Hover: the block splits into one brick per point, the project's first, and a card lists every measure.
  it('builds each block from its points, project first, with a card of every measure', () => {
    render(<ArticleCover entries={entries} slug="open-source-block-editors-compared" />);
    const blocks = screen.getAllByTestId('cover-block');
    const tiptap = blocks[2];
    const score = scoreOf(entries[2]);
    if (!score) throw new Error('score missing');

    const bricks = [...tiptap.querySelectorAll<HTMLElement>('[data-blok-testid=cover-brick]')];
    expect(bricks).toHaveLength(score.total);
    const project = score.parts.slice(0, 6).reduce((a, b) => a + b, 0);
    expect(bricks.map((b) => b.dataset.group)).toEqual([...Array(project).fill('0'), ...Array(score.total - project).fill('1')]);

    const card = within(tiptap).getByTestId('cover-card');
    expect(card).toHaveTextContent('What you get');
    expect(card).toHaveTextContent('The project');
    expect(card.querySelectorAll('[data-blok-testid=cover-card-row]')).toHaveLength(14);
    // Cards open toward the middle: right of the first seven blocks, left of the last three.
    expect(card.dataset.side).toBe('right');
    expect(within(blocks[8]).getByTestId('cover-card').dataset.side).toBe('left');
  });

  // Ten pips do not fit a card row: a measure worth more than four shows a filled bar instead.
  it('shows a wide measure in the card as a filled bar, not a row of pips', () => {
    render(<ArticleCover entries={entries} slug="open-source-block-editors-compared" />);
    const card = within(screen.getAllByTestId('cover-block')[0]).getByTestId('cover-card');
    const row = within(card).getAllByTestId('cover-card-row').find((r) => r.textContent?.includes('Block types'));
    if (!row) throw new Error('block types row missing');

    expect(row.querySelector('.ar-shelf-card-pips i')).toBeNull();
    expect(row.querySelector<HTMLElement>('[data-blok-testid=cover-card-bar]')?.style.getPropertyValue('--fill')).toBe(`${((scoreOf(entries[0])?.parts[9] ?? 0) / 32) * 100}%`);
  });

  it('shows an editor with no logo of its own by its initial', () => {
    const nameless = { ...entries[1], name: 'Quiet Editor' };
    render(<ArticleCover entries={[entries[0], nameless]} slug="open-source-block-editors-compared" />);

    expect(within(screen.getAllByTestId('cover-block')[1]).getByTestId('cover-logo')).toHaveTextContent(/^Q$/);
  });

  it('crowns the first place, and only it', () => {
    render(<ArticleCover entries={entries} />);
    const crowns = screen.getAllByTestId('crown');

    expect(crowns).toHaveLength(1);
    expect(screen.getAllByTestId('cover-block')[0]).toContainElement(crowns[0]);
  });
});

describe('the scores chart', () => {
  it('has a bar per editor split into its two groups of measures, with its total', () => {
    render(<ScoresChart entries={entries} />);
    const rows = screen.getAllByTestId('scores-row');

    expect(rows).toHaveLength(10);
    expect(rows[0]).toHaveTextContent('Blok');
    expect(rows[0]).toHaveTextContent(String(scoreOf(entries[0])?.total));
    const blokParts = scoreOf(entries[0])?.parts ?? [];
    const sum = (from: number, to: number) => String(blokParts.slice(from, to).reduce((a, b) => a + b, 0));
    expect(within(rows[0]).getAllByTestId('scores-part').map((p) => p.dataset.points)).toEqual([sum(0, 6), sum(6, 14)]);
    for (const word of ['The project', 'What you get']) {
      expect(screen.getAllByText(word).length).toBeGreaterThan(0);
    }
  });

  it('links each editor name to its place in the ranking', () => {
    render(<ScoresChart entries={entries} />);
    const univer = entries.find((e) => e.name === 'Univer');
    if (!univer) throw new Error('Univer missing');
    const link = within(screen.getAllByTestId('scores-row')[univer.rank - 1]).getByRole('link');

    expect(link).toHaveTextContent(`${univer.rank}. Univer`);
    expect(link).toHaveAttribute('href', '#univer');
  });

  it('names the group, its points and each measure in it on hover', () => {
    render(<ScoresChart entries={entries} />);
    fireEvent.mouseEnter(within(screen.getAllByTestId('scores-row')[0]).getAllByTestId('scores-part')[1]);

    expect(screen.getByRole('tooltip')).toHaveTextContent(`Blok · What you get: ${(scoreOf(entries[0])?.parts ?? []).slice(6).reduce((a, b) => a + b, 0)} of 83`);
    expect(screen.getByRole('tooltip')).toHaveTextContent(`Ready-made UI ${scoreOf(entries[0])?.parts[7]}`);
  });
});

describe('the sources', () => {
  it('tells apart links that would share a name, and lists one link once', () => {
    render(<SourceList items={[
      '<https://github.com/pileax-ai/yiitap/blob/main/packages/vue/package.json>',
      '<https://github.com/pileax-ai/yiitap/blob/main/packages/react/package.json>',
      '<https://github.com/pileax-ai/yiitap/tree/main/packages/extensions>',
      '<https://registry.npmjs.org/@yiitap%2Fvue>',
      '<https://registry.npmjs.org/@yiitap/vue>',
    ]} />);
    const [repo, npm] = screen.getAllByTestId('source-card');

    expect(within(repo).getAllByRole('link').map((a) => a.textContent)).toEqual(['vue/package.json', 'react/package.json', 'extensions']);
    expect(within(npm).getAllByRole('link')).toHaveLength(1);
  });

  it('names each file link by its file, so links from one repo tell apart', () => {
    render(<SourceList items={[
      '<https://github.com/ProseMirror/website/blob/master/src/docs/guide/index.md>',
      '<https://github.com/ProseMirror/website/blob/master/logo.svg>',
    ]} />);
    const card = screen.getByTestId('source-card');

    expect(within(card).getAllByRole('link').map((a) => a.textContent)).toEqual(['index.md', 'logo.svg']);
  });

  const items = [
    '<https://api.github.com/repos/codex-team/editor.js>',
    '<https://github.com/codex-team/editor.js#readme>',
    '<https://registry.npmjs.org/@editorjs%2Freact> (404: checked that this package does not exist)',
    '<https://prosemirror.net/docs/guide/>',
  ];

  it('groups links by repo, package and docs page', () => {
    render(<SourceList items={items} />);
    const cards = screen.getAllByTestId('source-card');

    expect(cards.map((c) => c.dataset.key)).toEqual(['codex-team/editor.js', '@editorjs/react', 'prosemirror.net/docs/guide']);
    expect(within(cards[0]).getAllByRole('link').map((a) => a.textContent)).toEqual(['API', 'README']);
    expect(cards[1]).toHaveTextContent('Not on npm');
  });

  it('shows a docs page as one link with a readable title and its site', () => {
    render(<SourceList items={['<https://docs.slatejs.org/concepts/02-nodes>', '<https://ckeditor.com/docs/ckeditor5/latest/api/module_core_editor-Editor.html>']} />);
    const [slate, ck] = screen.getAllByTestId('source-card');

    expect(slate.tagName).toBe('A');
    expect(slate).toHaveAttribute('href', 'https://docs.slatejs.org/concepts/02-nodes');
    expect(slate).toHaveTextContent('Nodes');
    expect(slate).toHaveTextContent('docs.slatejs.org');
    expect(ck).toHaveTextContent('Module core editor');
  });
});
