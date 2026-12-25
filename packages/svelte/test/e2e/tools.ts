import { createSvelteBlock, createSvelteInlineTool } from '@bloklabs/svelte';
import Counter from './Counter.svelte';
import HighlightIcon from './HighlightIcon.svelte';
import Panel from './Panel.svelte';

export const CounterTool = createSvelteBlock<{ count: number }>({
  type: 'counter',
  toolbox: { title: 'Counter', icon: '<svg></svg>' },
  propSchema: { count: { default: 0 } },
  component: Counter,
});

export const PanelTool = createSvelteBlock<{ name: string }>({
  type: 'panel',
  propSchema: { name: { default: '' } },
  component: Panel,
  statics: { ownsChildren: true },
});

export const HighlightTool = createSvelteInlineTool({
  type: 'highlight',
  title: 'Highlight',
  component: HighlightIcon,
  mark: { tag: 'mark', className: 'e2e-highlight' },
});
