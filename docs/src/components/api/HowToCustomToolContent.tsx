import { Link } from "../common/Link";
import { CodeBlock } from "../common/CodeBlock";
import { Typo } from "../common/Typo";
import { useI18n } from "../../contexts/I18nContext";
import { useFramework } from "../../contexts/FrameworkContext";
import { adaptExample } from "../common/framework-adapt";
import type { Snippet } from "../common/framework-snippets";
import { Prose } from "../common/Prose";

const TOOL_CLASS_CODE = `// callout-tool.ts
export class CalloutTool {
  private data: { text: string };

  // Shows the tool in the "/" menu. \`section\` groups the entry under a
  // labeled heading ('basic' | 'media' | 'database' | 'advanced'); omit it
  // to list the entry in the trailing unlabeled group.
  static get toolbox() {
    return { title: 'Callout', icon: '💡', section: 'basic' };
  }

  constructor({ data }: { data: { text?: string } }) {
    this.data = { text: data.text ?? '' };
  }

  // Return the element Blok mounts for this block.
  render() {
    const box = document.createElement('div');
    box.classList.add('callout');
    box.contentEditable = 'true';
    box.textContent = this.data.text;
    return box;
  }

  // Return the data Blok stores when the editor is saved.
  save(block: HTMLElement) {
    return { text: block.textContent ?? '' };
  }
}`;

const REGISTER_CODE = `import { Blok } from '@bloklabs/core';
import { Paragraph } from '@bloklabs/core/tools';
import { CalloutTool } from './callout-tool';

const editor = new Blok({
  holder: 'editor',
  tools: {
    paragraph: Paragraph, // the default block every empty editor starts with
    callout: CalloutTool, // the key becomes the block's \`type\`
  },
});`;

const OUTPUT_CODE = `const data = await editor.save();

// Your block round-trips exactly like a built-in one:
// {
//   id: 'x9k2f1',
//   type: 'callout',
//   data: { text: 'Heads up — this is a callout.' },
// }`;

// Framework-agnostic: the extended tool class plus a custom block tune. A
// tune is a settings-menu control — set `isTune` and return a menu item.
const VALIDATE_AND_TUNE_CODE = `// callout-tool.ts (extended)
export class CalloutTool {
  // ...constructor unchanged; render() now keeps its element as \`this.box\`.

  // Opt into read-only mode. Without it, creating the editor with
  // \`readOnly: true\` — or calling \`readOnly.toggle(true)\` — throws
  // "To enable read-only mode all connected tools should support it".
  static isReadOnlySupported = true;

  save(block: HTMLElement) {
    return { text: block.textContent ?? '' };
  }

  // Drop empty callouts when the editor saves.
  validate(savedData: { text: string }) {
    return savedData.text.trim().length > 0;
  }

  // Optional: flip the DOM in place. If any registered tool lacks
  // setReadOnly(), every toggle re-runs a full save/clear/render cycle.
  setReadOnly(state: boolean) {
    this.box.contentEditable = String(!state);
  }
}

// text-color-tune.ts — a block tune adds a control to the settings menu.
export class TextColorTune {
  static isTune = true;

  render() {
    return { title: 'Text color', icon: '🎨', onActivate: () => {/* recolor */} };
  }
}`;

// Setup half: adapted to the active framework like the step snippets above.
const TUNES_REGISTER_CODE = `import { Blok } from '@bloklabs/core';
import { Paragraph } from '@bloklabs/core/tools';
import { CalloutTool } from './callout-tool';
import { TextColorTune } from './text-color-tune';

const editor = new Blok({
  holder: 'editor',
  tools: {
    paragraph: Paragraph, // the default block every empty editor starts with
    callout: { class: CalloutTool, tunes: ['textColor'] },
    // Register the tune as a tool so a block can list it by name.
    textColor: TextColorTune,
  },
});`;

interface AuthoringSnippet extends Snippet {
  /** The component, for a framework that keeps it in a file of its own. */
  component?: Snippet;
}

