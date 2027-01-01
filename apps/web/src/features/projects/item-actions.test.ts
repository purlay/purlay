/**
 * The item actions (D-417): one list for the ⋯ menu, the context menu and the palette — what is offered, in which order, on or
 * off with its reason, for one item or the rows chosen — and the rights it is offered by.
 */
import { describe, expect, test } from 'bun:test';
import { ITEM_TEMPLATE_ITEMS_UNDER_MAX } from '@purlay/types';
import { en } from '../../i18n/catalogue/en';
import { createTranslate } from '../../i18n/translate';
import {
  everyRight,
  itemActions,
  projectItemRights,
  type ItemActionId,
  type ItemActionRuns,
  type ItemRights,
} from './item-actions';

const t = createTranslate('en', en);

const ALL: Readonly<Record<ItemActionId, () => void>> = {
  open: () => undefined,
  'mark-done': () => undefined,
  'assign-me': () => undefined,
  'change-due': () => undefined,
  'set-status': () => undefined,
  'set-priority': () => undefined,
  'set-assignee': () => undefined,
  'set-labels': () => undefined,
  'set-estimate': () => undefined,
  'copy-id': () => undefined,
  'copy-link': () => undefined,
  'copy-branch': () => undefined,
  'copy-markdown': () => undefined,
  'add-sub-item': () => undefined,
  'move-to-place': () => undefined,
  'move-to-section': () => undefined,
  'move-up': () => undefined,
  'move-down': () => undefined,
  duplicate: () => undefined,
  'duplicate-with-sub-items': () => undefined,
  repeat: () => undefined,
  remind: () => undefined,
  'save-as-template': () => undefined,
  delete: () => undefined,
};

const EVERY: ItemRights = {
  edit: true,
  addUnder: true,
  move: true,
  step: true,
  delete: true,
  duplicate: true,
  repeat: true,
  remind: true,
  template: true,
};
const NONE: ItemRights = {
  edit: false,
  addUnder: false,
  move: false,
  step: false,
  delete: false,
  duplicate: false,
  repeat: false,
  remind: false,
  template: false,
};
const FREE_STEP = { up: true, down: true, refusal: null };

const RULES = {
  edit: true,
  containers: false,
  archived: false,
  inProject: true,
  container: false,
  depth: 2,
  open: true,
  deletable: true,
} as const;

const ids = (runs: ItemActionRuns, rights: ItemRights, count = 1): ItemActionId[] =>
  itemActions({ count, rights, mine: false, step: FREE_STEP }, runs, t).map((action) => action.id);

describe('the rights an item is offered by', () => {
  test('a member who may change it may do all of it to an open task they made but keep it as a template', () => {
    expect(projectItemRights(RULES)).toEqual({ ...EVERY, template: false });
  });

  test('who may change the containers may keep any item of the project as a template, and none of no project', () => {
    expect(projectItemRights({ ...RULES, containers: true })).toEqual(EVERY);
    expect(projectItemRights({ ...RULES, containers: true, inProject: false }).template).toBe(
      false,
    );
  });

  test('a reader may do nothing but be reminded themselves', () => {
    expect(projectItemRights({ ...RULES, edit: false })).toEqual({ ...NONE, remind: true });
  });

  test('nobody is reminded of a finished item, nor of one in an archived project', () => {
    expect(projectItemRights({ ...RULES, open: false }).remind).toBe(false);
    expect(projectItemRights({ ...RULES, edit: false, archived: true })).toEqual(NONE);
  });

  test('a stage is moved, stepped and deleted by its lead or an admin alone, and is never put under another', () => {
    expect(projectItemRights({ ...RULES, container: true, depth: 1 })).toEqual({
      edit: true,
      addUnder: true,
      move: false,
      step: false,
      delete: false,
      duplicate: false,
      repeat: false,
      remind: true,
      template: false,
    });
    expect(projectItemRights({ ...RULES, container: true, depth: 1, containers: true })).toEqual({
      ...EVERY,
      move: false,
    });
  });

  test('a done item, one at the third level and one in no project take nothing under them', () => {
    expect(projectItemRights({ ...RULES, open: false }).addUnder).toBe(false);
    expect(projectItemRights({ ...RULES, depth: 3 }).addUnder).toBe(false);
    expect(projectItemRights({ ...RULES, inProject: false })).toEqual({
      ...EVERY,
      addUnder: false,
      move: false,
      step: false,
      repeat: false,
      template: false,
    });
  });

  test('a member deletes only what they made', () => {
    expect(projectItemRights({ ...RULES, deletable: false }).delete).toBe(false);
  });

  test('over the rows chosen, a right holds only where every one grants it, and none over no rows', () => {
    expect(everyRight([EVERY, { ...EVERY, delete: false }])).toEqual({ ...EVERY, delete: false });
    expect(everyRight([EVERY, EVERY])).toEqual(EVERY);
    expect(everyRight([])).toEqual(NONE);
  });
});

