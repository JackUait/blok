import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { I18nProvider } from '../../contexts/I18nContext';
import { OnThisPage, OnThisPageDropdown, PageToc, getOnThisPageItems } from './OnThisPage';
import type { ApiSection } from './api-data';

type GtagWindow = Window & { gtag?: (...args: unknown[]) => void };

const gtagMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  (window as GtagWindow).gtag = gtagMock;
  // jsdom lacks IntersectionObserver
  vi.stubGlobal('IntersectionObserver', class {
    observe() {} unobserve() {} disconnect() {}
  });
});

afterEach(() => {
  delete (window as GtagWindow).gtag;
  vi.restoreAllMocks();
});

const section: ApiSection = {
  id: 'caret-api',
  title: 'Caret API',
  methods: [
    { name: 'focus(atEnd?)', description: 'd', returnType: 'void' },
    { name: 'setToBlock(index)', description: 'd', returnType: 'void' },
  ],
} as ApiSection;

describe('OnThisPage', () => {
  it('derives one item per method with correct anchor', () => {
    expect(getOnThisPageItems(section)).toEqual([
      { id: 'caret-api-focus', label: 'focus(atEnd?)' },
      { id: 'caret-api-settoblock', label: 'setToBlock(index)' },
    ]);
  });

  it('renders links to those anchors', () => {
    render(<I18nProvider><OnThisPage section={section} /></I18nProvider>);
    expect(screen.getByRole('link', { name: 'focus(atEnd?)' })).toHaveAttribute('href', '#caret-api-focus');
  });

  it('renders nothing when no entries', () => {
    const { container } = render(
      <I18nProvider><OnThisPage section={{ id: 'x', title: 'X' } as ApiSection} /></I18nProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('is the lab block, with the first heading as the current one', () => {
    render(<I18nProvider><OnThisPage section={section} /></I18nProvider>);
    expect(screen.getByTestId('on-this-page')).toHaveClass('d-toc');
    expect(screen.getByRole('link', { name: 'focus(atEnd?)' })).toHaveClass('cur');
    expect(screen.getByRole('link', { name: 'setToBlock(index)' })).not.toHaveClass('cur');
  });

  it('lists the steps of the quick start', () => {
    render(
      <I18nProvider>
        <OnThisPage section={{ id: 'quick-start', title: 'Quick Start', customType: 'quick-start' } as ApiSection} />
      </I18nProvider>,
    );
    expect(screen.getByRole('link', { name: 'Install Blok' })).toHaveAttribute('href', '#quick-start-install');
    expect(screen.getByRole('link', { name: 'Import and configure' })).toHaveAttribute('href', '#quick-start-configure');
    expect(screen.getByRole('link', { name: 'Save content' })).toHaveAttribute('href', '#quick-start-save');
  });

  it('tracks a section jump with the raw anchor id when a rail link is clicked', () => {
    render(<I18nProvider><OnThisPage section={section} /></I18nProvider>);

    fireEvent.click(screen.getByRole('link', { name: 'setToBlock(index)' }));

    expect(gtagMock).toHaveBeenCalledWith('event', 'docs_section_jump', {
      section_id: 'caret-api-settoblock',
      surface: 'rail',
    });
  });
});

describe('OnThisPageDropdown', () => {
  it('renders a dropdown trigger affordance instead of disappearing', () => {
    render(<I18nProvider><OnThisPageDropdown section={section} /></I18nProvider>);
    expect(screen.getByTestId('on-this-page-dropdown-trigger')).toBeInTheDocument();
  });

  it('shows the active item label on the trigger', () => {
    render(<I18nProvider><OnThisPageDropdown section={section} /></I18nProvider>);
    expect(screen.getByTestId('on-this-page-dropdown-trigger')).toHaveTextContent('focus(atEnd?)');
  });

  it('opens a listbox with every item when clicked', () => {
    render(<I18nProvider><OnThisPageDropdown section={section} /></I18nProvider>);

    fireEvent.click(screen.getByTestId('on-this-page-dropdown-trigger'));

    expect(screen.getByRole('option', { name: 'focus(atEnd?)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'setToBlock(index)' })).toBeInTheDocument();
  });

  it('closes the listbox after selecting an item', () => {
    render(<I18nProvider><OnThisPageDropdown section={section} /></I18nProvider>);

    fireEvent.click(screen.getByTestId('on-this-page-dropdown-trigger'));
    fireEvent.click(screen.getByRole('option', { name: 'setToBlock(index)' }));

    expect(screen.queryByTestId('on-this-page-dropdown-list')).not.toBeInTheDocument();
  });

  it('renders nothing when there are no entries', () => {
    const { container } = render(
      <I18nProvider><OnThisPageDropdown section={{ id: 'x', title: 'X' } as ApiSection} /></I18nProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('tracks a section jump tagged as the dropdown surface', () => {
    render(<I18nProvider><OnThisPageDropdown section={section} /></I18nProvider>);

    fireEvent.click(screen.getByTestId('on-this-page-dropdown-trigger'));
    fireEvent.click(screen.getByRole('option', { name: 'setToBlock(index)' }));

    expect(gtagMock).toHaveBeenCalledWith('event', 'docs_section_jump', {
      section_id: 'caret-api-settoblock',
      surface: 'dropdown',
    });
  });
});

describe('PageToc', () => {
  it('lists the sections of a page as anchors in the same block, with no current item', () => {
    render(
      <I18nProvider>
        <PageToc items={[{ id: 'fetch', label: 'Fetch endpoint' }, { id: 'supabase', label: 'Supabase' }]} />
      </I18nProvider>,
    );
    expect(screen.getByTestId('page-toc')).toHaveClass('d-toc');
    expect(screen.getByRole('link', { name: 'Fetch endpoint' })).toHaveAttribute('href', '#fetch');
    expect(screen.getByRole('link', { name: 'Supabase' })).not.toHaveClass('cur');
  });
});