// Framework-native alternative to the class: each adapter ships a factory that
// turns a component into a `BlockToolConstructable`. Shown only when the
// framework toggle is on an adapter (vanilla has no factory to show).
const COMPONENT_AUTHORING_CODE: Partial<Record<string, AuthoringSnippet>> = {
  react: {
    language: 'tsx',
    code: `import { createReactBlock } from '@bloklabs/react';

export const CalloutTool = createReactBlock<{ text: string }, { accent: string }>({
  type: 'callout',
  // The toolbox icon may be a React element — reuse the component you render
  // in the block body; no parallel raw-SVG string to maintain.
  toolbox: { title: 'Callout', icon: <CalloutIcon /> },
  // Declares the saved data shape and its defaults — this is your save() schema.
  propSchema: { text: { default: '' } },
  // \`config\` is the tool's config from your \`tools\` map — host props
  // (permissions, URLs…) flow in here, live, no context provider needed.
  // App-level React context (themes, stores) also reaches the component.
  // \`commit\` is idempotent: a patch that changes nothing is a full no-op,
  // so effects may echo current values (even on mount) without a guard.
  component: ({ data, commit, config }) => (
    <input
      className="callout"
      style={{ borderColor: config.accent }}
      value={data.text}
      onChange={(e) => commit({ text: e.target.value })}
    />
  ),
  // Optional read-only renderer: shown instead of \`component\` while the
  // editor is read-only — no display-vs-edit ternary inside the block.
  viewComponent: ({ data }) => <aside className="callout">{data.text}</aside>,
});`,
  },
  vue: {
    language: 'typescript',
    code: `import { h } from 'vue';
import { createVueBlock } from '@bloklabs/vue';

export const CalloutTool = createVueBlock<{ text: string }>({
  type: 'callout',
  toolbox: { title: 'Callout', icon: '💡' },
  // Declares the saved data shape and its defaults — this is your save() schema.
  propSchema: { text: { default: '' } },
  setup: ({ data, commit }) => () =>
    h('input', {
      class: 'callout',
      value: data.value.text,
      onInput: (event: Event) =>
        commit({ text: (event.target as HTMLInputElement).value }),
    }),
});`,
  },
  svelte: {
    component: {
      language: 'svelte',
      code: `<!-- Callout.svelte -->
<script>
  // \`config\` is the tool's config from your \`tools\` map, and it stays live.
  let { data, commit, config } = $props();
</script>

<input
  class="callout"
  style:border-color={config.accent}
  value={data.text}
  oninput={(event) => commit({ text: event.currentTarget.value })}
/>`,
    },
    language: 'typescript',
    code: `// callout-tool.ts
import { createSvelteBlock } from '@bloklabs/svelte';
import Callout from './Callout.svelte';

export const CalloutTool = createSvelteBlock<{ text: string }, { accent: string }>({
  type: 'callout',
  toolbox: { title: 'Callout', icon: '💡' },
  // Declares the saved data shape and its defaults — this is your save() schema.
  propSchema: { text: { default: '' } },
  component: Callout,
});`,
  },
  solid: {
    language: 'tsx',
    code: `import { createSolidBlock } from '@bloklabs/solid';
import type { SolidBlockRenderProps, SolidBlockViewProps } from '@bloklabs/solid';

interface CalloutData {
  text: string;
}

interface CalloutConfig {
  accent: string;
}

// Read values as \`props.data\`. Solid stops following a value that you take
// out of \`props\`.
function Callout(props: SolidBlockRenderProps<CalloutData, CalloutConfig>) {
  return (
    <input
      class="callout"
      // \`config\` is the tool's config from your \`tools\` map, and it stays live.
      style={{ 'border-color': props.config.accent }}
      value={props.data.text}
      onInput={(event) => props.commit({ text: event.currentTarget.value })}
    />
  );
}

function CalloutView(props: SolidBlockViewProps<CalloutData, CalloutConfig>) {
  return <aside class="callout">{props.data.text}</aside>;
}

export const CalloutTool = createSolidBlock<CalloutData, CalloutConfig>({
  type: 'callout',
  toolbox: { title: 'Callout', icon: '💡' },
  // Declares the saved data shape and its defaults: this is your save() schema.
  propSchema: { text: { default: '' } },
  component: Callout,
  // Optional. Shown instead of \`component\` while the editor is read-only.
  viewComponent: CalloutView,
});`,
  },
  angular: {
    language: 'typescript',
    code: `import { Component, inject } from '@angular/core';
import {
  createAngularBlock,
  BLOK_BLOCK_CONTEXT,
  type AngularBlockRenderContext,
} from '@bloklabs/angular';

@Component({
  standalone: true,
  template: \`<input
    class="callout"
    [value]="ctx.data().text"
    (input)="ctx.commit({ text: $any($event.target).value })"
  />\`,
})
export class CalloutComponent {
  // Per-block context: data() signal, commit(), readOnly(), block API.
  // The token is typed \`AngularBlockRenderContext<unknown>\`, so cast it to
  // your data shape — otherwise \`ctx.data().text\` fails strict templates.
  ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ text: string }>;
}

export const CalloutTool = createAngularBlock<{ text: string }>({
  type: 'callout',
  toolbox: { title: 'Callout', icon: '💡' },
  // Declares the saved data shape and its defaults — this is your save() schema.
  propSchema: { text: { default: '' } },
  component: CalloutComponent,
});`,
  },
};

