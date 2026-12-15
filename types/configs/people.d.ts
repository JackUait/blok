/**
 * A person the "@" menu offers. Same fields as the database's `DatabasePerson`,
 * plus the optional ones the hover card shows, so one directory can serve both.
 */
export interface MentionPerson {
  id: string;
  name: string;
  avatarUrl?: string;
  /** Matched by the "@" search, and the hover card's Email button writes to it. */
  email?: string;
  /** The line under the name on the hover card, e.g. "Workspace Owner". */
  role?: string;
  /** Shows a Guest badge in the "@" menu. */
  guest?: boolean;
  /** An IANA time zone. The hover card shows the person's local time in it. */
  timeZone?: string;
}

/**
 * The people a person mention can name. The same object can be passed to the
 * database's `people`.
 */
export interface MentionPeople {
  /** Everyone the "@" menu may offer. Blok asks once per editor and filters by name and email. */
  list(): MentionPerson[] | Promise<MentionPerson[]>;
  /** The current user's id: their row reads "(You)". Defaults to `user.id`. */
  me?(): string | undefined;
  /** A click on a person mention. Notion opens the person's profile here. */
  open?(id: string): void;
}
