import { createSvelteBlock } from '@bloklabs/svelte';
import Note from './Note.svelte';
import { noteState } from './note-state.svelte.js';
import NoteTitle from './NoteTitle.svelte';
import NoteView from './NoteView.svelte';

export interface NoteData {
  text: string;
}

export interface NoteConfig {
  label: string;
  pick: () => string;
}

/** A block that uses the hooks core calls on a user's gesture. */
export const NoteTool = createSvelteBlock<NoteData, NoteConfig>({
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
    noteState.asked.push(blockIds.join());

    return false;
  },
});
