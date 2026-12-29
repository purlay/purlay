import { describe, expect, test } from 'bun:test';
import {
  IDEA_ENVIRONMENT_MAX,
  IDEA_NOTE_MAX,
  IDEA_STEP_MAX,
  IDEA_STEPS_MAX,
  IDEA_TITLE_MAX,
} from '@purlay/types';
import { aDecidedIdea, anIdea } from '../testing/idea-world';
import {
  EMPTY_DRAFT,
  captureDraftOf,
  captureRequest,
  updateRequest,
  completeScore,
  draftProblem,
  firstLine,
  groupsOf,
  ideasSearch,
  isReturned,
  neighbourOf,
  onTab,
  readIdeasAddress,
  rowOrder,
  scoreValueOf,
  stepFrom,
  stepOfDigit,
  stepsProblem,
  titleProblem,
  traceOf,
  withStep,
} from './ideas-model';

const ID = '0190a000-0000-7000-8000-000000000042';

describe('the address', () => {
  test('the plain place is Bekleyen by score, unfiltered, nothing open', () => {
    expect(readIdeasAddress('')).toEqual({
      tab: 'awaiting',
      sort: 'score',
      kind: null,
      source: null,
      ideaId: null,
      capture: false,
      review: false,
      convert: false,
    });
    expect(ideasSearch(readIdeasAddress(''))).toBe('');
  });

  test('reads back what it writes, and leaves defaults out', () => {
    const address = {
      tab: 'decided' as const,
      sort: 'votes' as const,
      kind: 'bug' as const,
      source: 'chat' as const,
      ideaId: ID,
      capture: true,
      review: false,
      convert: true,
    };
    expect(readIdeasAddress(ideasSearch(address))).toEqual(address);
    expect(
      ideasSearch({
        ...address,
        sort: 'newest',
        kind: null,
        source: null,
        capture: false,
        convert: false,
      }),
    ).toBe(`?tab=decided&idea=${ID}`);
  });

  test('the convert dialog is the open idea’s, never one of no idea', () => {
    expect(readIdeasAddress(`?idea=${ID}&convert=work`).convert).toBe(true);
    expect(readIdeasAddress('?convert=work').convert).toBe(false);
    expect(readIdeasAddress(`?idea=${ID}&convert=1`).convert).toBe(false);
    expect(ideasSearch({ ...readIdeasAddress(''), convert: true })).toBe('');
  });

  test('refuses what is not a choice or an id, as the default', () => {
    const read = readIdeasAddress(
      '?tab=triage&sort=rice&kind=task&source=fax&idea=F-12&new=item&review=yes',
    );
    expect(read).toEqual(readIdeasAddress(''));
  });

  test('Fikirden ürüne is a tab of its own, newest first, with no filters and no other order', () => {
    expect(readIdeasAddress(`?tab=lifecycle&idea=${ID}`)).toEqual({
      ...readIdeasAddress(''),
      tab: 'lifecycle',
      sort: 'newest',
      ideaId: ID,
    });
    // Its road is every idea: a filter or an order a link carries over is not read into it.
    expect(readIdeasAddress('?tab=lifecycle&kind=bug&source=chat&sort=votes')).toEqual({
      ...readIdeasAddress(''),
      tab: 'lifecycle',
      sort: 'newest',
    });
    const filtered = readIdeasAddress('?kind=bug');
    expect(ideasSearch(onTab(filtered, 'lifecycle'))).toBe('?tab=lifecycle');
  });

  test('the review session is on the address, over the tab it was opened from', () => {
    const reviewing = readIdeasAddress('?tab=decided&review=1');
    expect(reviewing).toMatchObject({ tab: 'decided', review: true });
    expect(ideasSearch(reviewing)).toBe('?tab=decided&review=1');
  });

  test('a notice’s id in capitals is the same idea', () => {
    expect(readIdeasAddress(`?idea=${ID.toUpperCase()}`).ideaId).toBe(ID);
  });

  test('another tab takes its own order, keeps the filters and closes the idea', () => {
    const here = readIdeasAddress(`?kind=bug&idea=${ID}&new=idea&convert=work`);
    expect(onTab(here, 'decided')).toEqual({
      ...here,
      tab: 'decided',
      sort: 'newest',
      ideaId: null,
      capture: false,
      review: false,
      convert: false,
    });
  });
});