// Container blocks: the parts of the core tool contract a component-authored
// block reaches through the adapter — class statics, the toolbar anchor, the
// editor api/instance, and per-child decoration of the mounted holders.
const CONTAINER_AUTHORING_CODE: Partial<Record<string, AuthoringSnippet>> = {
  react: {
    language: 'tsx',
    code: `import { createReactBlock, useBlocks, useBlokInstance } from '@bloklabs/react';

export const StepsTool = createReactBlock<{ title: string }>({
  type: 'steps',
  propSchema: { title: { default: '' } },
  // Everything core reads off the tool class goes in one place, under the same
  // names a vanilla tool uses: ownsChildren, keepsChildrenOnEnter,
  // conversionConfig, pasteConfig, sanitize, shortcut, upgradeData…
  // keepsChildrenOnEnter keeps Enter on the empty last step inside the
  // container; without it that line escapes to the container's parent.
  statics: { ownsChildren: true, keepsChildrenOnEnter: true },
  // A container's own chrome usually isn't editable. Without an anchor the
  // toolbar centers on the first [contenteditable] under the host — which is
  // your first child block — parking +/drag halfway down the block. Point at the
  // element with \`toolbarAnchorRef\` (below); this host-scoped hook is the
  // fallback for an anchor you can't reach with a ref.
  // The seeding hook. Fires once, after the portal's first commit — the first
  // tick at which this block's DOM (and its adopted child holders) exists;
  // rendered() runs before that commit, which is why hosts used to set the
  // caret twice around a rAF. It only fires for a genuine creation (the author
  // used a keystroke, \`api.blocks.insert\`, or a turn-into), never on a
  // load/undo/paste replay — where the children arrive a tick later and an
  // empty read is transient. Do not hand-roll it in \`onMounted\` by
  // accepting only the keystroke origin: that gate drops the api and turn-into
  // paths, so the container comes up empty for everything but a keypress. Read
  // \`context.origin\` here only for finer decisions.
  onCreated: (block, { api }) => {
    if (block.getChildren().length === 0) {
      api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id });
    }
  },
  component: ({ data, block, api, BlockChildren, toolbarAnchorRef }) => {
    // The block's own editor, straight from context — no host plumbing. This
    // is also what makes the block re-render when its children change:
    // useBlocks refreshes on every structural mutation, including children the
    // adapter never sees (a pasted paragraph, a Tab-indent).
    //
    // \`within\` scopes that reactivity to THIS subtree. Unscoped, the container
    // re-renders on every keystroke anywhere in the document.
    const blocks = useBlocks(useBlokInstance(), { within: block.id });
    const steps = blocks.getChildren(block.id);

    return (
      <section>
        {/* Name the toolbar anchor from inside the tree — no self-invented data
            attribute to querySelector for. */}
        <header ref={toolbarAnchorRef} data-steps-header>
          {data.title} — {steps.length} steps
        </header>
        {/* Named per-child hooks instead of positional :nth-child() CSS, which
            breaks the moment a step is inserted, removed or reordered. They are
            written on each child's HOLDER; the holders stay direct children of
            the slot, so nesting and caret navigation are untouched.
            childContentAttributes writes one level in — on each child's
            [data-blok-element-content] wrapper, where the child's own text box
            begins — so a numbered rail aligns to the text without your CSS
            hard-coding Blok's wrapper chain. */}
        <BlockChildren
          childAttributes={(child, index) => ({
            'data-step-index': String(index + 1),
            'data-step-last': String(index === steps.length - 1),
          })}
          childContentAttributes={(child, index) => ({
            'data-step-body': String(index + 1),
          })}
        />
        <button
          onClick={() => api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id })}
        >
          Add step
        </button>
      </section>
    );
  },
});`,
  },
  vue: {
    language: 'typescript',
    code: `import { computed, h } from 'vue';
import { createVueBlock, useBlocks, useBlokInstance } from '@bloklabs/vue';

export const StepsTool = createVueBlock<{ title: string }>({
  type: 'steps',
  propSchema: { title: { default: '' } },
  // Everything core reads off the tool class, under the vanilla names.
  // keepsChildrenOnEnter keeps Enter on the empty last step inside the
  // container; without it that line escapes to the container's parent.
  statics: { ownsChildren: true, keepsChildrenOnEnter: true },
  // Without an anchor the toolbar centers on the first [contenteditable] under
  // the host — which for a container is its first child block. Point at the
  // element with \`ctx.toolbarAnchorRef\` (below); this host-scoped hook is the
  // fallback for an anchor you can't reach with a ref.
  // The seeding hook. Fires once, after the teleport's first commit — the first
  // tick at which this block's DOM (and its adopted child holders) exists — and
  // only for a genuine creation (a keystroke, \`api.blocks.insert\`, a
  // turn-into), never on a load/undo/paste replay. Do not hand-roll it in
  // \`onMounted\` by accepting only the keystroke origin: that gate drops the
  // api and turn-into paths.
  onCreated: (block, { api }) => {
    if (block.getChildren().length === 0) {
      api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id });
    }
  },
  setup({ data, block, api, BlockChildren, toolbarAnchorRef }) {
    // The block's own editor, straight from inject() — no host plumbing.
    // \`within\` scopes reactivity to THIS subtree; unscoped, the container
    // re-renders on every keystroke anywhere in the document.
    const blocks = useBlocks(useBlokInstance(), { within: () => block.id });
    const steps = computed(() => blocks.getChildren(block.id));

    return () =>
      h('section', [
        // Name the toolbar anchor from inside the tree — no self-invented data
        // attribute to querySelector for.
        h(
          'header',
          { ref: toolbarAnchorRef, 'data-steps-header': '' },
          \`\${data.value.title} — \${steps.value.length}\`
        ),
        // Named per-child hooks instead of positional :nth-child() CSS. They are
        // written on each child's holder, which stays a direct child of the slot.
        // childContentAttributes writes one level in — on each child's
        // [data-blok-element-content] wrapper — so a rail aligns to the child's
        // text box without your CSS hard-coding Blok's wrapper chain.
        h(BlockChildren, {
          childAttributes: (child, index: number) => ({
            'data-step-index': String(index + 1),
            'data-step-last': String(index === steps.value.length - 1),
          }),
          childContentAttributes: (child, index: number) => ({
            'data-step-body': String(index + 1),
          }),
        }),
        h(
          'button',
          { onClick: () => api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id }) },
          'Add step'
        ),
      ]);
  },
});`,
  },
  svelte: {
    component: {
      language: 'svelte',
      code: `<!-- Steps.svelte -->
<script>
  import { useBlocks, useBlokInstance } from '@bloklabs/svelte';

  let { data, block, api, BlockChildren, toolbarAnchor } = $props();

  // The block's own editor, straight from context — no host plumbing.
  // \`within\` scopes reactivity to THIS subtree; unscoped, the container
  // reads again on every keystroke anywhere in the document.
  const editor = useBlokInstance();
  const blocks = useBlocks(() => editor.current, { within: () => block.id });
  const steps = $derived(blocks.getChildren(block.id));
</script>

<section>
  <!-- Name the toolbar anchor from inside the component. Without one the
       toolbar centers on the first [contenteditable] under the host, which for
       a container is its first child block. -->
  <header {@attach toolbarAnchor}>{data.title} — {steps.length} steps</header>

  <!-- Named per-child hooks instead of positional :nth-child() CSS. They are
       written on each child's holder, which stays a direct child of the slot.
       childContentAttributes writes one level in, where the child's own text
       box begins, so a numbered rail lines up with the text. -->
  <BlockChildren
    childAttributes={(child, index) => ({
      'data-step-index': String(index + 1),
      'data-step-last': String(index === steps.length - 1),
    })}
    childContentAttributes={(child, index) => ({
      'data-step-body': String(index + 1),
    })}
  />

  <button onclick={() => api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id })}>
    Add step
  </button>
</section>`,
    },
    language: 'typescript',
    code: `// steps-tool.ts
import { createSvelteBlock } from '@bloklabs/svelte';
import Steps from './Steps.svelte';

export const StepsTool = createSvelteBlock<{ title: string }>({
  type: 'steps',
  propSchema: { title: { default: '' } },
  component: Steps,
  // Everything core reads off the tool class, under the vanilla names.
  // keepsChildrenOnEnter keeps Enter on the empty last step inside the
  // container; without it that line escapes to the container's parent.
  statics: { ownsChildren: true, keepsChildrenOnEnter: true },
  // The seeding hook. Fires once, when this block's DOM (and its adopted child
  // holders) exists — and only for a genuine creation (a keystroke,
  // \`api.blocks.insert\`, a turn-into), never on a load/undo/paste replay. Do
  // not hand-roll it in \`onMounted\` by accepting only the keystroke origin:
  // that gate drops the api and turn-into paths.
  onCreated: (block, { api }) => {
    if (block.getChildren().length === 0) {
      api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id });
    }
  },
});`,
  },
  solid: {
    language: 'tsx',
    code: `import { createSolidBlock, useBlocks, useBlokInstance } from '@bloklabs/solid';
import type { SolidBlockRenderProps } from '@bloklabs/solid';

interface StepsData {
  title: string;
}

function Steps(props: SolidBlockRenderProps<StepsData>) {
  // The block's own editor, straight from context.
  // \`within\` follows only this block and what is inside it. Without it, the
  // container reads again on every keystroke anywhere in the document.
  const blocks = useBlocks(useBlokInstance(), { within: () => props.block.id });
  const steps = () => blocks.getChildren(props.block.id);

  return (
    <section>
      {/* Name the toolbar anchor from inside the component. Without one the
          toolbar centers on the first [contenteditable] under the host, which
          for a container is its first child block. */}
      <header ref={props.toolbarAnchorRef}>
        {props.data.title} — {steps().length} steps
      </header>

      {/* Named per-child hooks instead of positional :nth-child() CSS. They are
          written on each child's holder, which stays a direct child of the slot.
          childContentAttributes writes one level in, where the child's own text
          box begins, so a numbered rail lines up with the text. */}
      <props.BlockChildren
        childAttributes={(child, index) => ({
          'data-step-index': String(index + 1),
          'data-step-last': String(index === steps().length - 1),
        })}
        childContentAttributes={(child, index) => ({
          'data-step-body': String(index + 1),
        })}
      />

      <button
        onClick={() =>
          props.api.blocks.insertAt('paragraph', { text: '' }, { parentId: props.block.id })
        }
      >
        Add step
      </button>
    </section>
  );
}

export const StepsTool = createSolidBlock<StepsData>({
  type: 'steps',
  propSchema: { title: { default: '' } },
  component: Steps,
  // Everything core reads off the tool class, under the vanilla names.
  // keepsChildrenOnEnter keeps Enter on the empty last step inside the
  // container; without it that line escapes to the container's parent.
  statics: { ownsChildren: true, keepsChildrenOnEnter: true },
  // The seeding hook. Fires once, when this block's DOM (and its adopted child
  // holders) exists — and only for a genuine creation (a keystroke,
  // \`api.blocks.insert\`, a turn-into), never on a load/undo/paste replay. Do
  // not hand-roll it in \`onMounted\` by accepting only the keystroke origin:
  // that gate drops the api and turn-into paths.
  onCreated: (block, { api }) => {
    if (block.getChildren().length === 0) {
      api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id });
    }
  },
});`,
  },
  angular: {
    language: 'typescript',
    code: `import { Component, ElementRef, inject, viewChild, type AfterViewInit } from '@angular/core';
import {
  createAngularBlock,
  injectBlocks,
  injectBlokInstance,
  BLOK_BLOCK_CONTEXT,
  type AngularBlockRenderContext,
} from '@bloklabs/angular';

@Component({
  standalone: true,
  template: \`
    <header #head data-steps-header>{{ ctx.data().title }} — {{ steps().length }}</header>
    <div #slot></div>
    <button (click)="add()">Add step</button>
  \`,
})
export class StepsComponent implements AfterViewInit {
  readonly ctx = inject(BLOK_BLOCK_CONTEXT) as AngularBlockRenderContext<{ title: string }>;
  // The block's own editor, straight from DI — no host plumbing. \`within\`
  // scopes reactivity to THIS subtree; unscoped, the container invalidates on
  // every keystroke anywhere in the document.
  private readonly blocks = injectBlocks(injectBlokInstance(), {
    within: this.ctx.block.id,
  });
  private readonly slot = viewChild.required<ElementRef<HTMLElement>>('slot');
  private readonly head = viewChild.required<ElementRef<HTMLElement>>('head');

  steps = () => this.blocks.getChildren(this.ctx.block.id);

  ngAfterViewInit() {
    // Name the toolbar anchor from inside the component — no self-invented data
    // attribute to querySelector for. Without an anchor the toolbar centers on
    // the first [contenteditable] under the host, i.e. your first child block.
    this.ctx.setToolbarAnchor(this.head().nativeElement);
    // Named per-child hooks instead of positional :nth-child() CSS. Both
    // decorators are remembered and re-applied on every remount. The second one
    // (childContentAttributes) writes one level in — on each child's
    // [data-blok-element-content] wrapper — so a rail aligns to the child's text
    // box without your CSS hard-coding Blok's wrapper chain.
    this.ctx.mountChildren(
      this.slot().nativeElement,
      (child, index) => ({ 'data-step-index': String(index + 1) }),
      (child, index) => ({ 'data-step-body': String(index + 1) })
    );
  }

  add() {
    this.ctx.api.blocks.insertAt('paragraph', { text: '' }, { parentId: this.ctx.block.id });
  }
}

export const StepsTool = createAngularBlock<{ title: string }>({
  type: 'steps',
  propSchema: { title: { default: '' } },
  component: StepsComponent,
  // Everything core reads off the tool class, under the vanilla names.
  // keepsChildrenOnEnter keeps Enter on the empty last step inside the
  // container; without it that line escapes to the container's parent.
  statics: { ownsChildren: true, keepsChildrenOnEnter: true },
  // Without an anchor the toolbar centers on the first child block.
  getToolbarAnchorElement: (host) => host.querySelector('[data-steps-header]'),
  // The seeding hook. Fires once, once the mounted component's DOM (and its
  // adopted child holders) exists — and only for a genuine creation (a
  // keystroke, \`api.blocks.insert\`, a turn-into), never on a load/undo/paste
  // replay. Do not hand-roll it in \`onMounted\` by accepting only the
  // keystroke origin: that gate drops the api and turn-into paths.
  onCreated: (block, { api }) => {
    if (block.getChildren().length === 0) {
      api.blocks.insertAt('paragraph', { text: '' }, { parentId: block.id });
    }
  },
});`,
  },
};