describe('the item actions', () => {
  test('in one order: the item, where it is, then Delete, each in its group', () => {
    const actions = itemActions({ count: 1, rights: EVERY, mine: false, step: FREE_STEP }, ALL, t);
    expect(actions.map((action) => [action.id, action.group])).toEqual([
      ['open', 'item'],
      ['mark-done', 'item'],
      ['assign-me', 'item'],
      ['change-due', 'item'],
      ['set-status', 'item'],
      ['set-priority', 'item'],
      ['set-assignee', 'item'],
      ['set-labels', 'item'],
      ['set-estimate', 'item'],
      ['copy-id', 'item'],
      ['copy-link', 'item'],
      ['copy-branch', 'item'],
      ['copy-markdown', 'item'],
      ['duplicate', 'item'],
      ['repeat', 'item'],
      ['remind', 'item'],
      ['save-as-template', 'item'],
      ['add-sub-item', 'place'],
      ['move-to-place', 'place'],
      ['move-to-section', 'place'],
      ['move-up', 'place'],
      ['move-down', 'place'],
      ['delete', 'end'],
    ]);
    expect(actions.map((action) => action.label)).toEqual([
      'Open',
      'Mark done',
      'Assign to me',
      'Change due date',
      'Status…',
      'Priority…',
      'Assignee…',
      'Labels…',
      'Estimate…',
      'Copy ID',
      'Copy link',
      'Copy branch name',
      'Copy as Markdown',
      'Duplicate',
      'Repeat…',
      'Remind me…',
      'Save as a template…',
      'Add sub-item',
      'Move under…',
      'Move to',
      'Move up',
      'Move down',
      'Delete',
    ]);
  });

  test('what the place does not hand over is not offered there', () => {
    expect(ids({ 'copy-id': ALL['copy-id'], 'copy-link': ALL['copy-link'] }, EVERY)).toEqual([
      'copy-id',
      'copy-link',
    ]);
  });

  test('a reader is offered Open, the copies and their own sections alone', () => {
    expect(ids(ALL, NONE)).toEqual([
      'open',
      'copy-id',
      'copy-link',
      'copy-branch',
      'copy-markdown',
      'move-to-section',
    ]);
  });

  test('for the rows chosen, what concerns one item is absent, and the copies say they copy them all', () => {
    const actions = itemActions({ count: 3, rights: EVERY, mine: false, step: FREE_STEP }, ALL, t);
    expect(actions.map((action) => action.id)).toEqual([
      'mark-done',
      'assign-me',
      'set-status',
      'set-priority',
      'set-assignee',
      'set-labels',
      'set-estimate',
      'copy-id',
      'copy-link',
      'delete',
    ]);
    expect(actions.map((action) => action.label)).toContain('Copy IDs');
    expect(actions.map((action) => action.label)).toContain('Copy links');
    // Pressed on one of them, I takes them all (D-531).
    expect(actions.find((action) => action.id === 'assign-me')?.shortcut).toBe('I');
  });

  test('each says its key where it has one, and what opens something runs once the menu has gone', () => {
    const actions = itemActions(
      {
        count: 1,
        rights: EVERY,
        mine: false,
        step: FREE_STEP,
        stepKeys: { up: '⌥↑', down: '⌥↓' },
        moveLabel: 'Move to stage…',
      },
      ALL,
      t,
    );
    const of = (id: ItemActionId): (typeof actions)[number] | undefined =>
      actions.find((action) => action.id === id);
    expect(of('open')?.shortcut).toBe('↵');
    expect(of('assign-me')?.shortcut).toBe('I');
    expect(of('change-due')?.shortcut).toBe('D');
    expect(of('move-to-section')?.shortcut).toBe('M');
    expect(of('move-up')?.shortcut).toBe('⌥↑');
    expect(of('move-down')?.shortcut).toBe('⌥↓');
    expect(of('copy-id')?.shortcut).toBeNull();
    expect(of('move-to-place')?.label).toBe('Move to stage…');
    expect(actions.filter((action) => action.afterClose).map((action) => action.id)).toEqual([
      'change-due',
      'set-estimate',
      'repeat',
      'remind',
      'save-as-template',
      'add-sub-item',
      'move-to-place',
      'move-to-section',
    ]);
    expect(actions.filter((action) => action.danger).map((action) => action.id)).toEqual([
      'delete',
    ]);
  });

  test('Assign to me is off on what is the viewer’s already, and says so', () => {
    const [assign] = itemActions(
      { count: 1, rights: EVERY, mine: true },
      { 'assign-me': ALL['assign-me'] },
      t,
    );
    expect(assign?.state).toEqual({ on: false, reason: 'Already assigned to you' });
  });

  test('Mark done is off on what is finished already, with nothing to explain', () => {
    const [done] = itemActions(
      { count: 1, rights: EVERY, mine: false, done: true },
      { 'mark-done': ALL['mark-done'] },
      t,
    );
    expect(done?.state).toEqual({ on: false, reason: null });
  });

  test('Move up and Move down are off at an end, and both off with the reason while the order is hidden', () => {
    const steps = { 'move-up': ALL['move-up'], 'move-down': ALL['move-down'] };
    const atTop = itemActions(
      { count: 1, rights: EVERY, mine: false, step: { up: false, down: true, refusal: null } },
      steps,
      t,
    );
    expect(atTop.map((action) => action.state)).toEqual([
      { on: false, reason: null },
      { on: true },
    ]);
    const sorted = itemActions(
      { count: 1, rights: EVERY, mine: false, step: { up: true, down: true, refusal: 'Sorted' } },
      steps,
      t,
    );
    expect(sorted.map((action) => action.state)).toEqual([
      { on: false, reason: 'Sorted' },
      { on: false, reason: 'Sorted' },
    ]);
    // Nothing said of where it may step: it may step nowhere.
    expect(
      itemActions({ count: 1, rights: EVERY, mine: false }, steps, t).map((action) => action.state),
    ).toEqual([
      { on: false, reason: null },
      { on: false, reason: null },
    ]);
  });

  test('run is what the place handed over', () => {
    const ran: string[] = [];
    const [copy] = itemActions(
      { count: 1, rights: NONE, mine: false },
      { 'copy-id': () => ran.push('copied') },
      t,
    );
    copy?.run();
    expect(ran).toEqual(['copied']);
  });
});

describe('Duplicate (D-526)', () => {
  const offeredUnder = (under: number): readonly (readonly [ItemActionId, unknown])[] =>
    itemActions({ count: 1, rights: EVERY, mine: false, under }, ALL, t)
      .filter(({ id }) => id.startsWith('duplicate'))
      .map(({ id, state }) => [id, state]);

  test('with sub-items is there only where there are some, and off with its reason past what one request makes', () => {
    const alone = ['duplicate', { on: true }] as const;
    expect(offeredUnder(0)).toEqual([alone]);
    expect(offeredUnder(ITEM_TEMPLATE_ITEMS_UNDER_MAX)).toEqual([
      alone,
      ['duplicate-with-sub-items', { on: true }],
    ]);
    expect(offeredUnder(ITEM_TEMPLATE_ITEMS_UNDER_MAX + 1)).toEqual([
      alone,
      ['duplicate-with-sub-items', { on: false, reason: 'It has more than 50 sub-items' }],
    ]);
  });
});
