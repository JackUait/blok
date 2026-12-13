/** One saved block, as Blok stores it. */
export interface SampleBlock {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
}

/** The people the sample database's Owner column offers. */
export const SAMPLE_PEOPLE = [
  { id: 'u-ada', name: 'Ada Lovelace' },
  { id: 'u-alan', name: 'Alan Turing' },
  { id: 'u-grace', name: 'Grace Hopper' },
];

/** The pictures and files live in docs/public/samples/blocks. */
const file = (name: string): string => `${import.meta.env.BASE_URL}samples/blocks/${name}`;

const p = (id: string, text: string, parent?: string): SampleBlock => ({
  id,
  type: 'paragraph',
  data: { text },
  ...(parent === undefined ? {} : { parent }),
});

const row = (n: number, title: string, stage: string, owner: string, tags: string[], due: string): SampleBlock => ({
  id: `row-${n}`,
  type: 'database-row',
  parent: 'db',
  data: { properties: { title, stage, owner: [{ id: owner }], tags, due }, position: `a${n}` },
});

/** A comment thread on the Pricing page row, in the playground's own shape. */
const COMMENTS: SampleBlock[] = [
  { id: 'cm1', type: 'database-comment', parent: 'row-3', data: { text: 'Can we drop the annual toggle?', createdAt: 1803556800000, authorName: 'Ada Lovelace' }, content: ['cm2'] },
  { id: 'cm2', type: 'database-comment', parent: 'cm1', data: { text: 'Yes, ship monthly only.', createdAt: 1803560400000, authorName: 'Alan Turing' } },
];

const database = (view: string, commented = false): SampleBlock[] => {
  const rows = [
    row(1, 'New onboarding flow', 'st-ip', 'u-ada', ['t-design'], '2027-03-02/2027-03-13'),
    row(2, 'Offline mode', 'st-ip', 'u-alan', ['t-api'], '2027-03-09/2027-03-20'),
    { ...row(3, 'Pricing page', 'st-dn', 'u-grace', ['t-web'], '2027-02-22/2027-02-26'), ...(commented ? { content: ['cm1'] } : {}) },
    row(4, 'App Store screenshots', 'st-ns', 'u-ada', ['t-design'], '2027-03-16/2027-03-18'),
    row(5, 'Launch email', 'st-rv', 'u-grace', ['t-web'], '2027-03-22/2027-03-23'),
  ];

  return [
    {
      id: 'db',
      type: 'database',
      data: {
        title: 'Launch tracker',
        schema: [
          { id: 'title', name: 'Task', type: 'title', position: 'a0' },
          {
            id: 'stage',
            name: 'Stage',
            type: 'status',
            position: 'a1',
            status: {
              groups: [
                { id: 'todo', kind: 'todo', name: 'To-do', color: 'gray', position: 'a0' },
                { id: 'inProgress', kind: 'inProgress', name: 'In progress', color: 'blue', position: 'a1' },
                { id: 'complete', kind: 'complete', name: 'Complete', color: 'green', position: 'a2' },
              ],
            },
            config: {
              options: [
                { id: 'st-ns', label: 'Not started', position: 'a0', groupId: 'todo' },
                { id: 'st-ip', label: 'In progress', color: 'blue', position: 'a0', groupId: 'inProgress' },
                { id: 'st-rv', label: 'In review', color: 'purple', position: 'a1', groupId: 'inProgress' },
                { id: 'st-dn', label: 'Shipped', color: 'green', position: 'a0', groupId: 'complete' },
              ],
            },
          },
          { id: 'owner', name: 'Owner', type: 'person', position: 'a2' },
          {
            id: 'tags',
            name: 'Area',
            type: 'multiSelect',
            position: 'a3',
            config: {
              options: [
                { id: 't-design', label: 'Design', color: 'pink', position: 'a0' },
                { id: 't-api', label: 'API', color: 'blue', position: 'a2' },
                { id: 't-web', label: 'Web', color: 'purple', position: 'a3' },
              ],
            },
          },
          { id: 'due', name: 'Dates', type: 'date', position: 'a4' },
        ],
        views: [
          { id: 'v-board', type: 'board', name: 'Board', position: 'a0', groupBy: 'stage', sorts: [], filters: [], visibleProperties: ['owner'] },
          { id: 'v-table', type: 'table', name: 'Table', position: 'a1', sorts: [], filters: [], visibleProperties: ['stage'] },
          { id: 'v-calendar', type: 'calendar', name: 'Calendar', position: 'a3', sorts: [], filters: [], visibleProperties: [], calendarBy: 'due' },
        ],
        activeViewId: view,
      },
      content: rows.map((r) => r.id),
    },
    ...rows,
    ...(commented ? COMMENTS : []),
  ];
};