describe('groups and the order of rows', () => {
  const fresh = anIdea({ state: { status: 'new' } });
  const weighed = anIdea({ state: { status: 'evaluating' } });
  const done = aDecidedIdea('do');
  const later = aDecidedIdea('later');
  const no = aDecidedIdea('no');
  const all = [weighed, no, fresh, later, done];

  test('Bekleyen is New then Evaluating, each in the server’s order', () => {
    const second = anIdea();
    expect(groupsOf('awaiting', [weighed, fresh, second])).toEqual([
      { id: 'new', ideas: [fresh, second] },
      { id: 'evaluating', ideas: [weighed] },
    ]);
  });

  test('Kararlar is Yap, Sonra, Hayır; an empty group is not drawn', () => {
    expect(groupsOf('decided', all).map((group) => group.id)).toEqual(['do', 'later', 'no']);
    expect(groupsOf('decided', [no]).map((group) => group.id)).toEqual(['no']);
    expect(groupsOf('awaiting', [done])).toEqual([]);
  });

  test('a merged idea stands in no group', () => {
    const merged = anIdea({ state: { status: 'merged', mergedIntoId: fresh.id } });
    expect(groupsOf('awaiting', [merged])).toEqual([]);
  });

  test('steps walk the rows as drawn; the focus after a decision goes on, else back, else nowhere', () => {
    const order = rowOrder(groupsOf('awaiting', [weighed, fresh]));
    expect(order).toEqual([fresh.id, weighed.id]);
    expect(stepFrom(order, fresh.id, 1)).toBe(weighed.id);
    expect(stepFrom(order, fresh.id, -1)).toBeNull();
    expect(stepFrom(order, 'elsewhere', 1)).toBeNull();
    expect(neighbourOf(order, fresh.id)).toBe(weighed.id);
    expect(neighbourOf(order, weighed.id)).toBe(fresh.id);
    expect(neighbourOf([fresh.id], fresh.id)).toBeNull();
  });
});

describe('the trace', () => {
  test('a new idea stands on its first step', () => {
    expect(traceOf(anIdea())).toEqual({
      stage: 'new',
      at: 0,
      marks: ['current', 'future', 'future', 'future', 'future', 'future'],
      tone: 'plain',
    });
  });

  test('a Sonra and a Hayır stand on Decided, amber and red', () => {
    expect(traceOf(aDecidedIdea('later'))).toMatchObject({
      stage: 'stopped',
      at: 2,
      tone: 'later',
    });
    expect(traceOf(aDecidedIdea('no'))).toMatchObject({ stage: 'stopped', at: 2, tone: 'no' });
  });

  test('a Yap walks its work: planned, under way, shipped in green', () => {
    const item = '0190a000-0000-7000-8000-0000000000aa';
    const planned = aDecidedIdea('do', {
      works: [{ itemId: item, state: 'open', started: false, finishedAt: null }],
    });
    expect(traceOf(planned)).toMatchObject({ stage: 'planned', at: 3, tone: 'plain' });
    const going = aDecidedIdea('do', {
      works: [{ itemId: item, state: 'open', started: true, finishedAt: null }],
    });
    expect(traceOf(going).at).toBe(4);
    const shipped = aDecidedIdea('do', {
      works: [
        { itemId: item, state: 'done', started: true, finishedAt: '2026-12-20T09:00:00.000Z' },
      ],
      milestones: ['done'],
    });
    expect(traceOf(shipped)).toMatchObject({
      stage: 'shipped',
      at: 5,
      tone: 'shipped',
      marks: ['passed', 'passed', 'passed', 'passed', 'passed', 'current'],
    });
  });
});

