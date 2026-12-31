/**
 * The clauses and the "or" sets D-542 gave a filter, in the address and read against what the project holds now: what is
 * written reads back the same, an old address reads as it did, and what cannot be read is dropped, never guessed.
 */
import { describe, expect, test } from 'bun:test';
import type { ItemFilter, ProjectField } from '@purlay/types';
import { knownFields } from './known-fields';
import { filterAddress, filterIn, knownFilter, type KnownValues } from './more-filters';
import { PLAIN_STATE, addressOf, isModified, stateIn, type ViewState } from './view-state';

const STATUS = '0199155c-8100-7b7f-8c11-2a4d3f9e1b01';
const GONE_STATUS = '0199155c-8100-7b7f-8c11-2a4d3f9e1b02';
const TYPE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b03';
const ADA = '0199155c-8100-7b7f-8c11-2a4d3f9e1b04';
const LABEL = '0199155c-8100-7b7f-8c11-2a4d3f9e1b05';
const REVIEW = '0199155c-8100-7b7f-8c11-2a4d3f9e1b06';
const GONE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b99';

const written = (filter: ItemFilter): string => {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filterAddress(filter)))
    if (value !== null) params.set(name, value);
  return `?${params.toString()}`;
};
const orOf = (words: string): string => `?${new URLSearchParams({ or: words }).toString()}`;
const over = (filter: ItemFilter): ViewState => ({ ...PLAIN_STATE, filter });

/** Two sets that between them hold every clause a set may. */
const SETS: ItemFilter = {
  any: [
    {
      statuses: [STATUS],
      assignees: [ADA, null],
      priorities: ['high', 'urgent'],
      types: [TYPE],
      labels: [LABEL, null],
      makers: [ADA, null],
    },
    {
      due: { kind: 'range', range: 'next_week' },
      start: { kind: 'between', from: '2026-12-28', to: '2027-01-03' },
      estimate: { atLeast: 60, atMost: 480 },
      fields: [{ field: REVIEW, dates: ['past', 'today'] }],
    },
  ],
};

describe('the clauses D-542 gave a filter, in the address (#2285, #2387)', () => {
  test('each is written in its words and reads back the same', () => {
    const cases: readonly (readonly [string, ItemFilter])[] = [
      ['label=none', { labels: [null] }],
      [`label=${LABEL},none`, { labels: [LABEL, null] }],
      [`maker=${ADA},none`, { makers: [ADA, null] }],
      ['due=range:this_week', { due: { kind: 'range', range: 'this_week' } }],
      ['start=range:past', { start: { kind: 'range', range: 'past' } }],
      ['start=before:2026-12-31', { start: { kind: 'before', day: '2026-12-31' } }],
      [
        'start=between:2026-12-28..2027-01-03',
        { start: { kind: 'between', from: '2026-12-28', to: '2027-01-03' } },
      ],
      ['start=none', { start: { kind: 'none' } }],
      ['estimate=60~', { estimate: { atLeast: 60 } }],
      ['estimate=~0', { estimate: { atMost: 0 } }],
      ['estimate=60~480', { estimate: { atLeast: 60, atMost: 480 } }],
      ['estimate=none', { estimate: { none: true } }],
      [
        `field=${REVIEW}.d.next_week~today`,
        { fields: [{ field: REVIEW, dates: ['next_week', 'today'] }] },
      ],
    ];
    for (const [words, filter] of cases) {
      expect({ words, filter: filterIn(`?${words}`) }).toEqual({ words, filter });
      expect(decodeURIComponent(written(filter))).toBe(`?${words}`);
    }
  });

  test('what is not one of a clause’s values is dropped, the clauses beside it kept', () => {
    for (const words of [
      'due=range:tomorrow',
      'due=range:',
      'start=soon',
      'start=between:2027-01-03..2026-12-28',
      'estimate=',
      'estimate=~',
      'estimate=60',
      'estimate=480~60',
      'estimate=-5~',
      'estimate=1.5~',
      'estimate=1e2~',
      'estimate=~59941',
      'estimate=1~2~3',
      'maker=ada',
      'label=nobody',
    ])
      expect({ words, filter: filterIn(`?${words}&priority=high`) }).toEqual({
        words,
        filter: { priorities: ['high'] },
      });
  });

  test('a value given twice is one, so a view saved from the address is one the server takes', () => {
    expect(filterIn(`?maker=${ADA},${ADA}&status=${STATUS},${STATUS}`)).toEqual({
      makers: [ADA],
      statuses: [STATUS],
    });
  });

  test('an address of before reads word for word', () => {
    expect(
      filterIn(
        `?status=${STATUS}&assignee=none&priority=low&type=${TYPE}&label=${LABEL}&due=before:2026-12-31&done=hide&blocked=1&field=${REVIEW}.d.past~none`,
      ),
    ).toEqual({
      statuses: [STATUS],
      assignees: [null],
      priorities: ['low'],
      types: [TYPE],
      labels: [LABEL],
      due: { kind: 'before', day: '2026-12-31' },
      hideFinished: true,
      blocked: true,
      fields: [{ field: REVIEW, dates: ['past', null] }],
    });
  });
});

