/**
 * A List cell's menu ends its edit once (D-448, spec §7): the priority's menu and the status's, each opened by its cell. A number
 * key ends the edit at once, and the menu then closes as the List gives the cell its focus back; in a browser that close comes
 * while the menu is still drawn, and it is the same end, not a second one. Each end is a focus the List gives the cell, so a
 * second would land later, over whatever has the focus by then: the dialog of a conflict, which a focus outside it closes,
 * keeping theirs unasked (#2035, #2032).
 */
import { groupNameOf } from '../../../testing/group-name';
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { ProjectStatus, SnapshotItem } from '@purlay/types';
import type { EditEnd } from './cell-edit';
import type { ProjectWork } from './project-views';
import { installDom } from '../../../testing/dom';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { ITEMS, PROJECT, id, must, settle } from '../testing/project-world';
import { PriorityEditor } from './cell-choice-editors';
import { StatusMenu } from './row-parts';

installDom();

const RAF = must(ITEMS.find((each) => each.id === id(6)));

const WORK: ProjectWork = {
  project: PROJECT,
  items: ITEMS,
  members: [],
  rights: { edit: true, containers: true },
  today: '2026-12-03',
  notes: new Map(),
  movingBack: new Set(),
  noProject: false,
  // The menus are drawn alone here: what a choice sends is the test's `move` or `onSave`, never the screen's changes.
  changes: {
    change: () => new Promise(() => undefined),
    changeMany: () => new Promise(() => undefined),
    write: () => new Promise(() => undefined),
  },
  blockedBy: new Map(),
  blocks: new Map(),
  links: [],
  linkedItems: [],
  labels: [],
  fields: [],
};

/** Draws a cell's menu with a button beside it, as the List draws the cell the menu opened from. */
const drawBeside = async (
  menu: React.ReactElement,
): Promise<{ readonly giveCellFocus: () => void }> => {
  const view = await renderApp(
    <>
      <button type="button">The cell</button>
      {menu}
    </>,
  );
  await settle();
  expect(document.activeElement?.closest('[role="menu"]')).not.toBeNull();
  return {
    // The List puts the focus back on the cell, which the menu, still drawn, takes as a focus outside it.
    giveCellFocus: (): void => {
      act(() => {
        view.getByRole('button', { name: 'The cell' }).focus();
      });
    },
  };
};

describe('a cell’s menu ends its edit once', () => {
  test('the priority’s: a number key ends it, and the close as the cell has the focus again is the same end (#2035)', async () => {
    const ends: EditEnd[] = [];
    const saves: string[] = [];
    const { giveCellFocus } = await drawBeside(
      <PriorityEditor
        item={RAF}
        itemKey="IZM-6"
        onSave={(save) => {
          if (save.column === 'priority') saves.push(save.priority);
        }}
        onEnd={(how) => {
          ends.push(how);
        }}
      />,
    );
    expect(groupNameOf(must(document.querySelector('[role="menuitemradio"]')))).toBe('Priority');
    await person().keyboard('4');
    await settle();
    giveCellFocus();
    await settle();
    expect(saves).toEqual(['low']);
    expect(ends).toEqual(['enter']);
  });

  test('the status’s: a number key ends it, and the close as the cell has the focus again is the same end (#2035)', async () => {
    const ends: EditEnd[] = [];
    const moves: string[] = [];
    const { giveCellFocus } = await drawBeside(
      <StatusMenu
        work={WORK}
        move={(_item: SnapshotItem, to: ProjectStatus) => {
          moves.push(to.name);
        }}
        item={RAF}
        tabIndex={-1}
        cell={{
          open: true,
          onEnd: (how) => {
            ends.push(how);
          },
        }}
      />,
    );
    expect(groupNameOf(must(document.querySelector('[role="menuitemradio"]')))).toBe('Status');
    await person().keyboard('2');
    await settle();
    giveCellFocus();
    await settle();
    expect(moves).toHaveLength(1);
    expect(ends).toEqual(['enter']);
  });
});
