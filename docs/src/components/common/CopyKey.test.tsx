import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CopyKey } from './CopyKey';
import { I18nProvider } from '../../contexts/I18nContext';

const renderKey = () =>
  render(
    <I18nProvider>
      <CopyKey text="yarn add @bloklabs/core" />
    </I18nProvider>,
  );

describe('CopyKey', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('says "Copied" only after the text has reached the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    renderKey();

    const key = screen.getByRole('button', { name: 'Copy' });

    expect(key).not.toHaveClass('done');

    await act(async () => {
      fireEvent.click(key);
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith('yarn add @bloklabs/core');
    expect(key).toHaveClass('done');
  });

  it('goes back to "Copy" after 1.8 seconds', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: () => Promise.resolve() } });
    renderKey();

    const key = screen.getByRole('button', { name: 'Copy' });

    await act(async () => {
      fireEvent.click(key);
      await Promise.resolve();
    });
    act(() => {
      vi.advanceTimersByTime(1799);
    });
    expect(key).toHaveClass('done');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(key).not.toHaveClass('done');
  });

  it('stays on "Copy" when the clipboard refuses the text', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: () => Promise.reject(new Error('denied')) },
    });
    document.execCommand = vi.fn(() => false);
    renderKey();

    const key = screen.getByRole('button', { name: 'Copy' });

    await act(async () => {
      fireEvent.click(key);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(key).not.toHaveClass('done');
  });
});
