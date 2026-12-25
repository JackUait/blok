import { createSignal } from 'solid-js';

// Signals outside any component: the page changes them, the note tool reads them.
export const [noteName, setNoteName] = createSignal('Solid note');
export const [asked, setAsked] = createSignal([]);