describe('marks of a row', () => {
  test('returned from Sonra while it awaits, not once decided again', () => {
    const at = '2027-01-19T06:00:00.000Z';
    expect(isReturned(anIdea({ state: { status: 'evaluating' }, returnedAt: at }))).toBe(true);
    expect(isReturned(anIdea({ state: { status: 'evaluating' } }))).toBe(false);
    expect(isReturned(aDecidedIdea('do', { returnedAt: at }))).toBe(false);
  });

  test('a reason’s first line, trimmed', () => {
    expect(firstLine('  Önce arama.\nSonra filtre.')).toBe('Önce arama.');
    expect(firstLine('Tek satır')).toBe('Tek satır');
  });
});

describe('the score', () => {
  test('a digit names a step: 1–3 Impact, 4–6 Effort, 7–9 Confidence', () => {
    expect(stepOfDigit('1')).toEqual({ axis: 'impact', level: 1 });
    expect(stepOfDigit('3')).toEqual({ axis: 'impact', level: 3 });
    expect(stepOfDigit('5')).toEqual({ axis: 'effort', level: 2 });
    expect(stepOfDigit('9')).toEqual({ axis: 'confidence', level: 3 });
    for (const other of ['0', 'a', '10', '']) expect(stepOfDigit(other)).toBeNull();
  });

  test('it is sent only whole', () => {
    const partial = withStep(withStep({}, 'impact', 3), 'effort', 1);
    expect(completeScore(partial)).toBeNull();
    expect(completeScore(withStep(partial, 'confidence', 2))).toEqual({
      impact: 3,
      effort: 1,
      confidence: 2,
    });
  });

  test('its value is Impact x Confidence / Effort, or none', () => {
    expect(scoreValueOf(anIdea())).toBeNull();
    const score = {
      impact: 3,
      effort: 1,
      confidence: 3,
      scoredBy: null,
      scoredAt: '2026-12-19T10:00:00.000Z',
    } as const;
    expect(scoreValueOf(anIdea({ score }))).toBe(9);
  });
});

describe('capture', () => {
  test('a title is required and counted in characters', () => {
    expect(titleProblem('   ')).toBe('missing');
    expect(titleProblem('ı'.repeat(IDEA_TITLE_MAX))).toBeNull();
    // An emoji is one character to the table, two UTF-16 units to JavaScript.
    expect(titleProblem('🐞'.repeat(IDEA_TITLE_MAX))).toBeNull();
    expect(titleProblem('a'.repeat(IDEA_TITLE_MAX + 1))).toBe('long');
  });

  test('an idea sends its title and note, trimmed, and nothing empty', () => {
    expect(
      captureRequest({ ...EMPTY_DRAFT, title: '  İçerik ara  ', note: ' ' }, ID, 'web'),
    ).toEqual({
      id: ID,
      title: 'İçerik ara',
      source: 'web',
      detail: { kind: 'idea' },
    });
    expect(captureRequest(EMPTY_DRAFT, ID, 'web')).toBeNull();
  });

  test('a bug sends its severity, environment and steps a line each', () => {
    const steps = [
      'Aç',
      '',
      ' Yaz ',
      ...Array.from({ length: IDEA_STEPS_MAX - 2 }, () => 'Bekle'),
    ].join('\n');
    const sent = captureRequest(
      {
        ...EMPTY_DRAFT,
        kind: 'bug',
        title: 'Çöküyor',
        severity: 'high',
        environment: 'Safari 18',
        steps,
      },
      ID,
      'phone',
    );
    expect(sent?.source).toBe('phone');
    expect(sent?.detail).toMatchObject({ kind: 'bug', severity: 'high', environment: 'Safari 18' });
    const sentSteps = sent?.detail.kind === 'bug' ? sent.detail.steps : undefined;
    expect(sentSteps?.slice(0, 2)).toEqual(['Aç', 'Yaz']);
    expect(sentSteps).toHaveLength(IDEA_STEPS_MAX);
  });

  test('a field the server would refuse is said, never cut short: too many steps, a long step, note or environment', () => {
    const bug = { ...EMPTY_DRAFT, kind: 'bug' as const, title: 'Çöküyor' };
    const many = Array.from({ length: IDEA_STEPS_MAX + 1 }, () => 'Bekle').join('\n');
    expect(stepsProblem(many)).toBe('many');
    expect(draftProblem({ ...bug, steps: many })).toBe('steps');
    expect(captureRequest({ ...bug, steps: many }, ID, 'web')).toBeNull();
    // Counted in characters: a step of emoji at the limit is not long.
    expect(stepsProblem('🐞'.repeat(IDEA_STEP_MAX))).toBeNull();
    expect(stepsProblem(`Aç\n${'a'.repeat(IDEA_STEP_MAX + 1)}`)).toBe('long');
    expect(draftProblem({ ...bug, environment: 'x'.repeat(IDEA_ENVIRONMENT_MAX + 1) })).toBe(
      'environment',
    );
    expect(draftProblem({ ...bug, note: 'x'.repeat(IDEA_NOTE_MAX + 1) })).toBe('note');
    // An idea carries no bug's fields, so what is left in them never stops it.
    expect(draftProblem({ ...bug, kind: 'idea', steps: many })).toBeNull();
  });

  test('a bug’s fields are not an idea’s', () => {
    const sent = captureRequest(
      { ...EMPTY_DRAFT, kind: 'idea', title: 'Fikir', severity: 'high', steps: 'Aç' },
      ID,
      'web',
    );
    expect(sent?.detail).toEqual({ kind: 'idea' });
  });
});

