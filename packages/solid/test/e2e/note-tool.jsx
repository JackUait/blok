import { createSolidBlock } from '@bloklabs/solid';
import { noteName, setAsked } from './note-state';

const Note = (props) => (
  <>
    <b data-blok-testid="note-label">{props.config.label}</b>
    <button data-blok-testid="note-pick" onClick={() => props.commit({ text: props.config.pick?.() ?? '' })}>Pick</button>
    <p data-blok-testid="note" contenteditable="true">{props.data.text}</p>
  </>
);

const NoteView = (props) => <p data-blok-testid="note-view">{props.data.text}</p>;

const NoteTitle = () => <>{noteName()}</>;

/** A block that uses the hooks core calls on a user's gesture. */
export const NoteTool = createSolidBlock({
  type: 'note',
  propSchema: { text: { default: '' } },
  toolbox: { icon: '<svg></svg>', title: NoteTitle, titleKey: 'note' },
  component: Note,
  viewComponent: NoteView,
  statics: {
    // Core joins two kinds of blocks only when both name their text.
    conversionConfig: { import: 'text', export: 'text' },
    pasteConfig: { tags: ['HR'] },
  },
  onPaste: ({ commit }, { detail }) => {
    if ('data' in detail && typeof detail.data !== 'string') {
      commit({ text: `pasted ${detail.data.tagName}` });
    }
  },
  merge: ({ data, commit }, next) => commit({ text: `${data.text}+${next.text ?? ''}` }),
  renderSettings: ({ data, commit }) => ({
    title: `Clear ${data.text}`,
    name: 'clear-note',
    closeOnActivate: true,
    onActivate: () => commit({ text: 'cleared' }),
  }),
  confirmDelete: (_context, blockIds) => {
    setAsked((ids) => [...ids, blockIds.join()]);

    return false;
  },
});
