import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TrustSection } from './TrustSection';
import { I18nProvider } from '../../../contexts/I18nContext';

describe('TrustSection', () => {
  it('says who runs on Blok and how big they are', () => {
    const { container } = render(<I18nProvider><TrustSection /></I18nProvider>);

    expect(container.querySelector('blockquote')).toHaveTextContent(
      'Blok powers the internal knowledge base behind one of the world’s largest pizza chains.',
    );
    expect(screen.getByText('1,800+ stores in 25+ countries')).toBeInTheDocument();
  });
});
