/**
 * Drawings on the Ask AI bar's buttons that are not Blok Line icons, so they
 * stay out of the icon registry (no-inline-svg.test.ts allows this file).
 */

/** A square with a small corner. A rounder one is a dot, and a dot in a disc reads as "record". */
export const stopGlyph = (attr: string): string => `<svg ${attr} width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false"><rect width="10" height="10" rx="2" fill="currentColor"/></svg>`;

/** Blok's happy eyes, on Keep's own box. They open when the pointer is on Keep (assistant.css). */
export const keepEyes = (attr: string): string => `<svg ${attr} viewBox="0 0 30 30" fill="none" aria-hidden="true" focusable="false"><path d="M8.6 16.4q2.4-3.7 4.8 0M16.6 16.4q2.4-3.7 4.8 0" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
