import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Block } from '../../../../src/components/block';
import { blockSelectedByPress } from '../../../../src/components/utils/select-on-click';

const blockThat = (selectsOnClick: boolean): Block => ({ tool: { selectsOnClick } }) as unknown as Block;

describe('blockSelectedByPress', () => {
  let root: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    root = document.createElement('div');
    root.innerHTML = '<div data-blok-own-click=""><img alt="pic"><span>caption</span></div><button>Go</button>';
    document.body.appendChild(root);
  });

  afterEach(() => {
    root.remove();
    vi.restoreAllMocks();
  });

  it('selects a selectsOnClick block when the press lands on its empty room', () => {
    const block = blockThat(true);

    expect(blockSelectedByPress(() => block, root)).toBe(block);
  });

  it('leaves a part marked data-blok-own-click to its own press, at any depth', () => {
    const block = blockThat(true);
    const img = root.querySelector('img');

    if (img === null) {
      throw new Error('no img');
    }
    expect(blockSelectedByPress(() => block, img)).toBeUndefined();
  });

  it('leaves controls to their own press', () => {
    const block = blockThat(true);
    const button = root.querySelector('button');

    if (button === null) {
      throw new Error('no button');
    }
    expect(blockSelectedByPress(() => block, button)).toBeUndefined();
  });

  it('never selects a block whose tool does not declare selectsOnClick', () => {
    expect(blockSelectedByPress(() => blockThat(false), root)).toBeUndefined();
  });
});
