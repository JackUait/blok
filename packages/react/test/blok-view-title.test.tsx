import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { BlokView, useBlokView } from '../src';
import type { OutputData } from '@bloklabs/core';

const DOCUMENT: OutputData = {
  title: 'Roadmap',
  icon: { type: 'emoji', value: '🚀' },
  blocks: [{ type: 'paragraph', data: { text: 'Body' } }],
};

const Bare = ({ title }: { title?: boolean }): ReactElement => <div>{useBlokView(DOCUMENT, { title })}</div>;

describe('the document title in the static view', () => {
  it('is drawn first by useBlokView with title: true', () => {
    const { container, rerender } = render(<Bare />);

    expect(container.querySelector('h1')).toBeNull();
    rerender(<Bare title />);

    expect(container.querySelector('h1')?.textContent).toBe('🚀 Roadmap');
    expect(container.querySelector('h1')?.nextElementSibling?.textContent).toBe('Body');
  });

  it('is drawn by BlokView with documentTitle, and title stays the wrapper tooltip', () => {
    const { container } = render(<BlokView data={DOCUMENT} documentTitle title="Tooltip" />);

    expect(container.querySelector('h1')?.textContent).toBe('🚀 Roadmap');
    expect(container.firstElementChild?.getAttribute('title')).toBe('Tooltip');
  });

  it('is left out by BlokView by default', () => {
    const { container } = render(<BlokView data={DOCUMENT} title="Tooltip" />);

    expect(container.querySelector('h1')).toBeNull();
  });
});
