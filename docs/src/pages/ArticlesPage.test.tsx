import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../contexts/I18nContext';
import { ArticlesList } from './ArticlesPage';
import { ArticleView } from './ArticlePage';
import { parseArticle } from '../articles/markdown';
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
    expect(link).toHaveTextContent('9 min read');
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
    expect(container.querySelector('.ar-facts dt')).toHaveTextContent('License');
    expect(container.querySelector('.ar-pick')).toHaveTextContent('Pick it if you need things.');
    expect(screen.getByRole('table')).toHaveTextContent('Apache-2.0');
  });

  it('marks every outside link as external and unendorsed', () => {
    wrap(<ArticleView article={ARTICLE} />);

    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
    }
  });
});

// The first article: fifteen ranked editors, each with its facts, and its sources listed.
describe('the published articles', () => {
  it('ship the open-source editors ranking with fifteen entries', () => {
    const article = ARTICLES.find((a) => a.meta.slug === 'open-source-block-editors-compared');
    const entries = article?.blocks.filter((b) => b.t === 'entry') ?? [];

    expect(entries.map((e) => e.t === 'entry' && e.rank)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
    expect(article?.meta.description.length).toBeLessThanOrEqual(160);
    expect(article?.blocks.some((b) => b.t === 'h2' && b.text === 'Sources')).toBe(true);
  });
});
