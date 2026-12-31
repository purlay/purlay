/** What a card takes of the band it is let go in, and what an item made in one starts with (D-542): each kind of band alone, and two put side by side. */
import { describe, expect, test } from 'bun:test';
import {
  TICKED_GROUP,
  UNTICKED_GROUP,
  type ProjectField,
  type SnapshotItem,
  type TreeGrouping,
} from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { createTranslate } from '../../../i18n/translate';
import { IDS, someMembers } from '../../../testing/fixtures';
import { ACIL, DEPO, IZMIR } from '../testing/labels-server';
import { DOING, PROJECT, TODO, id, item } from '../testing/project-world';
import { bandStep, bandTakes, type BandsAsked } from './band-value';
import { bothSteps } from './bulk-steps';
import type { ProjectWork } from './project-views';

const SEGMENT: ProjectField = {
  id: id(950),
  name: 'Segment',
  kind: 'select',
  options: [
    { id: id(951), name: 'Kurumsal', tone: 'blue' },
    { id: id(952), name: 'KOBİ', tone: 'green' },
  ],
};
const LEGAL: ProjectField = { id: id(970), name: 'Hukuk onayı', kind: 'checkbox' };
const OWNER: ProjectField = { id: id(975), name: 'Sorumlu', kind: 'person' };
const FORMER = id(990);
const LABELS = [ACIL, DEPO, IZMIR];

const t = createTranslate('en', en);
const members = someMembers();
const asked = (grouping: TreeGrouping): BandsAsked => ({
  t,
  locale: 'en',
  work: {
    project: PROJECT,
    members,
    labels: LABELS,
    fields: [SEGMENT, LEGAL, OWNER],
  } as unknown as ProjectWork,
  people: members.map((member) => member.user),
  grouping,
});
const CARD: SnapshotItem = item(1, { title: 'Kira', assigneeId: IDS.me });

describe('a card let go in a band', () => {
  test.each<[string, TreeGrouping, string | null, object]>([
    ['of a status', 'status', DOING, { status: DOING }],
    ['of a person', 'assignee', IDS.alice, { assigneeId: IDS.alice }],
    ['of nobody', 'assignee', null, { assigneeId: null }],
    ['of a priority', 'priority', 'high', { priority: 'high' }],
    ['of a label', 'label', DEPO.id, { labelIds: [DEPO.id] }],
    ['of an option', `f:${SEGMENT.id}`, id(952), { fieldValues: { [SEGMENT.id]: id(952) } }],
    ['of the ticked', `f:${LEGAL.id}`, TICKED_GROUP, { fieldValues: { [LEGAL.id]: true } }],
    ['of a field’s person', `f:${OWNER.id}`, IDS.alice, { fieldValues: { [OWNER.id]: IDS.alice } }],
  ])('%s takes that value', (_band, grouping, band, request) => {
    expect(bandStep(asked(grouping), band)(CARD)).toMatchObject({ kind: 'change', request });
  });

  test.each<[string, TreeGrouping, string | null, SnapshotItem, string]>([
    ['a former member', 'assignee', FORMER, CARD, 'a former member takes no new work'],
    [
      'a former member of a field',
      `f:${OWNER.id}`,
      FORMER,
      CARD,
      'a former member takes no new work',
    ],
    ['a stage', 'stage', id(80), CARD, 'Move under… changes where it belongs'],
    [
      'a label, for a card of several',
      'label',
      IZMIR.id,
      { ...CARD, labelRefs: [0, 1] },
      'it has more than one label',
    ],
  ])('of %s takes nothing, and the reason is given', (_band, grouping, band, card, reason) => {
    expect(bandStep(asked(grouping), band)(card)).toEqual({ kind: 'refuse', reason });
  });

  test('that is its own already is not asked for anything', () => {
    expect(bandStep(asked('assignee'), IDS.me)(CARD)).toEqual({ kind: 'skip' });
    expect(bandStep(asked('status'), TODO)(CARD)).toEqual({ kind: 'skip' });
    expect(bandStep(asked('status'), id(999))(CARD)).toEqual({ kind: 'skip' });
    expect(bandStep(asked(`f:${SEGMENT.id}`), null)(CARD)).toEqual({ kind: 'skip' });
  });
});

describe('an item made in a band', () => {
  test.each<[string, TreeGrouping, string | null, object | null]>([
    ['a status', 'status', DOING, { statusId: DOING }],
    ['a person', 'assignee', IDS.alice, { assigneeId: IDS.alice }],
    ['nobody', 'assignee', null, {}],
    ['a former member', 'assignee', FORMER, null],
    ['a priority', 'priority', 'urgent', { priority: 'urgent' }],
    ['a label', 'label', ACIL.id, { labelIds: [ACIL.id] }],
    ['a stage', 'stage', id(80), { parentId: id(80) }],
    ['no stage', 'stage', null, { parentId: null }],
    ['an option', `f:${SEGMENT.id}`, id(951), { fieldValues: { [SEGMENT.id]: id(951) } }],
    ['the ticked', `f:${LEGAL.id}`, TICKED_GROUP, { fieldValues: { [LEGAL.id]: true } }],
    ['the unticked', `f:${LEGAL.id}`, UNTICKED_GROUP, {}],
    ['a field gone since', `f:${id(999)}`, id(951), {}],
    ['a day, which cuts no Board', 'due', '2027-01-01', null],
  ])('of %s starts with it', (_band, grouping, band, takes) => {
    expect(bandTakes(asked(grouping), band)).toEqual(takes);
  });
});

describe('two steps of one item', () => {
  const person = bandStep(asked('assignee'), IDS.alice);
  const status = bandStep(asked('status'), DOING);

  test('are one change, shown, sent and put back together', () => {
    expect(bothSteps(status, person)(CARD)).toMatchObject({
      kind: 'change',
      shown: { statusId: DOING, assigneeId: IDS.alice },
      request: { status: DOING, assigneeId: IDS.alice },
      back: {
        shown: { statusId: TODO, assigneeId: IDS.me },
        request: { status: TODO, assigneeId: IDS.me },
      },
    });
  });

  test('of two of the project’s fields keep both values', () => {
    const both = bothSteps(
      bandStep(asked(`f:${SEGMENT.id}`), id(951)),
      bandStep(asked(`f:${LEGAL.id}`), TICKED_GROUP),
    )(CARD);
    expect(both).toMatchObject({
      shown: { values: { '0': 0, '1': true } },
      request: { fieldValues: { [SEGMENT.id]: id(951), [LEGAL.id]: true } },
      back: { request: { fieldValues: { [SEGMENT.id]: null, [LEGAL.id]: null } } },
    });
  });

  test('are the other alone where one has nothing to change, and none where either is refused', () => {
    const here = bandStep(asked('status'), TODO);
    const former = bandStep(asked('assignee'), FORMER);
    expect(bothSteps(here, person)(CARD)).toEqual(person(CARD));
    expect(bothSteps(person, here)(CARD)).toEqual(person(CARD));
    expect(bothSteps(here, here)(CARD)).toEqual({ kind: 'skip' });
    expect(bothSteps(status, former)(CARD)).toEqual(former(CARD));
    expect(bothSteps(former, status)(CARD)).toEqual(former(CARD));
  });

  test('say why Undo leaves them, where whom the card was given to is a member no more', () => {
    const theirs = { ...CARD, assigneeId: FORMER };
    expect(bothSteps(status, person)(theirs)).toHaveProperty('stays');
  });
});