describe('“or” sets in the address (#2285)', () => {
  test('every clause of every set is written in its own words and reads back the same', () => {
    expect(new URLSearchParams(written(SETS)).get('or')).toBe(
      `status=${STATUS};assignee=${ADA},none;priority=high,urgent;type=${TYPE};label=${LABEL},none;maker=${ADA},none` +
        `|due=range:next_week;start=between:2026-12-28..2027-01-03;estimate=60~480;field=${REVIEW}.d.past~today`,
    );
    expect(filterIn(written(SETS))).toEqual(SETS);
    const whole: ItemFilter = { ...SETS, types: [TYPE], hideFinished: true, blocked: true };
    expect(filterIn(written(whole))).toEqual(whole);
  });

  test('the same choice in another order is the same address; the sets keep the order they were made in', () => {
    const turned: ItemFilter = {
      any: [{ assignees: [null, ADA] }, { priorities: ['urgent', 'high'] }],
    };
    const straight: ItemFilter = {
      any: [{ assignees: [ADA, null] }, { priorities: ['high', 'urgent'] }],
    };
    expect(written(turned)).toBe(written(straight));
    expect(filterIn(orOf('priority=high|assignee=none')).any).toEqual([
      { priorities: ['high'] },
      { assignees: [null] },
    ]);
  });

  test('a clause of a set that cannot be read is dropped, and a set with none left is no set', () => {
    expect(filterIn(orOf('priority=high;due=range:tomorrow|assignee=none'))).toEqual({
      any: [{ priorities: ['high'] }, { assignees: [null] }],
    });
    // What holds for every set is the filter's own alone, and no set stands in a set.
    expect(
      filterIn(orOf('priority=high|done=hide;blocked=1|or=priority=low|assignee=none')),
    ).toEqual({ any: [{ priorities: ['high'] }, { assignees: [null] }] });
    expect(filterIn(orOf('||;|=|status'))).toEqual({});
  });

  test('one set alone is the filter’s own clauses', () => {
    expect(filterIn(orOf('priority=high'))).toEqual({ priorities: ['high'] });
    const beside: ItemFilter = { assignees: [ADA, null], any: [{ assignees: [ADA] }] };
    expect(filterIn(written(beside))).toEqual(beside);
  });

  test('more sets than a view keeps are not read: a few of them would hide what the others keep', () => {
    const six = ['none', 'low', 'medium', 'high', 'urgent'].map((each) => `priority=${each}`);
    expect(filterIn(orOf(six.join('|'))).any).toHaveLength(5);
    expect(filterIn(orOf([...six, 'assignee=none'].join('|')))).toEqual({});
  });
});

describe('“or” sets over a saved view', () => {
  test('left out of the address they are the view’s own; an empty `or=` clears them', () => {
    const base = over(SETS);
    expect(stateIn('?view=x', base)).toEqual(base);
    expect(stateIn('?view=x&or=', base).filter).toEqual({});
    expect(addressOf(base, over({})).or).toBe('');
    expect(isModified(base, over(SETS))).toBe(false);
    expect(isModified(base, over({ any: SETS.any?.toReversed() ?? [] }))).toBe(true);
  });
});

describe('a filter with sets read against what the project holds now', () => {
  const KNOWN: KnownValues = {
    statuses: new Set([STATUS]),
    types: new Set([TYPE]),
    people: new Set([ADA]),
    labels: new Set([LABEL]),
  };

  test('a value the project lost is taken out of its set, and said', () => {
    expect(
      knownFilter({ any: [{ statuses: [STATUS, GONE_STATUS] }, { priorities: ['high'] }] }, KNOWN),
    ).toEqual({
      filter: { any: [{ statuses: [STATUS] }, { priorities: ['high'] }] },
      dropped: true,
    });
  });

  test('a set with nothing left falls out of the “or”; the one that stays is the filter’s own', () => {
    expect(
      knownFilter(
        {
          hideFinished: true,
          start: { kind: 'none' },
          any: [{ labels: [GONE] }, { priorities: ['high'] }],
        },
        KNOWN,
      ),
    ).toEqual({
      filter: { hideFinished: true, start: { kind: 'none' }, priorities: ['high'] },
      dropped: true,
    });
  });

  test('no label is never lost, and who made an item is not judged: their items stay when they have left', () => {
    const filter: ItemFilter = { labels: [LABEL, null], makers: [GONE] };
    expect(knownFilter(filter, KNOWN)).toEqual({ filter, dropped: false });
    expect(knownFilter(filter, KNOWN).filter).toBe(filter);
    expect(knownFilter({ ...filter, statuses: [GONE_STATUS] }, KNOWN).filter).toEqual(filter);
  });

  const FIELDS: readonly ProjectField[] = [{ id: REVIEW, name: 'Gözden geçirme', kind: 'date' }];

  test('a set on a field since deleted falls out without a word', () => {
    const gone = { fields: [{ field: GONE, ticked: true }] };
    const past = { fields: [{ field: REVIEW, dates: ['past' as const] }] };
    expect(
      knownFields(over({ any: [gone, past, { priorities: ['high'] }] }), FIELDS).filter,
    ).toEqual({ any: [past, { priorities: ['high'] }] });
    expect(knownFields(over({ any: [gone, { priorities: ['high'] }] }), FIELDS).filter).toEqual({
      priorities: ['high'],
    });
    expect(knownFields(over({ any: [gone, gone] }), FIELDS).filter).toEqual({});
    const whole = over({ any: [past, { priorities: ['high'] }] });
    expect(knownFields(whole, FIELDS)).toBe(whole);
  });
});
