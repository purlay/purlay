import { describe, expect, test } from 'bun:test';
import { filterAddress, filterIn, knownFilter, type KnownValues } from './more-filters';

const STATUS = '0199155c-8100-7b7f-8c11-2a4d3f9e1b01';
const GONE_STATUS = '0199155c-8100-7b7f-8c11-2a4d3f9e1b02';
const TYPE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b03';
const ADA = '0199155c-8100-7b7f-8c11-2a4d3f9e1b04';
const LABEL = '0199155c-8100-7b7f-8c11-2a4d3f9e1b05';
const GONE_LABEL = '0199155c-8100-7b7f-8c11-2a4d3f9e1b06';

const KNOWN: KnownValues = {
  statuses: new Set([STATUS]),
  types: new Set([TYPE]),
  people: new Set([ADA]),
  labels: new Set([LABEL]),
};

describe('More filters in the address (design §6.34)', () => {
  test('nothing asked is no filter', () => {
    expect(filterIn('')).toEqual({});
    expect(filterIn('?view=board&sort=due')).toEqual({});
  });

  test('every clause read from the address, and written back the same', () => {
    const search = `?status=${STATUS},${GONE_STATUS}&assignee=${ADA},none&priority=urgent,high&type=${TYPE}&label=${LABEL},${GONE_LABEL}&due=between:2026-12-01..2026-12-20&done=hide&blocked=1`;
    const filter = filterIn(search);
    expect(filter).toEqual({
      statuses: [STATUS, GONE_STATUS],
      assignees: [ADA, null],
      priorities: ['urgent', 'high'],
      types: [TYPE],
      labels: [LABEL, GONE_LABEL],
      due: { kind: 'between', from: '2026-12-01', to: '2026-12-20' },
      hideFinished: true,
      blocked: true,
    });
    const written = filterAddress(filter);
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(written))
      if (value !== null) params.set(name, value);
    expect(filterIn(`?${params.toString()}`)).toEqual(filter);
  });

  test('due before a day, and with none', () => {
    expect(filterIn('?due=before:2026-12-10').due).toEqual({ kind: 'before', day: '2026-12-10' });
    expect(filterIn('?due=none').due).toEqual({ kind: 'none' });
  });

  test('what is not a value of its clause is not read: a day that does not exist, a priority there is not, a range back to front', () => {
    expect(filterIn('?due=before:2026-02-30')).toEqual({});
    expect(filterIn('?due=between:2026-12-20..2026-12-01')).toEqual({});
    expect(filterIn('?priority=critical,high')).toEqual({ priorities: ['high'] });
    expect(filterIn('?done=show')).toEqual({});
    expect(filterIn('?status=not-an-id')).toEqual({});
    // A label has no "none": an item wearing no label is found by not filtering on labels.
    expect(filterIn('?label=none')).toEqual({});
  });

  test('an empty filter clears every parameter it owns', () => {
    expect(filterAddress({})).toEqual({
      status: null,
      assignee: null,
      priority: null,
      type: null,
      label: null,
      due: null,
      done: null,
      blocked: null,
      field: null,
    });
  });

  test('a status, a type or a person the project no longer has is dropped, and said', () => {
    const whole = filterIn(`?status=${STATUS}&assignee=${ADA},none&type=${TYPE}`);
    expect(knownFilter(whole, KNOWN)).toEqual({ filter: whole, dropped: false });
    const partly = knownFilter(filterIn(`?status=${STATUS},${GONE_STATUS}`), KNOWN);
    expect(partly).toEqual({ filter: { statuses: [STATUS] }, dropped: true });
    const gone = knownFilter(filterIn(`?status=${GONE_STATUS}&type=${TYPE}`), KNOWN);
    expect(gone).toEqual({ filter: { types: [TYPE] }, dropped: true });
    const nobody = knownFilter(filterIn('?assignee=0199155c-8100-7b7f-8c11-2a4d3f9e1b99'), KNOWN);
    expect(nobody).toEqual({ filter: {}, dropped: true });
    const label = knownFilter(filterIn(`?label=${LABEL},${GONE_LABEL}&priority=high`), KNOWN);
    expect(label).toEqual({ filter: { priorities: ['high'], labels: [LABEL] }, dropped: true });
  });

  test('the people and the labels are not judged before they are read', () => {
    const asked = filterIn('?assignee=0199155c-8100-7b7f-8c11-2a4d3f9e1b99');
    expect(knownFilter(asked, { ...KNOWN, people: null })).toEqual({
      filter: asked,
      dropped: false,
    });
    const labelled = filterIn(`?label=${GONE_LABEL}`);
    expect(knownFilter(labelled, { ...KNOWN, labels: null })).toEqual({
      filter: labelled,
      dropped: false,
    });
  });
});
