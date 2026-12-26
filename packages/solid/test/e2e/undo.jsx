import { BlokEditor, createSolidBlock } from '@bloklabs/solid';
import { createSignal } from 'solid-js';
import { render } from './major';

const Count = (props) => (
  <>
    <span data-blok-testid="rc-value">{props.data.count}</span>
    <button data-blok-testid={props.config.button} onClick={() => props.commit({ count: props.data.count + 1 })}>+1</button>
  </>
);

/** A number and a button. `config.button` is the test id of the button. */
export const CountTool = createSolidBlock({
  type: 'count',
  propSchema: { count: { default: 0 } },
  component: Count,
});

// data-blok-*, so the exactness snapshot records the mark.
const Box = (props) => <props.BlockChildren childAttributes={(_child, index) => ({ 'data-blok-step': index })} />;

/** A container that writes each child's index on it. */
export const BoxTool = createSolidBlock({
  type: 'box',
  propSchema: {},
  component: Box,
});

/**
 * One editor for the undo specs in test/playwright/tests/undo-audit. `onBound`
 * hears each save after the host wrote it back into `data`. Without it `data` is one-way.
 */
export const startUndo = (target, { data, tools, id, testid, onReady, onBound }) => {
  const [doc, setDoc] = createSignal(data);
  const [readOnly, setReadOnly] = createSignal(false);
  const save = (next) => {
    setDoc(next);
    onBound(next);
  };

  render(
    () => (
      <BlokEditor
        id={id}
        data-blok-testid={testid}
        data={doc()}
        onSave={onBound === undefined ? undefined : save}
        tools={tools}
        readOnly={readOnly()}
        onReady={onReady}
      />
    ),
    target
  );

  return { setReadOnly };
};
