/**
 * The fields a Board's cards show (F7), as its address and a saved Board view keep them: none until shown, so a field made
 * later starts hidden; `cols=` and `columns.order` name them on a Board, sorted, each once, and the List's columns are untouched.
 */
import { describe, expect, test } from 'bun:test';
import type { SavedViewDefinition } from '@purlay/types';
import {
  cardAddress,
  cardIn,
  cardOfDefinition,
  cardPart,
  drawsCardColumns,
  savedCardOf,
} from './card-fields';
import { keepsMoreThanDrawn } from './saved-sort';
import { PLAIN_STATE, addressOf, definitionOf, stateIn, stateOfDefinition } from './view-state';

const A = 'f:0199155c-9400-7b7f-8c11-2a4d3f9e1b70';
const B = 'f:0199155c-9400-7b7f-8c11-2a4d3f9e1b71';

describe('a card’s fields as the codec keeps them', () => {
  test('each field once, sorted; anything that names no field dropped; none is no part at all', () => {
    expect(cardPart([B, A, B, 'due', 'f:nope'])).toEqual({ card: [A, B] });
    expect(cardPart([])).toEqual({});
    expect(cardPart(['due'])).toEqual({});
  });

  test('the address writes them as `cols=`, and reads them back', () => {
    expect(cardAddress(undefined)).toBeNull();
    expect(cardAddress([])).toBeNull();
    expect(cardAddress([A, B])).toBe(`${A},${B}`);
    expect(cardIn(`?cols=${B},${A}`)).toEqual({ card: [A, B] });
    expect(cardIn('?cols=title,due')).toEqual({});
    expect(cardIn('?view=board')).toEqual({});
  });

  test('a definition keeps them as its columns’ order, none left out', () => {
    expect(savedCardOf(undefined)).toEqual({});
    expect(savedCardOf([])).toEqual({});
    expect(savedCardOf([A])).toEqual({ columns: { order: [A] } });
    expect(cardOfDefinition({ v: 1, columns: { order: [B, A] } })).toEqual({ card: [A, B] });
    expect(cardOfDefinition({ v: 1 })).toEqual({});
  });

  test('only field references and no widths are what a view other than the List draws in its columns', () => {
    expect(drawsCardColumns(undefined)).toBe(true);
    expect(drawsCardColumns({ order: [A, B] })).toBe(true);
    expect(drawsCardColumns({ order: ['due', A] })).toBe(false);
    expect(drawsCardColumns({ widths: { [A]: 200 } })).toBe(false);
  });
});

describe('a Board’s view state', () => {
  test('`cols=` over a Board is its cards’ fields, a change of them its address and Modified', () => {
    const state = stateIn(`?cols=${A}`, PLAIN_STATE);
    expect(state.card).toEqual([A]);
    // Its own fields still hidden as `fields=`: the two say different things on a Board.
    expect(state.hidden).toBeUndefined();
    expect(addressOf(PLAIN_STATE, { ...PLAIN_STATE, card: [B, A] }).cols).toBe(`${A},${B}`);
    expect(addressOf(PLAIN_STATE, PLAIN_STATE).cols).toBeNull();
  });

  test('a saved Board view keeps them and opens with them, and a view saved before them shows none', () => {
    const definition = definitionOf({ ...PLAIN_STATE, card: [A] });
    expect(definition).toEqual({ v: 1, columns: { order: [A] } });
    expect(stateOfDefinition(definition).card).toEqual([A]);
    expect(stateOfDefinition({ v: 1 }).card).toBeUndefined();
  });

  test('the List reads and writes its own columns as before, never a card', () => {
    const list = stateOfDefinition({ v: 1, columns: { order: ['due', 'title'] } }, 'list');
    expect(list.card).toBeUndefined();
    expect(definitionOf({ ...PLAIN_STATE, card: [A] }, 'list').columns?.order).not.toContain(A);
  });

  test('a Board’s `group=f:` is the view’s one grouping, as a List’s (F6), kept in the definition’s group', () => {
    const state = stateIn(`?group=${A}`, PLAIN_STATE);
    expect(state.grouping).toBe(A);
    expect(addressOf(PLAIN_STATE, state).group).toBe(A);
    expect(definitionOf(state)).toEqual({ v: 1, group: A });
    expect(stateOfDefinition({ v: 1, group: A }).grouping).toBe(A);
    // Grouped by a field, a Board view and a List view are each drawn whole and saved over.
    expect(keepsMoreThanDrawn({ v: 1, group: A }, 'board')).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, group: A })).toBe(false);
  });

  test('a Board view naming its cards’ fields is drawn whole and saved over, one naming a List’s column is not', () => {
    const board: SavedViewDefinition = { v: 1, columns: { order: [A] } };
    expect(keepsMoreThanDrawn(board, 'board')).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, columns: { order: ['due'] } }, 'board')).toBe(true);
    // A List places a project's fields among its own columns (D-543), and passes over no key it does not know.
    expect(keepsMoreThanDrawn(board)).toBe(false);
    expect(keepsMoreThanDrawn({ v: 1, columns: { order: ['later'] } })).toBe(true);
  });
});
