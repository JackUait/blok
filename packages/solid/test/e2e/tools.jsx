import { createSolidBlock, createSolidInlineTool, useInlineTool } from '@bloklabs/solid';
import { createContext, createSignal, For, Show, useContext } from 'solid-js';

export const TeamContext = createContext('no team');

const Counter = (props) => {
  const team = useContext(TeamContext);
  const [clicks, setClicks] = createSignal(0);

  const add = () => {
    setClicks((count) => count + 1);
    props.commit({ count: props.data.count + 1 });
  };

  return (
    <>
      <span data-blok-testid="counter-team">{team}</span>
      <span data-blok-testid="counter-value">{props.data.count}</span>
      <span data-blok-testid="counter-clicks">{clicks()}</span>
      <Show when={!props.readOnly}>
        <button data-blok-testid="counter-add" onClick={add}>+1</button>
      </Show>
    </>
  );
};

export const CounterTool = createSolidBlock({
  type: 'counter',
  toolbox: { title: 'Counter', icon: '<svg></svg>' },
  propSchema: { count: { default: 0 } },
  component: Counter,
});

const Panel = (props) => (
  <section data-blok-testid="panel">
    <props.BlockChildren childAttributes={(_child, index) => ({ 'data-step': index + 1 })} />
  </section>
);

export const PanelTool = createSolidBlock({
  type: 'panel',
  propSchema: { name: { default: '' } },
  component: Panel,
  statics: { ownsChildren: true },
});

const Field = (props) => (
  <input
    aria-label="Field"
    data-blok-testid="field"
    value={props.data.text}
    onInput={(event) => props.commit({ text: event.currentTarget.value })}
  />
);

/** A text box that draws each keystroke back from `data`, as the README shows. */
export const FieldTool = createSolidBlock({
  type: 'field',
  propSchema: { text: { default: '' } },
  component: Field,
});

const HighlightIcon = (props) => (
  <span data-blok-testid="highlight-icon">{props.active ? 'on' : 'off'}</span>
);

export const HighlightTool = createSolidInlineTool({
  type: 'highlight',
  title: 'Highlight',
  component: HighlightIcon,
  mark: { tag: 'mark', className: 'e2e-highlight' },
});

const UnderlineIcon = (props) => (
  <button type="button" data-blok-testid="underline-icon">{props.active ? 'on' : 'off'}</button>
);

/** Its icon is a button of its own, inside the button core draws. */
export const UnderlineTool = createSolidInlineTool({
  type: 'e2eUnderline',
  title: 'Underline',
  component: UnderlineIcon,
  mark: { tag: 'u' },
});

const PALETTE = ['#d97706', '#2563eb'];

const ColorMenu = (props) => {
  const tool = useInlineTool();

  return (
    <span data-blok-testid="color-menu" data-active={String(props.active)} style={{ display: 'flex' }}>
      <For each={PALETTE}>
        {(color) => (
          <button
            type="button"
            aria-label={color}
            data-blok-testid={`swatch-${color}`}
            style={{ background: color, width: '8px', height: '16px', padding: 0, border: 0 }}
            onClick={() => tool.mark?.apply({ color })}
          />
        )}
      </For>
    </span>
  );
};

/** The color example of the docs site (HowToCustomToolContent.tsx). Keep the two the same. */
export const TextColorTool = createSolidInlineTool({
  type: 'textColor',
  title: 'Text color',
  component: ColorMenu,
  // The swatches set the mark. Without this, the click also toggles the mark off.
  surround: () => undefined,
  mark: { tag: 'mark', style: { color: (state) => state.color } },
});
