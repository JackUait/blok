import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { sizeGrip } from '../../../../src/tools/table/table-grip-visuals';
import { GRIP_ACTIVE_CLASSES, GRIP_CAPSULE_CLASSES, GRIP_IDLE_CLASSES, GRIP_VISIBLE_CLASSES } from '../../../../src/tools/table/table-row-col-controls';

const tablesCss = readFileSync(resolve(__dirname, '../../../../src/styles/tables.css'), 'utf8');

describe('table grip, Notion measurements', () => {
  it('is a 6x18 idle pill whose 2px page-colored ring is part of its box', () => {
    const row = document.createElement('div');
    const col = document.createElement('div');

    sizeGrip(row, 'row', false);
    sizeGrip(col, 'col', false);

    expect([row.style.width, row.style.height, row.style.borderWidth]).toEqual(['6px', '18px', '2px']);
    expect([col.style.width, col.style.height]).toEqual(['18px', '6px']);
  });

  it('opens to a 14x22 handle with a 1px border', () => {
    const row = document.createElement('div');
    const col = document.createElement('div');

    sizeGrip(row, 'row', true);
    sizeGrip(col, 'col', true);

    expect([row.style.width, row.style.height, row.style.borderWidth]).toEqual(['14px', '22px', '1px']);
    expect([col.style.width, col.style.height]).toEqual(['22px', '14px']);
  });

  it('shows a pointer, not a grab hand', () => {
    expect(GRIP_CAPSULE_CLASSES).toContain('cursor-pointer');
    expect(GRIP_CAPSULE_CLASSES).not.toContain('cursor-grab');
  });

  it('grows in from 70% over 100ms, as in Notion', () => {
    expect(GRIP_CAPSULE_CLASSES).toContain('duration-100');
    expect(GRIP_CAPSULE_CLASSES).toContain('ease-in-out');
    expect(GRIP_IDLE_CLASSES).toContain('scale-70');
    expect(GRIP_VISIBLE_CLASSES).toContain('scale-100');
    expect(GRIP_ACTIVE_CLASSES).toContain('scale-100');
  });

  it('grows in about its own centre, so a 70% grip still sits on its line', () => {
    // translate(-50%, -50%) moves the box's top-left corner onto the centre point.
    expect(GRIP_CAPSULE_CLASSES).toContain('origin-top-left');
  });

  it('draws the hover border as a border, not an inset ring', () => {
    expect(tablesCss).not.toMatch(/\[data-blok-table-grip\]\.bg-gray-200 \{[^}]*box-shadow/);
    expect(tablesCss).toMatch(/\[data-blok-table-grip\]\.bg-gray-200 \{[^}]*border-color: var\(--blok-table-grip-hover-border\)/);
  });
});
