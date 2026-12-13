import greetings from './greetings.json';
import faces from './faces.json';

export interface Greeting {
  /** The locale code, as the editor names its locale file. */
  code: string;
  word: string;
  /** The typeface the greeting is written in: a key of `FACES` and of the `.hw[data-f]` rules. */
  face: string;
}

export interface Face {
  family: string;
  weight: number;
  style: string;
  /** The font file under `/fonts/hello/`. */
  file: string;
}

/** One greeting per locale the editor ships, in the order they are written. */
export const GREETINGS: readonly Greeting[] = greetings;

export const FACES: Readonly<Record<string, Face>> = faces;

export const LANGUAGE_COUNT = GREETINGS.length;

const RTL = ['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'ku', 'dv', 'yi'];

export const isRtl = (code: string): boolean => RTL.includes(code);
