/** Holds the person's id in the host's `people`. The text is "@" and the name at the last save. */
export const PERSON_MENTION_ATTR = 'data-blok-person';

const escapeText = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The saved markup of a person mention. The "@" is text, so copies and exports
 * read "@Name", as Notion copies it.
 * @param id - the person's id
 * @param name - the name shown after the "@"
 */
export const personMentionHtml = (id: string, name: string): string =>
  `<span ${PERSON_MENTION_ATTR}="${escapeText(id).replace(/"/g, '&quot;')}">@${escapeText(name)}</span>`;

/** Whether a span is a person mention: it names a non-empty id. */
export const isPersonMention = (node: Element): boolean => {
  const id = node.getAttribute(PERSON_MENTION_ATTR);

  return id !== null && id !== '';
};

/**
 * Sanitizer rule for a person span: keeps the id and puts back a lost "@".
 * Reads only `textContent` and attributes: the servers pass a light node.
 * @param node - the cleaner's copy of the node, in its sandbox document
 */
export const preservePersonMention = (node: Element): { [attr: string]: boolean } => {
  const text = node.textContent ?? '';
  const label = text.startsWith('@') ? text : `@${text}`;

  // A painted inner span is unwrapped by its own rule, so only a lost "@" needs a write.
  if (text !== label) {
    // eslint-disable-next-line no-param-reassign -- the sanitizer passes a detached node
    node.textContent = label;
  }

  return { [PERSON_MENTION_ATTR]: true };
};
