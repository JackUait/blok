import { OBSERVE } from 'solid-js';

/** What Solid told the developer, by code. Solid 1 has no codes, so there it is the text. */
const seen: string[] = [];

/** Findings a test did not take fail it. See `setup.ts`. */
export const takeDiagnostics = (): string[] => seen.splice(0);

// Undefined on Solid 1.
OBSERVE?.diagnostics.subscribe((event) => {
  if (event.severity !== 'info') {
    seen.push(event.code);
  }
});

const SOLID_1_FINDINGS = /outside a `createRoot`|Cannot mutate a Store/;
const warn = console.warn;

console.warn = (...args: unknown[]): void => {
  if (typeof args[0] === 'string' && SOLID_1_FINDINGS.test(args[0])) {
    seen.push(args[0]);
  }
  warn(...args);
};
