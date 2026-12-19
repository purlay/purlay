/** The grid's steps and its one predicate (D-446): every key from every kind of place, as pure functions of indexes. */
import { describe, expect, test } from 'bun:test';
import { installDom } from '../testing/dom';
import { cellColumnOf, cellStep, jumpOf, ownRowOf, rowStep, type GridKey } from './grid-focus';

installDom();

const key = (name: string, held: Partial<Omit<GridKey, 'key'>> = {}): GridKey => ({
  key: name,
  alt: false,
  ctrl: false,
  meta: false,
  shift: false,
  ...held,
});

describe('a jump', () => {
  test('Ctrl or ⌘ with Home or End, and ⌘↑ ⌘↓, go to the first or the last row', () => {
    expect(jumpOf(key('Home', { ctrl: true }))).toBe('first');
    expect(jumpOf(key('End', { ctrl: true }))).toBe('last');
    expect(jumpOf(key('Home', { meta: true }))).toBe('first');
    expect(jumpOf(key('End', { meta: true }))).toBe('last');
    expect(jumpOf(key('ArrowUp', { meta: true }))).toBe('first');
    expect(jumpOf(key('ArrowDown', { meta: true }))).toBe('last');
  });

  test('is no jump alone, with Alt or Shift held too, or Ctrl with an arrow (another chord)', () => {
    expect(jumpOf(key('Home'))).toBeNull();
    expect(jumpOf(key('ArrowDown'))).toBeNull();
    expect(jumpOf(key('End', { ctrl: true, alt: true }))).toBeNull();
    expect(jumpOf(key('End', { meta: true, shift: true }))).toBeNull();
    expect(jumpOf(key('ArrowDown', { ctrl: true }))).toBeNull();
    expect(jumpOf(key('ArrowDown', { ctrl: true, meta: true }))).toBeNull();
  });
});

describe('a step among the rows', () => {
  const COUNT = 10;
  const PAGE = 4;
  test('↑ ↓ by a row, the page keys by a page, Home and End to the ends, each stopping at the edge', () => {
    expect(rowStep(key('ArrowDown'), 3, COUNT, PAGE)).toBe(4);
    expect(rowStep(key('ArrowDown'), 9, COUNT, PAGE)).toBe(9);
    expect(rowStep(key('ArrowUp'), 3, COUNT, PAGE)).toBe(2);
    expect(rowStep(key('ArrowUp'), 0, COUNT, PAGE)).toBe(0);
    expect(rowStep(key('PageDown'), 3, COUNT, PAGE)).toBe(7);
    expect(rowStep(key('PageDown'), 8, COUNT, PAGE)).toBe(9);
    expect(rowStep(key('PageUp'), 3, COUNT, PAGE)).toBe(0);
    expect(rowStep(key('Home'), 6, COUNT, PAGE)).toBe(0);
    expect(rowStep(key('End'), 6, COUNT, PAGE)).toBe(9);
  });

  test('a jump goes to the body’s first or last row from anywhere', () => {
    expect(rowStep(key('End', { ctrl: true }), 2, COUNT, PAGE)).toBe(9);
    expect(rowStep(key('ArrowUp', { meta: true }), 7, COUNT, PAGE)).toBe(0);
  });

  test('a key held with a modifier that is no jump is someone else’s, and so is a key the rows do not know', () => {
    expect(rowStep(key('ArrowDown', { alt: true }), 3, COUNT, PAGE)).toBeNull();
    expect(rowStep(key('ArrowDown', { ctrl: true }), 3, COUNT, PAGE)).toBeNull();
    expect(rowStep(key('a', { meta: true }), 3, COUNT, PAGE)).toBeNull();
    expect(rowStep(key('ArrowRight'), 3, COUNT, PAGE)).toBeNull();
    expect(rowStep(key('Enter'), 3, COUNT, PAGE)).toBeNull();
  });
});

describe('a step along a row’s cells', () => {
  test('← → by a cell, Home and End to the ends, stopping at the edge', () => {
    expect(cellStep(key('ArrowRight'), 1, 5)).toBe(2);
    expect(cellStep(key('ArrowRight'), 4, 5)).toBe(4);
    expect(cellStep(key('ArrowLeft'), 2, 5)).toBe(1);
    expect(cellStep(key('Home'), 3, 5)).toBe(0);
    expect(cellStep(key('End'), 0, 5)).toBe(4);
  });

  test('← on the first cell gives the focus back to the row where the row takes it, else stays', () => {
    expect(cellStep(key('ArrowLeft'), 0, 5, true)).toBe('row');
    expect(cellStep(key('ArrowLeft'), 0, 5)).toBe(0);
  });

  test('↑ ↓ the page keys and a held modifier are not the walk along the row', () => {
    expect(cellStep(key('ArrowDown'), 1, 5)).toBeNull();
    expect(cellStep(key('PageUp'), 1, 5)).toBeNull();
    expect(cellStep(key('End', { ctrl: true }), 1, 5)).toBeNull();
    expect(cellStep(key('ArrowRight', { alt: true }), 1, 5)).toBeNull();
  });
});

describe('the one predicate', () => {
  const grid = (): {
    row: HTMLElement;
    cell: HTMLElement;
    button: HTMLElement;
    bare: HTMLElement;
  } => {
    document.body.innerHTML = `
      <div role="row" aria-rowindex="2">
        <div role="gridcell" data-cell="status"><button type="button">Status</button></div>
        <div role="gridcell"><span>no cell of the walk</span></div>
      </div>`;
    const row = document.querySelector<HTMLElement>('[role="row"]');
    const cell = document.querySelector<HTMLElement>('[data-cell]');
    const button = document.querySelector<HTMLElement>('button');
    const bare = document.querySelector<HTMLElement>('span');
    if (row === null || cell === null || button === null || bare === null)
      throw new Error('no grid');
    return { row, cell, button, bare };
  };

  test('a key on the row, or on one of its cells, is the row’s', () => {
    const { row, cell } = grid();
    expect(ownRowOf(row)).toBe(row);
    expect(ownRowOf(cell)).toBe(row);
    expect(cellColumnOf(cell)).toBe('status');
    expect(cellColumnOf(row)).toBeNull();
  });

  test('a key on a control or anything else inside the row is not', () => {
    const { button, bare } = grid();
    expect(ownRowOf(button)).toBeNull();
    expect(ownRowOf(bare)).toBeNull();
    expect(ownRowOf(null)).toBeNull();
    expect(ownRowOf(document)).toBeNull();
  });
});