const table = (): SampleBlock[] => {
  const cells: SampleBlock[] = [];
  const cell = (text: string, color?: string): { blocks: string[]; color?: string } => {
    const id = `cell-${cells.length + 1}`;

    cells.push({ id, type: 'paragraph', parent: 't', data: { text } });

    return { blocks: [id], ...(color === undefined ? {} : { color: `var(--blok-color-${color}-bg)` }) };
  };
  const grid = [
    [cell('<b>Team</b>'), cell('<b>Week 1</b>'), cell('<b>Week 2</b>'), cell('<b>Week 3</b>')],
    [cell('Design'), cell('Flows', 'pink'), cell('Shots', 'pink'), cell('Polish', 'yellow')],
    [cell('Mobile'), cell('Offline', 'blue'), cell('Sync', 'blue'), cell('Beta', 'green')],
    [cell('Web'), cell('Pricing', 'purple'), cell('Landing', 'orange'), cell('Live 🚀', 'green')],
  ];

  return [{ id: 't', type: 'table', data: { withHeadings: true, content: grid }, content: cells.map((b) => b.id) }, ...cells];
};

const columns = (): SampleBlock[] => [
  { id: 'cl', type: 'column_list', data: {}, content: ['ca', 'cb'] },
  { id: 'ca', type: 'column', parent: 'cl', data: {}, content: ['ca1', 'ca2'] },
  { id: 'ca1', type: 'header', parent: 'ca', data: { text: 'This week', level: 3 } },
  p('ca2', 'Finish the onboarding flow and freeze the build.', 'ca'),
  { id: 'cb', type: 'column', parent: 'cl', data: {}, content: ['cb1', 'cb2'] },
  { id: 'cb1', type: 'header', parent: 'cb', data: { text: 'Next week', level: 3 } },
  p('cb2', 'Send the launch email and open the beta.', 'cb'),
];

const tabs = (): SampleBlock[] => [
  { id: 'tb', type: 'tabs', data: {}, content: ['tb1', 'tb2', 'tb3'] },
  { id: 'tb1', type: 'tab', data: { title: 'Overview' }, parent: 'tb', content: ['tb1b'] },
  p('tb1b', 'Atlas 2.0 ships on March 30 with offline mode.', 'tb1'),
  { id: 'tb2', type: 'tab', data: { title: 'Setup' }, parent: 'tb', content: ['tb2b'] },
  p('tb2b', 'Install the beta build.', 'tb2'),
  { id: 'tb3', type: 'tab', data: { title: 'FAQ' }, parent: 'tb', content: ['tb3b'] },
  p('tb3b', 'Questions and answers.', 'tb3'),
];

const PEAKS = [0.03,0.06,0.11,0.14,0.17,0.19,0.22,0.21,0.2,0.25,0.28,0.29,0.24,0.23,0.25,0.25,0.34,0.33,0.29,0.24,0.26,0.35,0.32,0.34,0.3,0.27,0.29,0.3,0.26,0.25,0.27,0.27,0.27,0.25,0.25,0.21,0.2,0.19,0.22,0.19,0.17,0.18,0.2,0.17,0.2,0.2,0.18,0.81,0.84,0.75,0.82,0.82,0.84,0.8,0.78,0.83,0.83,0.83,0.78,0.77,0.81,0.78,0.82,0.8,0.79,0.82,0.8,0.85,0.84,0.78,0.83,0.79,0.77,0.83,0.76,0.85,0.81,0.75,0.78,0.77,0.84,0.78,0.81,0.78,0.84,0.84,0.87,0.8,0.82,0.83,0.79,0.82,0.82,0.86,0.94,0.97,0.86,0.97,0.93,0.8,0.96,0.91,0.83,0.9,0.74,0.95,0.93,0.68,0.9,0.89,0.88,0.82,0.96,0.84,0.96,0.93,0.82,0.96,0.97,0.8,0.97,0.88,0.84,0.93,0.97,0.84,0.97,0.83,0.85,0.97,0.92,0.9,0.99,0.88,0.93,0.85,0.93,0.84,0.92,0.83,0.93,0.92,0.94,0.92,0.96,0.92,0.94,0.89,0.94,0.98,0.94,0.85,0.93,0.93,0.93,0.88,0.93,0.93,0.96,0.95,0.93,0.9,0.97,0.86,0.89,0.98,0.89,0.85,0.91,0.83,0.83,0.9,0.9,0.86,0.88,0.78,0.85,0.91,0.87,0.86,0.96,0.97,0.87,0.96,0.85,0.85,0.94,0.83,0.88,0.99,0.92,0.99,0.95,0.95,0.77,0.91,0.95,0.92,0.92,0.85,0.93,0.98,0.81,0.92,0.9,0.96,0.91,0.95,0.91,0.96,0.93,0.91,0.96,0.91,0.76,0.99,0.84,0.88,0.92,0.92,0.85,0.9,0.96,0.84,0.94,0.95,0.91,0.93,0.94,0.95,0.9,0.96,0.88,0.97,0.93,0.89,0.95,0.98,0.84,0.9,0.89,0.95,0.87,0.96,0.88,0.93,0.79,0.86,0.91,0.97,0.88,0.98,0.94,0.93,0.91,0.97,0.92,0.94,0.91,0.92,1,0.97,0.94,0.95,0.92,0.91,0.96,0.88,0.85,0.92,0.92,0.94,0.96,0.88,0.95,0.97,0.99,1,0.92,0.95,0.88,0.97,0.93,0.94,0.96,0.81,0.95,0.86,0.96,0.95,0.93,0.92,0.98,0.84,0.92,0.97,0.64,0.38,0.27,0.14];

