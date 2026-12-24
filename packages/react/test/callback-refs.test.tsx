import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { createRef, type ReactElement, type Ref } from 'react';
import { BlokContent, BlokTitle, Breadcrumbs } from '../src';

const COMPONENTS: Array<[string, (ref: Ref<HTMLDivElement>, title: string) => ReactElement]> = [
  ['BlokContent', (ref, title) => <BlokContent editor={null} ref={ref} title={title} />],
  ['BlokTitle', (ref, title) => <BlokTitle editor={null} ref={ref} title={title} />],
  ['Breadcrumbs', (ref, title) => <Breadcrumbs trail={[]} ref={ref} title={title} />],
];

describe.each(COMPONENTS)('%s ref', (_name, ui) => {
  it('attaches a stable callback ref once and runs the cleanup it returned', () => {
    const calls: string[] = [];
    const ref = (node: HTMLDivElement | null): (() => void) => {
      calls.push(node === null ? 'null' : 'node');

      return () => {
        calls.push('cleanup');
      };
    };
    const view = render(ui(ref, 'a'));

    view.rerender(ui(ref, 'b'));
    view.unmount();

    expect(calls).toEqual(['node', 'cleanup']);
  });

  it('calls a ref without a cleanup with null on detach', () => {
    const calls: string[] = [];
    const ref = (node: HTMLDivElement | null): void => {
      calls.push(node === null ? 'null' : 'node');
    };

    render(ui(ref, 'a')).unmount();

    expect(calls).toEqual(['node', 'null']);
  });

  it('moves to a new ref and clears the old one', () => {
    const first = createRef<HTMLDivElement>();
    const second = createRef<HTMLDivElement>();
    const view = render(ui(first, 'a'));

    expect(first.current).not.toBeNull();
    view.rerender(ui(second, 'a'));
    expect(first.current).toBeNull();
    expect(second.current).not.toBeNull();
    view.unmount();
    expect(second.current).toBeNull();
  });
});