// Inline (selection) tools authored as components. Vanilla has no factory to show.
const INLINE_TOOL_AUTHORING_CODE: Partial<Record<string, AuthoringSnippet>> = {
  react: {
    language: 'tsx',
    code: `import { createReactInlineTool, useInlineTool } from '@bloklabs/react';

// A single-class toggle is just a mark spec. surround (toggle), checkState
// (whole-range coverage) and sanitize are all derived from it, running
// through the editor's range-aware mark engine (api.marks) — partial
// wrappers are split at the selection boundaries, fully-covering wrappers
// update in place, and the selection is restored.
export const Highlight = createReactInlineTool({
  type: 'highlight',
  title: 'Highlight',
  // i18n: the toolbar label resolves via toolNames.highlight in your
  // i18n.messages — no reliance on the legacy capitalized-name fallback.
  titleKey: 'highlight',
  shortcut: 'CMD+SHIFT+H',
  // The toolbar icon is a real React component — theme providers and
  // styled-components reach it; the editor unmounts it when the toolbar
  // closes, so there is nothing to clean up by hand.
  component: ({ active }) => <HighlightIcon active={active} />,
  mark: { tag: 'span', className: 'my-highlight' },
});

// Function-form values are excluded from the mark's identity, so a colour
// picker is one mark updating in place — not N mutually-cancelling marks.
const colorMark = {
  tag: 'mark',
  style: { color: (state: { color: string }) => state.color },
};

// Nested UI (swatches, popovers) reaches the tool via useInlineTool() —
// live active state, the tool config, the editor api, and the spec's mark
// operations bound to the live selection — no prop-drilling.
const Swatch = ({ color }: { color: string }) => {
  const { mark } = useInlineTool<Record<string, never>, { color: string }>();

  return <button onClick={() => mark?.apply({ color })} />;
};

export const TextColor = createReactInlineTool({
  type: 'textColor',
  titleKey: 'textColor',
  component: ({ active }) => (
    <ColorMenu active={active}>
      {PALETTE.map((color) => <Swatch key={color} color={color} />)}
    </ColorMenu>
  ),
  // The swatches set the mark. Without this, the click also toggles the mark off.
  surround: () => undefined,
  mark: colorMark,
});

// Need bespoke behaviour instead? Explicit surround/checkState win over the
// mark derivation, and both receive the editor api as a second argument:
//   surround: (range, api) => api?.marks.toggle(colorMark, { color: '#d97706' }),
//   checkState: (selection, api) => api?.marks.has(colorMark) ?? false,

// Register like any tool: tools: { highlight: Highlight, textColor: TextColor }`,
  },
  vue: {
    language: 'typescript',
    code: `import { defineComponent, h } from 'vue';
import { createVueInlineTool, useInlineTool } from '@bloklabs/vue';
import HighlightIcon from './HighlightIcon.vue';

// A single-class toggle is just a mark spec. surround (toggle), checkState
// (whole-range coverage) and sanitize are all derived from it, running
// through the editor's range-aware mark engine (api.marks).
export const Highlight = createVueInlineTool({
  type: 'highlight',
  title: 'Highlight',
  // i18n: the toolbar label resolves via toolNames.highlight in your
  // i18n.messages.
  titleKey: 'highlight',
  shortcut: 'CMD+SHIFT+H',
  // Draws the toolbar icon. Read \`active.value\` inside the render function.
  setup: ({ active }) => () => h(HighlightIcon, { active: active.value }),
  mark: { tag: 'span', className: 'my-highlight' },
});

const PALETTE = ['#d97706', '#2563eb'];

// Live active state, the tool config, the editor api, and the spec's mark
// operations bound to the live selection. Nested components can call it too.
const ColorMenu = defineComponent(() => {
  const { active, mark } = useInlineTool<Record<string, never>, { color: string }>();

  return () =>
    h('span', { class: ['color-menu', { active: active.value }] }, PALETTE.map((color) =>
      h('button', {
        key: color,
        'aria-label': color,
        style: { background: color },
        onClick: () => mark?.apply({ color }),
      })
    ));
});

// Function-form values are excluded from the mark's identity, so a color
// picker is one mark updating in place — not N mutually-cancelling marks.
export const TextColor = createVueInlineTool({
  type: 'textColor',
  titleKey: 'textColor',
  setup: () => () => h(ColorMenu),
  // The swatches set the mark. Without this, the click also toggles the mark off.
  surround: () => undefined,
  mark: {
    tag: 'mark',
    style: { color: (state: { color: string }) => state.color },
  },
});

// Register like any tool: tools: { highlight: Highlight, textColor: TextColor }`,
  },
  svelte: {
    component: {
      language: 'svelte',
      code: `<!-- ColorMenu.svelte -->
<script>
  import { useInlineTool } from '@bloklabs/svelte';

  let { active } = $props();

  // Live active state, the tool config, the editor api, and the spec's mark
  // operations bound to the live selection. Nested components can call it too.
  const tool = useInlineTool();
  const palette = ['#d97706', '#2563eb'];
</script>

<span class={['color-menu', { active }]}>
  {#each palette as color (color)}
    <button
      aria-label={color}
      style:background={color}
      onclick={() => tool.mark?.apply({ color })}
    ></button>
  {/each}
</span>`,
    },
    language: 'typescript',
    code: `// inline-tools.ts
import { createSvelteInlineTool } from '@bloklabs/svelte';
import ColorMenu from './ColorMenu.svelte';
import HighlightIcon from './HighlightIcon.svelte';

// A single-class toggle is just a mark spec. surround (toggle), checkState
// (whole-range coverage) and sanitize are all derived from it, running
// through the editor's range-aware mark engine (api.marks).
export const Highlight = createSvelteInlineTool({
  type: 'highlight',
  title: 'Highlight',
  // i18n: the toolbar label resolves via toolNames.highlight in your
  // i18n.messages.
  titleKey: 'highlight',
  shortcut: 'CMD+SHIFT+H',
  // The toolbar icon is a Svelte component. It gets \`active\` as a prop.
  component: HighlightIcon,
  mark: { tag: 'span', className: 'my-highlight' },
});

// Function-form values are excluded from the mark's identity, so a color
// picker is one mark updating in place — not N mutually-cancelling marks.
export const TextColor = createSvelteInlineTool({
  type: 'textColor',
  titleKey: 'textColor',
  component: ColorMenu,
  // The swatches set the mark. Without this, the click also toggles the mark off.
  surround: () => undefined,
  mark: {
    tag: 'mark',
    style: { color: (state: { color: string }) => state.color },
  },
});

// Register like any tool: tools: { highlight: Highlight, textColor: TextColor }`,
  },
  solid: {
    language: 'tsx',
    code: `import { For } from 'solid-js';
import { createSolidInlineTool, useInlineTool } from '@bloklabs/solid';
import type { SolidInlineToolRenderProps } from '@bloklabs/solid';

// A single-class toggle is just a mark spec. surround (toggle), checkState
// (whole-range coverage) and sanitize are all derived from it, running
// through the editor's range-aware mark engine (api.marks).
export const Highlight = createSolidInlineTool({
  type: 'highlight',
  title: 'Highlight',
  // i18n: the toolbar label resolves via toolNames.highlight in your
  // i18n.messages.
  titleKey: 'highlight',
  shortcut: 'CMD+SHIFT+H',
  // The toolbar icon is a Solid component. It gets \`active\` as a prop.
  component: HighlightIcon,
  mark: { tag: 'span', className: 'my-highlight' },
});

const PALETTE = ['#d97706', '#2563eb'];

function ColorMenu(props: SolidInlineToolRenderProps) {
  // Live active state, the tool config, the editor api, and the spec's mark
  // operations bound to the live selection. Nested components can call it too.
  const tool = useInlineTool<Record<string, unknown>, { color: string }>();

  return (
    <span data-active={String(props.active)}>
      <For each={PALETTE}>
        {(color) => (
          <button
            aria-label={color}
            style={{ background: color }}
            onClick={() => tool.mark?.apply({ color })}
          />
        )}
      </For>
    </span>
  );
}

// Function-form values are excluded from the mark's identity, so a color
// picker is one mark updating in place — not N mutually-cancelling marks.
export const TextColor = createSolidInlineTool({
  type: 'textColor',
  titleKey: 'textColor',
  component: ColorMenu,
  // The swatches set the mark. Without this, the click also toggles the mark off.
  surround: () => undefined,
  mark: {
    tag: 'mark',
    style: { color: (state: { color: string }) => state.color },
  },
});

// Register like any tool: tools: { highlight: Highlight, textColor: TextColor }`,
  },
  angular: {
    language: 'typescript',
    code: `import { Component } from '@angular/core';
import { createAngularInlineTool, injectInlineTool } from '@bloklabs/angular';

// The toolbar icon is a standalone component. \`active\` is a signal.
@Component({
  selector: 'app-highlight-icon',
  standalone: true,
  template: \`<span [class.active]="tool.active()">H</span>\`,
})
export class HighlightIcon {
  readonly tool = injectInlineTool();
}

// A single-class toggle is just a mark spec. surround (toggle), checkState
// (whole-range coverage) and sanitize are all derived from it, running
// through the editor's range-aware mark engine (api.marks).
export const Highlight = createAngularInlineTool({
  type: 'highlight',
  title: 'Highlight',
  // i18n: the toolbar label resolves via toolNames.highlight in your
  // i18n.messages.
  titleKey: 'highlight',
  shortcut: 'CMD+SHIFT+H',
  component: HighlightIcon,
  mark: { tag: 'span', className: 'my-highlight' },
});

// Live active state, the tool config, the editor api, and the spec's mark
// operations bound to the live selection. Nested components can call it too.
@Component({
  selector: 'app-color-menu',
  standalone: true,
  template: \`
    <span class="color-menu" [class.active]="tool.active()">
      @for (color of palette; track color) {
        <button
          [attr.aria-label]="color"
          [style.background]="color"
          (click)="tool.mark?.apply({ color: color })"
        ></button>
      }
    </span>
  \`,
})
export class ColorMenu {
  readonly tool = injectInlineTool<Record<string, never>, { color: string }>();
  readonly palette = ['#d97706', '#2563eb'];
}

// Function-form values are excluded from the mark's identity, so a color
// picker is one mark updating in place — not N mutually-cancelling marks.
export const TextColor = createAngularInlineTool({
  type: 'textColor',
  titleKey: 'textColor',
  component: ColorMenu,
  // The swatches set the mark. Without this, the click also toggles the mark off.
  surround: () => undefined,
  mark: {
    tag: 'mark',
    style: { color: (state: { color: string }) => state.color },
  },
});

// Register like any tool: tools: { highlight: Highlight, textColor: TextColor }`,
  },
};

