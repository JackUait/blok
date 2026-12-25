/**
 * One frame of the Mobile page: a real editor that shows one part as a phone does.
 * URL: mobile-frame.html?part=<PHONE_PARTS>&theme=<light|dark>.
 */
import type { API } from '../../types';
import { Blok } from '../blok';
import { Bold, Convert, Header, Italic, Link, List, Marker, Paragraph, Quote, Table, Toggle } from '../tools';

import { keepHostStill } from './menu-shim';
import { PHONE_PARTS } from './mobile-gallery';

type Part = typeof PHONE_PARTS[number]['part'];

const TEXT = [
  { id: 'title', type: 'header', data: { text: 'Garden plan', level: 2 } },
  { id: 'text', type: 'paragraph', data: { text: 'Sow the beans when the soil is warm. Water them in the evening.' } },
  { id: 'list', type: 'list', data: { text: 'Buy seeds', style: 'unordered' } },
  { id: 'quote', type: 'quote', data: { text: 'A small bed is easier to keep.' } },
];

const WIDE_TABLE = [
  { id: 'table', type: 'table', data: { withHeadings: true, colWidths: [140, 110, 110, 110, 160], content: [
    ['Plant', 'Sow', 'Plant out', 'Harvest', 'Notes'],
    ['Runner bean', 'April', 'May', 'July', 'Needs a pole'],
    ['Sunflower', 'April', 'May', 'August', 'Full sun'],
  ] } },
];

const run = async (): Promise<void> => {
  const params = new URLSearchParams(location.search);
  const part: Part = PHONE_PARTS.find((one) => one.part === params.get('part'))?.part ?? 'page';
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  const holder = document.createElement('div');

  document.body.setAttribute('data-theme', theme);
  document.body.append(holder);

  const editor = new Blok({
    holder,
    theme,
    data: { blocks: part === 'table' ? WIDE_TABLE : TEXT },
    tools: {
      paragraph: { class: Paragraph, inlineToolbar: true },
      header: { class: Header, inlineToolbar: true },
      list: { class: List, inlineToolbar: true },
      quote: { class: Quote, inlineToolbar: true },
      toggle: { class: Toggle, inlineToolbar: true },
      table: { class: Table },
      bold: { class: Bold },
      italic: { class: Italic },
      link: { class: Link },
      marker: { class: Marker },
      convertTo: { class: Convert },
    },
  });

  await editor.isReady;
  // The editor gets its API at run time, so the source class does not declare it.
  const { caret, toolbar } = editor as unknown as Pick<API, 'caret' | 'toolbar'>;

  if (part === 'block-menu' || part === 'insert-menu') {
    caret.setToBlock('text', 'end');
  }
  if (part === 'block-menu') {
    toolbar.toggleBlockSettings(true);
  }
  if (part === 'insert-menu') {
    toolbar.toggleToolbox(true);
  }
};

keepHostStill(window);
void run();
