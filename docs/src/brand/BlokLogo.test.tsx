import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BlokLogo } from './BlokLogo';

describe('BlokLogo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is one image named Blok', () => {
    render(<BlokLogo />);
    expect(screen.getByRole('img', { name: 'Blok' })).toBe(screen.getByTestId('logo'));
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });

  it('draws B, l and k as outlines, with no picture and no font', () => {
    render(<BlokLogo />);
    const logo = screen.getByTestId('logo');
    expect([...logo.querySelectorAll('[data-letter]')].map((node) => node.getAttribute('data-letter'))).toEqual(['B', 'l', 'k']);
    expect(logo.querySelector('img')).toBeNull();
    expect(logo.querySelector('text')).toBeNull();
  });

  it('puts the living Blok where the o goes', () => {
    render(<BlokLogo />);
    const character = screen.getByTestId('logo-character');
    expect(character.querySelectorAll('svg[data-blok-character]')).toHaveLength(1);
    expect(character.querySelector('[data-blok-character-part="doodle"]')).not.toBeNull();
    expect(character.querySelectorAll('rect[data-blok-character-part="eye"]')).toHaveLength(2);
  });

  it('scales with the size it is given', () => {
    render(<BlokLogo size={40} />);
    expect(screen.getByTestId('logo')).toHaveStyle({ fontSize: '40px' });
  });

  it('unmounts cleanly', () => {
    const { unmount } = render(<BlokLogo />);
    expect(() => unmount()).not.toThrow();
  });
});
