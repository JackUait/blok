import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { parseArticle, Inline } from './markdown';

const MD = `---
title: "Ten editors, ranked"
slug: ten-editors
description: "What it says."
date: 2026-12-14
readingTime: "15 min"
---

# Ten editors, ranked

Intro with **bold**, \`code\` and a [link](https://example.com).

## How we ranked them

| Measure | Points |
| --- | --- |
| Block model | 0 to 4 |

## The ranking

### 1. [Alpha](https://alpha.dev)

What Alpha is.

- **License:** MIT
- **Stars:** ≈1k

Strong at things.

**Pick it if** you need things.

### 2. [Beta](https://beta.dev)

What Beta is.

## Sources

- <https://alpha.dev> (read 2026-12-14)
`;

describe('parseArticle', () => {
  it('reads the front matter', () => {
    const { meta } = parseArticle(MD);

    expect(meta).toEqual({ title: 'Ten editors, ranked', slug: 'ten-editors', description: 'What it says.', date: '2026-12-14', readingMinutes: 15 });
  });

  it('drops the h1 (the page renders the title) and keeps the rest in order', () => {
    const kinds = parseArticle(MD).blocks.map((b) => b.t);

    expect(kinds).toEqual(['p', 'h2', 'table', 'h2', 'entry', 'entry', 'h2', 'ul']);
  });

  it('turns each ranked h3 into an entry holding its own blocks', () => {
    const entries = parseArticle(MD).blocks.filter((b) => b.t === 'entry');

    expect(entries.map((e) => e.t === 'entry' && [e.rank, e.name, e.url])).toEqual([[1, 'Alpha', 'https://alpha.dev'], [2, 'Beta', 'https://beta.dev']]);
    const [alpha] = entries;
    expect(alpha.t === 'entry' && alpha.body.map((b) => b.t)).toEqual(['p', 'ul', 'p', 'p']);
  });

  it('reads a table into a head and rows', () => {
    const table = parseArticle(MD).blocks.find((b) => b.t === 'table');

    expect(table).toEqual({ t: 'table', head: ['Measure', 'Points'], rows: [['Block model', '0 to 4']] });
  });
});

describe('Inline', () => {
  it('renders bold, code and links; outside links open safely and pass no endorsement', () => {
    const { container } = render(<p><Inline text="A **b** \`c\` [d](https://d.dev) <https://e.dev>" /></p>);

    expect(container.querySelector('strong')).toHaveTextContent('b');
    expect(container.querySelector('code')).toHaveTextContent('c');
    const links = [...container.querySelectorAll('a')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['d', 'https://d.dev'], ['https://e.dev', 'https://e.dev']]);
    for (const a of links) expect(a.getAttribute('rel')).toBe('noopener noreferrer nofollow');
  });
});