/** A small real document for every built-in block, by tool key. */
export const SAMPLES: Record<string, () => SampleBlock[]> = {
  paragraph: () => [
    p('p', 'The plan for <b>Atlas 2.0</b>: <mark style="background-color: var(--blok-color-blue-bg)">new onboarding</mark> first, then <mark style="color: var(--blok-color-red-text); background-color: transparent">offline mode</mark>. Type <code>/</code> to add anything else.'),
  ],
  header: () => [
    { id: 'h1', type: 'header', data: { text: 'Spring launch', level: 1 } },
    { id: 'h2', type: 'header', data: { text: 'What ships first', level: 2 } },
    { id: 'h3', type: 'header', data: { text: 'Open questions', level: 3 } },
  ],
  list: () => [
    { id: 'l1', type: 'list', data: { style: 'checklist', text: 'Book the launch call', checked: true } },
    { id: 'l2', type: 'list', data: { style: 'checklist', text: 'Send the thank-you notes', checked: true } },
    { id: 'l3', type: 'list', data: { style: 'checklist', text: 'Record the demo video', checked: false } },
    { id: 'l4', type: 'list', data: { style: 'unordered', text: 'Bring snacks' } },
  ],
  table,
  toggle: () => [
    { id: 'tg', type: 'toggle', data: { text: 'What is in the beta?' }, content: ['tg1', 'tg2'] },
    p('tg1', 'Offline mode, the new onboarding flow and a faster sync.', 'tg'),
    p('tg2', 'Press the arrow to fold this away.', 'tg'),
  ],
  callout: () => [
    { id: 'c', type: 'callout', data: { emoji: '🚀', textColor: null, backgroundColor: 'green' }, content: ['c1'] },
    p('c1', '<b>Launch day is March 30.</b> Freeze the build on the 26th.', 'c'),
  ],
  database: () => database('v-board'),
  'database-row': () => database('v-table'),
  'database-comment': () => database('v-table', true),
  divider: () => [p('d1', 'Everything above is decided.'), { id: 'dv', type: 'divider', data: {} }, p('d2', 'Everything below is still open.')],
  spacer: () => [p('s1', 'Above the gap.'), { id: 'sp', type: 'spacer', data: { height: 72 } }, p('s2', 'Below the gap.')],
  table_of_contents: () => [
    { id: 'toc', type: 'table_of_contents', data: {} },
    { id: 'h1', type: 'header', data: { text: 'Goals', level: 2 } },
    { id: 'h2', type: 'header', data: { text: 'Timeline', level: 2 } },
    { id: 'h3', type: 'header', data: { text: 'Risks', level: 3 } },
  ],
  quote: () => [{ id: 'q', type: 'quote', data: { text: 'Make it simple, then make it fast.', size: 'large' } }],
  code: () => [
    {
      id: 'x',
      type: 'code',
      data: { language: 'javascript', code: "const editor = new Blok({\n  holder: 'editor',\n  tools: defaultTools,\n});\n\nconst data = await editor.save();" },
    },
  ],
  image: () => [
    {
      id: 'im',
      type: 'image',
      data: {
        url: file('liftoff.jpg'),
        caption: 'Artemis I lifts off, November 16, 2022. Photo: NASA/Bill Ingalls',
        alt: 'A rocket lifting off at night above clouds of smoke',
        alignment: 'center',
      },
    },
  ],
  column_list: columns,
  column: columns,
  tabs,
  tab: tabs,
  embed: () => [{ id: 'em', type: 'embed', data: {} }],
  bookmark: () => [
    {
      id: 'bm',
      type: 'bookmark',
      data: {
        url: 'https://github.com/jackuait/blok',
        title: 'Blok, a headless block editor',
        description: 'Every piece of content is a block, saved as clean JSON.',
        image: file('bookmark-2.png'),
        favicon: file('favicon.png'),
        domain: 'github.com',
      },
    },
  ],
  file: () => [
    {
      id: 'fl',
      type: 'file',
      data: {
        url: file('service-agreement.docx'),
        fileName: 'service-agreement.docx',
        size: 1603,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
    },
  ],
  audio: () => [
    {
      id: 'au',
      type: 'audio',
      data: {
        url: file('soundhelix-song-1.mp3'),
        fileName: 'soundhelix-song-1.mp3',
        mimeType: 'audio/mpeg',
        title: 'SoundHelix Song 1',
        artist: 'SoundHelix',
        coverUrl: file('cover-2.png'),
        duration: 90,
        peaks: PEAKS,
      },
    },
  ],
  video: () => [
    { id: 'vd', type: 'video', data: { url: file('sintel.mp4'), caption: 'Sintel, by the Blender Foundation (CC BY 3.0)', captionVisible: true } },
  ],
};