interface HowToStep {
  key: string;
  /** Raw vanilla example, adapted to the active framework at render time. */
  code: string;
}

const STEPS: HowToStep[] = [
  { key: "scaffold", code: TOOL_CLASS_CODE },
  { key: "register", code: REGISTER_CODE },
  { key: "use", code: OUTPUT_CODE },
];


/** The component file first, when there is one, then the tool that uses it. */
const AuthoringCode: React.FC<{ snippet: AuthoringSnippet }> = ({ snippet }) => (
  <>
    {snippet.component !== undefined && (
      <CodeBlock code={snippet.component.code} language={snippet.component.language} />
    )}
    <CodeBlock code={snippet.code} language={snippet.language} />
  </>
);

export const HowToCustomToolContent: React.FC = () => {
  const { t } = useI18n();
  const { framework } = useFramework();

  return (
    <div>
      <div className="d-intro">
        <Prose text={t("api.howToCustomTool.lead")} />
      </div>

      <div>
        {STEPS.map((step, index) => {
          const snippet = adaptExample(step.code, framework);
          return (
            <div key={step.key} className="d-step">
              <div className="d-num" data-n={(index + 1) % 5}>{index + 1}</div>
              <div>
                <h2>
                  <Typo>{t(`api.howToCustomTool.steps.${step.key}.title`)}</Typo>
                </h2>
                <div>
                  <Prose text={t(`api.howToCustomTool.steps.${step.key}.body`)} />
                </div>
                <CodeBlock code={snippet.code} language={snippet.language} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Component authoring — adapter frameworks only */}
      {(() => {
        const snippet = COMPONENT_AUTHORING_CODE[framework];
        if (snippet === undefined) {
          return null;
        }
        return (
          <div className="d-sec">
            <h2>
              <Typo>{t('api.howToCustomTool.component.title')}</Typo>
            </h2>
            <Prose text={t(`api.howToCustomTool.component.body.${framework}`)} className="d-prose" />
            <AuthoringCode snippet={snippet} />
            <Prose text={t('api.howToCustomTool.component.registerNote')} className="d-prose" />
          </div>
        );
      })()}

      {/* Container blocks — adapter frameworks only */}
      {(() => {
        const snippet = CONTAINER_AUTHORING_CODE[framework];
        if (snippet === undefined) {
          return null;
        }
        return (
          <div className="d-sec">
            <h2>
              <Typo>{t('api.howToCustomTool.container.title')}</Typo>
            </h2>
            <Prose text={t(`api.howToCustomTool.container.body.${framework}`)} className="d-prose" />
            <AuthoringCode snippet={snippet} />
            <Prose text={t('api.howToCustomTool.container.holderNote')} className="d-prose" />
          </div>
        );
      })()}

      {/* Inline tool authoring — adapters only */}
      {(() => {
        const snippet = INLINE_TOOL_AUTHORING_CODE[framework];
        if (snippet === undefined) {
          return null;
        }
        return (
          <div className="d-sec">
            <h2>
              <Typo>{t('api.howToCustomTool.inlineTool.title')}</Typo>
            </h2>
            <Prose text={t(`api.howToCustomTool.inlineTool.body.${framework}`)} className="d-prose" />
            <AuthoringCode snippet={snippet} />
          </div>
        );
      })()}

      {/* Going further */}
      <div className="d-sec">
        <h2>
          <Typo>{t("api.howToCustomTool.further.title")}</Typo>
        </h2>
        <Prose text={t("api.howToCustomTool.further.body")} className="d-prose" />
        <CodeBlock code={VALIDATE_AND_TUNE_CODE} language="typescript" />
        {(() => {
          const registerSnippet = adaptExample(TUNES_REGISTER_CODE, framework);
          return (
            <CodeBlock
              code={registerSnippet.code}
              language={registerSnippet.language}
            />
          );
        })()}
        <Prose text={t("api.howToCustomTool.further.exampleNote")} className="d-prose" />
      </div>

      {/* Where to go next */}
      <p className="d-after">
        {t("api.howToCustomTool.next.intro")}{" "}
        <Link to="/docs/tools-api" className="d-link">
          {t("api.howToCustomTool.next.toolsLink")}
        </Link>{" "}
        {t("api.howToCustomTool.next.middle")}{" "}
        <Link to="/docs/block-data" className="d-link">
          {t("api.howToCustomTool.next.blockDataLink")}
        </Link>{" "}
        {t("api.howToCustomTool.next.suffix")}
      </p>
    </div>
  );
};
