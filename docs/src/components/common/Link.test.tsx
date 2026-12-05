import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Link } from './Link';

const renderAt = (pathname: string, to: string) =>
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <Link to={to}>label</Link>
    </MemoryRouter>,
  );

const href = () => screen.getByRole('link', { name: 'label' }).getAttribute('href');

describe('Link', () => {
  // The build emits directory indexes, so GitHub Pages 301s `/docs/table` onto
  // `/docs/table/`. Every href below is asserted in the served form to keep an
  // internal link off that redirect.
  it('renders a served address', () => {
    renderAt('/docs/table', '/docs/selection-api');
    expect(href()).toBe('/docs/selection-api/');
  });

  // The slash belongs on the path, never after the fragment.
  it('puts the slash before the hash', () => {
    renderAt('/', '/docs#quick-start');
    expect(href()).toBe('/docs/#quick-start');
  });

  it('leaves the site root as it is', () => {
    renderAt('/changelog', '/');
    expect(href()).toBe('/');
  });

  // Not site-absolute: react-router resolves these itself and the result must
  // come through unmangled.
  it('leaves a bare fragment to the router to resolve', () => {
    renderAt('/docs/table', '#features');
    expect(href()).toBe('/docs/table#features');
  });

  it('leaves a protocol-relative address untouched', () => {
    renderAt('/docs/table', '//example.com/x');
    expect(href()).toBe('//example.com/x');
  });

  it('leaves an external address untouched', () => {
    renderAt('/docs/table', 'https://github.com/JackUait/blok');
    expect(href()).toBe('https://github.com/JackUait/blok');
  });
});
