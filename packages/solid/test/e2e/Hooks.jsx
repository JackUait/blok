import { BlokContent, Breadcrumbs, createBlok, useBlocks, useBlokReady } from '@bloklabs/solid';
import { createSignal, Show } from 'solid-js';
import { follow } from './major';

const trail = [
  { pageId: 'home', title: 'Home' },
  { pageId: 'here', title: 'Here' },
];

const Hooks = (props) => {
  const data = {
    blocks: Array.from({ length: 80 }, (_, index) => ({
      id: `line${index}`,
      type: 'paragraph',
      data: { text: `Line ${index}` },
    })),
  };
  const [opened, setOpened] = createSignal('');
  const [shown, setShown] = createSignal(true);
  let place;

  const editor = createBlok(() => ({ tools: props.tools, data, onReady: () => undefined }));
  const blocks = useBlocks(editor);
  const ready = useBlokReady({ within: () => place });

  follow(editor, (blok) => {
    if (blok !== null) {
      props.onEditor(blok);
    }
  });

  return (
    <>
      <button data-blok-testid="add" onClick={() => blocks.insert({ type: 'paragraph', data: { text: 'Added' } })}>Add</button>
      <button data-blok-testid="show" onClick={() => setShown((on) => !on)}>Show</button>
      <output data-blok-testid="count">{blocks.getBlocksCount()}</output>
      <output data-blok-testid="opened">{opened()}</output>
      <output data-blok-testid="is-ready">{String(ready())}</output>
      <Breadcrumbs trail={trail} pages={{ open: (id) => setOpened(id) }} data-blok-testid="crumbs" />
      <div ref={place}>
        <Show when={shown()}>
          <BlokContent editor={editor()} data-blok-testid="editor-container" />
        </Show>
      </div>
    </>
  );
};

/** An editor of `createBlok`, and a button that ends its owner. */
export const Leave = (props) => {
  const [here, setHere] = createSignal(true);

  return (
    <>
      <button data-blok-testid="leave" onClick={() => setHere(false)}>Leave</button>
      <Show when={here()}>
        <Hooks {...props} />
      </Show>
    </>
  );
};
