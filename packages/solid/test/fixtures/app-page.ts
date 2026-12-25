/** A page of an app with every component of the package between its own elements. */
import type { Blok, OutputData } from '@/types';
import { Paragraph } from '../../../../src/tools/paragraph';
import {
  BlokContent,
  BlokEditor,
  BlokTitle,
  BlokView,
  BlokViewContent,
  Breadcrumbs,
  createBlok,
  createSolidBlock,
  useBlocks,
  useBlokReady,
} from '../../src/index';
import type { SolidBlockRenderProps } from '../../src/block-types';
import { solid } from '../../src/solid-runtime';
import { el } from './element';
import { isSolid2, provideTheme, useTheme } from './harness';

type NoteData = { text: string; clicks: number };

const Note = createSolidBlock<NoteData>({
  type: 'note',
  propSchema: { text: { default: '' }, clicks: { default: 0 } },
  toolbox: { title: 'Note', icon: () => el('svg') },
  component: (props: SolidBlockRenderProps<NoteData>) => {
    const theme = useTheme() ?? 'no theme';

    return el(
      'button',
      { 'data-testid': 'note', onClick: () => props.commit({ clicks: props.data.clicks + 1 }) },
      () => () => `${theme} ${props.data.text} ${props.data.clicks}`
    );
  },
});

const tools = { paragraph: Paragraph, note: Note };

const note = (text: string): OutputData => ({ blocks: [{ id: 'note', type: 'note', data: { text } }] });

export interface AppPageProps {
  /** The document of the two views. */
  data: OutputData;
  trail: () => { pageId: string; title: string }[];
  onEditor?: (editor: Blok) => void;
}

const OwnEditor = (): unknown => {
  const editor = createBlok(() => ({ tools, data: note('second'), pageTitle: true }));
  const blocks = useBlocks(editor);
  const isReady = useBlokReady();
  const parts = {
    get editor() {
      return editor();
    },
  };

  return el('section', {}, () => [
    el('p', { 'data-testid': 'state' }, () => () => `${isReady() ? 'ready' : 'waiting'} ${blocks.getBlocksCount()}`),
    solid.component(BlokTitle, solid.merge({ id: 'title' }, parts)),
    solid.component(BlokContent, solid.merge({ id: 'content' }, parts)),
  ]);
};

const Content = (props: AppPageProps): unknown =>
  solid.component(BlokViewContent, {
    get data() {
      return props.data;
    },
  });

export const AppPage = (props: AppPageProps): unknown =>
  provideTheme('dark', () =>
    el('main', {}, () => [
      el('h1', {}, () => 'before'),
      solid.component(BlokEditor, {
        id: 'editor',
        class: 'mine',
        theme: 'dark',
        tools,
        data: note('first'),
        onSave: () => undefined,
        onReady: (editor: Blok) => props.onEditor?.(editor),
      }),
      solid.component(OwnEditor, {}),
      solid.component(Breadcrumbs, { id: 'crumbs', label: 'Workspace', trail: () => props.trail() }),
      solid.component(BlokView, {
        id: 'view',
        classes: false,
        get data() {
          return props.data;
        },
      }),
      el('label', {}, () => Content(props)),
      el('aside', {}, () => [Content(props), el('b', {}, () => 'between'), Content(props)]),
      el('footer', {}, () => 'after'),
    ])
  );

/** Text that must be escaped, a void element, and text beside elements. */
export const pageDocument = (text = 'a &lt;b&gt; <i>c</i> d'): OutputData => ({
  blocks: [
    { id: 'p', type: 'paragraph', data: { text } },
    { id: 't', type: 'list', data: { style: 'checklist', text: 'Do it', checked: true } },
  ],
});

/** What the server build of this major gives for the page. `render.ssr.test.ts` writes and checks it. */
export const SERVER_FILE = `fixtures/app-page.${isSolid2 ? 'solid2' : 'solid1'}.html`;