describe('an idea edited in the capture dialog (Düzenle)', () => {
  test('is drawn with its fields as they would have been typed', () => {
    const bug = anIdea({
      title: 'Grafik okunmuyor',
      note: 'Koyu temada',
      detail: {
        kind: 'bug',
        severity: 'high',
        environment: 'Safari 18',
        steps: ['Aç', 'Bak'],
        expected: null,
        actual: null,
      },
    });
    expect(captureDraftOf(bug)).toEqual({
      kind: 'bug',
      title: 'Grafik okunmuyor',
      note: 'Koyu temada',
      severity: 'high',
      environment: 'Safari 18',
      steps: 'Aç\nBak',
    });
    expect(captureDraftOf(anIdea({ title: 'Bir fikir' }))).toEqual({
      ...EMPTY_DRAFT,
      title: 'Bir fikir',
    });
  });

  test('is sent whole: a cleared note is null, and a bug keeps the outcomes the dialog does not draw', () => {
    const bug = anIdea({
      detail: {
        kind: 'bug',
        severity: null,
        environment: null,
        steps: null,
        expected: 'Okunur',
        actual: 'Okunmaz',
      },
    });
    const draft = captureDraftOf(bug);
    expect(updateRequest({ ...draft, environment: 'Safari' }, bug, ['environment'])).toEqual({
      detail: { kind: 'bug', environment: 'Safari', expected: 'Okunur', actual: 'Okunmaz' },
    });
    expect(updateRequest({ ...draft, kind: 'idea' }, bug, ['kind'])).toEqual({
      detail: { kind: 'idea' },
    });
  });

  test('holds only what the person changed, a note emptied as none', () => {
    const idea = anIdea({ note: 'Eski' });
    const draft = { ...captureDraftOf(idea), title: '  Yeni  ', note: ' ' };
    expect(updateRequest(draft, idea, ['title'])).toEqual({ title: 'Yeni' });
    expect(updateRequest(draft, idea, ['note'])).toEqual({ note: null });
  });

  test('is not sent while a field cannot be saved', () => {
    const idea = anIdea();
    expect(updateRequest({ ...captureDraftOf(idea), title: '  ' }, idea, ['title'])).toBeNull();
  });
});
