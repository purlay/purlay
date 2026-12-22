import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import {
  AddIdeaNoteRequest,
  CaptureIdeaRequest,
  DecideIdeaRequest,
  IDEA_STEPS_MAX,
  IDEA_TITLE_MAX,
  Idea,
  IdeaQuery,
  IdeaState,
  REVISIT_INS,
  ScoreIdeaRequest,
  UpdateIdeaRequest,
  canDecideIdeas,
  ideaAwaitsRelease,
  ideaKey,
  ideaScore,
  ideaStage,
  parseIdeaKey,
  revisitDay,
  type IdeaDecision,
  type IdeaLevel,
  type IdeaWork,
} from './ideas';
import type { WorkItemState } from './projects';

const ID = '0199155c-8100-7b7f-8c11-2a4d3f9e1b80';
const OTHER_ID = '0199155c-8100-7b7f-8c11-2a4d3f9e1b81';
const AT = '2026-12-20T10:00:00.000Z';
const LEVELS: readonly IdeaLevel[] = [1, 2, 3];

describe('an idea’s key', () => {
  test.each([
    [1, 'F-1'],
    [59, 'F-59'],
    [999_999_999, 'F-999999999'],
  ])('number %p is %p and reads back', (number, key) => {
    expect(ideaKey(number)).toBe(key);
    expect(parseIdeaKey(key)).toBe(number);
  });

  test.each([0, -1, 1.5, 1_000_000_000, 1e21, Number.NaN, Number.POSITIVE_INFINITY])(
    'no key is made of %p',
    (number) => {
      expect(() => ideaKey(number)).toThrow(RangeError);
    },
  );

  test.each([
    'F-0',
    'F-01',
    'f-9',
    'F-',
    'F9',
    'P-9',
    ' F-9',
    'F-9 ',
    'F-1000000000',
    'F--9',
    'F-9a',
    '',
  ])('%p is no key', (text) => {
    expect(parseIdeaKey(text)).toBeNull();
  });
});

describe('the score', () => {
  test('is Impact times Confidence over Effort, to one decimal', () => {
    expect(ideaScore(3, 1, 3)).toBe(9);
    expect(ideaScore(1, 3, 1)).toBe(0.3);
    expect(ideaScore(2, 2, 2)).toBe(2);
    expect(ideaScore(3, 2, 3)).toBe(4.5);
    expect(ideaScore(2, 3, 2)).toBe(1.3);
    expect(ideaScore(2, 3, 1)).toBe(0.7);
  });

  test('stays between 0.3 and 9 and reads differently wherever the exact score does', () => {
    const exactByShown = new Map<number, number>();
    for (const impact of LEVELS)
      for (const effort of LEVELS)
        for (const confidence of LEVELS) {
          const shown = ideaScore(impact, effort, confidence);
          expect(shown).toBeGreaterThanOrEqual(0.3);
          expect(shown).toBeLessThanOrEqual(9);
          const exact = (impact * confidence) / effort;
          expect(exactByShown.get(shown) ?? exact).toBeCloseTo(exact, 9);
          exactByShown.set(shown, exact);
        }
  });
});

describe('who may decide', () => {
  test('owners and admins do, members do not', () => {
    expect(canDecideIdeas('owner')).toBe(true);
    expect(canDecideIdeas('admin')).toBe(true);
    expect(canDecideIdeas('member')).toBe(false);
  });
});

const decision = (value: 'do' | 'later' | 'no'): IdeaDecision => {
  const base = { eventId: ID, decidedBy: ID, decidedAt: AT };
  if (value === 'later') return { value, reason: 'Not now', revisitOn: '2027-01-20', ...base };
  if (value === 'no') return { value, reason: 'Out of scope', ...base };
  return { value, reason: null, ...base };
};
const decided = (value: 'do' | 'later' | 'no'): { state: IdeaState } => ({
  state: { status: 'decided', decision: decision(value) },
});
const work = (state: WorkItemState, started: boolean): Pick<IdeaWork, 'state' | 'started'> => ({
  state,
  started,
});

describe('the stage an idea shows', () => {
  test('is what is stored until it is decided, and merged when merged', () => {
    expect(ideaStage({ state: { status: 'new' } }, [], [])).toBe('new');
    expect(ideaStage({ state: { status: 'evaluating' } }, [], [])).toBe('evaluating');
    expect(
      ideaStage({ state: { status: 'merged', mergedIntoId: ID } }, [work('done', true)], []),
    ).toBe('merged');
  });

  test('is stopped for a Sonra and a Hayır, whatever work they had', () => {
    expect(ideaStage(decided('later'), [], [])).toBe('stopped');
    expect(ideaStage(decided('no'), [], [])).toBe('stopped');
    expect(ideaStage(decided('no'), [work('open', true)], [])).toBe('stopped');
    expect(ideaStage(decided('later'), [work('done', true)], ['done'])).toBe('stopped');
  });

  test('is decided for a Yap with no work yet', () => {
    expect(ideaStage(decided('do'), [], [])).toBe('decided');
    expect(ideaStage(decided('do'), [], ['open'])).toBe('decided');
  });

  test('is planned while no work is under way, progress once some is', () => {
    expect(ideaStage(decided('do'), [work('open', false)], [])).toBe('planned');
    expect(ideaStage(decided('do'), [work('open', false), work('open', false)], ['open'])).toBe(
      'planned',
    );
    expect(ideaStage(decided('do'), [work('open', true), work('open', false)], [])).toBe(
      'progress',
    );
    expect(ideaStage(decided('do'), [work('done', true), work('open', false)], [])).toBe(
      'progress',
    );
  });

  test('is shipped when all work is done and every milestone above it is, or there is none', () => {
    expect(ideaStage(decided('do'), [work('done', true)], [])).toBe('shipped');
    expect(
      ideaStage(decided('do'), [work('done', true), work('done', true)], ['done', 'done']),
    ).toBe('shipped');
  });

  test('is still progress when the work is done and a milestone above it is not', () => {
    const done = [work('done', true), work('done', true)];
    expect(ideaStage(decided('do'), done, ['done', 'open'])).toBe('progress');
    expect(ideaAwaitsRelease(done, ['done', 'open'])).toBe(true);
  });

  test('awaits a release only with work, all of it done, and a milestone open', () => {
    expect(ideaAwaitsRelease([], ['open'])).toBe(false);
    expect(ideaAwaitsRelease([work('done', true)], [])).toBe(false);
    expect(ideaAwaitsRelease([work('done', true)], ['done'])).toBe(false);
    expect(ideaAwaitsRelease([work('done', true), work('open', true)], ['open'])).toBe(false);
    expect(ideaAwaitsRelease([work('done', true)], ['open'])).toBe(true);
  });
});

describe('the day a Sonra returns', () => {
  const istanbul = 'Europe/Istanbul';

  test('is two weeks, one month or three months on, by the calendar', () => {
    expect(revisitDay('2026-12-20T10:00:00Z', istanbul, '2w')).toBe('2027-01-03');
    expect(revisitDay('2026-12-20T10:00:00Z', istanbul, '1m')).toBe('2027-01-20');
    expect(revisitDay('2026-12-20T10:00:00Z', istanbul, '3m')).toBe('2027-03-20');
  });

  test('keeps the last day of a shorter month: 31 January and a month is the end of February', () => {
    expect(revisitDay('2027-01-31T09:00:00Z', istanbul, '1m')).toBe('2027-02-28');
    expect(revisitDay('2028-01-31T09:00:00Z', istanbul, '1m')).toBe('2028-02-29');
    expect(revisitDay('2026-11-30T09:00:00Z', istanbul, '3m')).toBe('2027-02-28');
    expect(revisitDay('2026-08-31T09:00:00Z', istanbul, '3m')).toBe('2026-11-30');
  });

  test('crosses a year, and a leap day', () => {
    expect(revisitDay('2026-11-30T09:00:00Z', istanbul, '1m')).toBe('2026-12-30');
    expect(revisitDay('2026-12-31T09:00:00Z', istanbul, '1m')).toBe('2027-01-31');
    expect(revisitDay('2028-02-15T09:00:00Z', istanbul, '2w')).toBe('2028-02-29');
  });

  test('counts the workspace’s day, not UTC’s: the same instant is two days in two zones', () => {
    const instant = '2026-12-20T22:30:00Z';
    expect(revisitDay(instant, 'Europe/Istanbul', '2w')).toBe('2027-01-04');
    expect(revisitDay(instant, 'America/Los_Angeles', '2w')).toBe('2027-01-03');
    expect(revisitDay(instant, 'Pacific/Auckland', '2w')).toBe('2027-01-04');
  });

  test('is not moved by the clocks changing in between', () => {
    // New York's clocks go forward on 8 March 2026: two weeks from the 22nd of February reach that very day.
    expect(revisitDay('2026-02-22T23:30:00-05:00', 'America/New_York', '2w')).toBe('2026-03-08');
    // 22:00 on 7 March in New York is already 8 March in UTC; the workspace's day is the 7th.
    expect(revisitDay('2026-03-08T03:00:00Z', 'America/New_York', '1m')).toBe('2026-04-07');
    // Auckland's clocks go back on 5 April 2026.
    expect(revisitDay('2026-03-22T12:00:00Z', 'Pacific/Auckland', '2w')).toBe('2026-04-06');
  });

  test('takes a Date and a time as well as a string', () => {
    expect(revisitDay(new Date('2026-12-20T10:00:00Z'), istanbul, '1m')).toBe('2027-01-20');
    expect(revisitDay(Date.parse('2026-12-20T10:00:00Z'), istanbul, '1m')).toBe('2027-01-20');
  });

  test('has an entry for every wait a person may choose', () => {
    for (const revisitIn of REVISIT_INS)
      expect(revisitDay(AT, istanbul, revisitIn)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('a decision as it is sent', () => {
  const sent = (decisionRequest: object): boolean =>
    Value.Check(DecideIdeaRequest, { basedOn: null, ...decisionRequest });

  test('a Yap needs no reason, a Sonra and a Hayır need one', () => {
    expect(sent({ value: 'do' })).toBe(true);
    expect(sent({ value: 'do', reason: 'Yes' })).toBe(true);
    expect(sent({ value: 'later', reason: 'Not now', revisitIn: '1m' })).toBe(true);
    expect(sent({ value: 'no', reason: 'Out of scope' })).toBe(true);
    expect(sent({ value: 'later', revisitIn: '1m' })).toBe(false);
    expect(sent({ value: 'no' })).toBe(false);
    expect(sent({ value: 'no', reason: '' })).toBe(false);
  });

  test('a Sonra says when it returns, from the three waits and never without one', () => {
    for (const revisitIn of REVISIT_INS)
      expect(sent({ value: 'later', reason: 'Not now', revisitIn })).toBe(true);
    expect(sent({ value: 'later', reason: 'Not now' })).toBe(false);
    expect(sent({ value: 'later', reason: 'Not now', revisitIn: null })).toBe(false);
    expect(sent({ value: 'later', reason: 'Not now', revisitIn: '1w' })).toBe(false);
  });

  test('only a Sonra has a wait', () => {
    expect(sent({ value: 'do', revisitIn: '1m' })).toBe(false);
    expect(sent({ value: 'no', reason: 'No', revisitIn: '1m' })).toBe(false);
  });

  test('names what it was based on, a decision seen or none, and nothing else', () => {
    expect(Value.Check(DecideIdeaRequest, { value: 'do' })).toBe(false);
    expect(Value.Check(DecideIdeaRequest, { value: 'do', basedOn: ID })).toBe(true);
    expect(Value.Check(DecideIdeaRequest, { value: 'do', basedOn: 'latest' })).toBe(false);
    expect(sent({ value: 'maybe' })).toBe(false);
    expect(sent({ value: 'do', decidedBy: ID })).toBe(false);
  });

  test('a reason is counted in characters, Turkish ones as one', () => {
    expect(sent({ value: 'no', reason: 'ş'.repeat(500) })).toBe(true);
    expect(sent({ value: 'no', reason: 'ş'.repeat(501) })).toBe(false);
  });

  test('a stored Sonra has its day and its reason, and a stored Hayır its reason', () => {
    const stored = (value: object): boolean =>
      Value.Check(IdeaState, { status: 'decided', decision: value });
    expect(stored(decision('later'))).toBe(true);
    expect(stored(decision('no'))).toBe(true);
    expect(stored(decision('do'))).toBe(true);
    const undated = {
      value: 'later',
      reason: 'Not now',
      eventId: ID,
      decidedBy: ID,
      decidedAt: AT,
    };
    expect(stored(undated)).toBe(false);
    expect(stored({ ...decision('later'), revisitOn: '2027-02-30' })).toBe(false);
    expect(stored({ ...decision('no'), reason: null })).toBe(false);
    expect(stored({ ...decision('later'), reason: null })).toBe(false);
    expect(stored({ ...decision('do'), revisitOn: '2027-01-20' })).toBe(false);
  });
});

describe('where an idea stands as stored', () => {
  test('a decision belongs to a decided idea and a merge target to a merged one', () => {
    expect(Value.Check(IdeaState, { status: 'new' })).toBe(true);
    expect(Value.Check(IdeaState, { status: 'evaluating' })).toBe(true);
    expect(Value.Check(IdeaState, { status: 'decided', decision: decision('do') })).toBe(true);
    expect(Value.Check(IdeaState, { status: 'merged', mergedIntoId: ID })).toBe(true);
    expect(Value.Check(IdeaState, { status: 'decided' })).toBe(false);
    expect(Value.Check(IdeaState, { status: 'merged' })).toBe(false);
    expect(Value.Check(IdeaState, { status: 'new', decision: decision('do') })).toBe(false);
    expect(Value.Check(IdeaState, { status: 'evaluating', mergedIntoId: ID })).toBe(false);
  });
});

describe('capturing an idea', () => {
  const idea = { id: ID, title: 'Dark mode for the printer view', detail: { kind: 'idea' } };

  test('needs an id, a title, what it is and where it came from', () => {
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'web' })).toBe(true);
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'phone', note: 'Why' })).toBe(true);
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'web', id: undefined })).toBe(false);
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'web', id: 'f-1' })).toBe(false);
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'web', title: '' })).toBe(false);
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'fax' })).toBe(false);
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'web', number: 5 })).toBe(false);
  });

  test('names the message when and only when it came from chat', () => {
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'chat', messageId: ID })).toBe(true);
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'chat' })).toBe(false);
    expect(Value.Check(CaptureIdeaRequest, { ...idea, source: 'web', messageId: ID })).toBe(false);
  });

  test('gives a bug its fields and an idea none', () => {
    const bug = {
      id: ID,
      title: 'The printer view crashes',
      source: 'web',
      detail: {
        kind: 'bug',
        severity: 'high',
        environment: 'Safari 19, macOS 27',
        steps: ['Open the printer view', 'Press print'],
        expected: 'A page prints',
        actual: 'The tab closes',
      },
    };
    expect(Value.Check(CaptureIdeaRequest, bug)).toBe(true);
    expect(Value.Check(CaptureIdeaRequest, { ...bug, detail: { kind: 'bug' } })).toBe(true);
    expect(
      Value.Check(CaptureIdeaRequest, { ...bug, detail: { kind: 'idea', severity: 'high' } }),
    ).toBe(false);
    expect(
      Value.Check(CaptureIdeaRequest, { ...bug, detail: { ...bug.detail, severity: 'urgent' } }),
    ).toBe(false);
    expect(
      Value.Check(CaptureIdeaRequest, { ...bug, detail: { ...bug.detail, severity: null } }),
    ).toBe(false);
  });

  test('bounds a bug’s steps in number', () => {
    const withSteps = (count: number): boolean =>
      Value.Check(CaptureIdeaRequest, {
        id: ID,
        title: 'Bug',
        source: 'web',
        detail: {
          kind: 'bug',
          steps: Array.from({ length: count }, (_, at) => `Step ${String(at)}`),
        },
      });
    expect(withSteps(IDEA_STEPS_MAX)).toBe(true);
    expect(withSteps(IDEA_STEPS_MAX + 1)).toBe(false);
    expect(withSteps(0)).toBe(false);
  });

  test('counts a title in characters: 200 Turkish letters of two bytes each are allowed, 201 are not', () => {
    const titled = (title: string): boolean =>
      Value.Check(CaptureIdeaRequest, { ...idea, title, source: 'web' });
    expect(new TextEncoder().encode('ş'.repeat(IDEA_TITLE_MAX)).length).toBe(IDEA_TITLE_MAX * 2);
    expect(titled('ş'.repeat(IDEA_TITLE_MAX))).toBe(true);
    expect(titled('ş'.repeat(IDEA_TITLE_MAX + 1))).toBe(false);
    expect(titled('İstanbul’da ığrı çöğüş şablonu')).toBe(true);
  });

  test('refuses a title that is not one line', () => {
    const titled = (title: string): boolean =>
      Value.Check(CaptureIdeaRequest, { ...idea, title, source: 'web' });
    expect(titled('two\nlines')).toBe(false);
    expect(titled('gpj\u202Eexe')).toBe(false);
  });
});

describe('changing an idea, scoring it, noting it', () => {
  test('a change changes something', () => {
    expect(Value.Check(UpdateIdeaRequest, {})).toBe(false);
    expect(Value.Check(UpdateIdeaRequest, { title: 'New title' })).toBe(true);
    expect(Value.Check(UpdateIdeaRequest, { note: null })).toBe(true);
    expect(Value.Check(UpdateIdeaRequest, { detail: { kind: 'bug', severity: 'low' } })).toBe(true);
    expect(Value.Check(UpdateIdeaRequest, { detail: { kind: 'idea', severity: 'low' } })).toBe(
      false,
    );
    expect(Value.Check(UpdateIdeaRequest, { title: null })).toBe(false);
    expect(Value.Check(UpdateIdeaRequest, { status: 'decided' })).toBe(false);
  });

  test('a score is three whole steps from 1 to 3, or nothing is sent', () => {
    expect(Value.Check(ScoreIdeaRequest, { impact: 1, effort: 2, confidence: 3 })).toBe(true);
    expect(Value.Check(ScoreIdeaRequest, { impact: 1, effort: 2 })).toBe(false);
    expect(Value.Check(ScoreIdeaRequest, { impact: 0, effort: 2, confidence: 3 })).toBe(false);
    expect(Value.Check(ScoreIdeaRequest, { impact: 4, effort: 2, confidence: 3 })).toBe(false);
    expect(Value.Check(ScoreIdeaRequest, { impact: 1.5, effort: 2, confidence: 3 })).toBe(false);
  });

  test('a note has the client’s id and a body', () => {
    expect(Value.Check(AddIdeaNoteRequest, { id: ID, body: 'Seen it twice this week' })).toBe(true);
    expect(Value.Check(AddIdeaNoteRequest, { id: ID, body: '' })).toBe(false);
    expect(Value.Check(AddIdeaNoteRequest, { body: 'No id' })).toBe(false);
  });
});

describe('asking for ideas', () => {
  test('a list names its view; a lookup names a message and nothing more', () => {
    expect(Value.Check(IdeaQuery, { view: 'awaiting' })).toBe(true);
    expect(Value.Check(IdeaQuery, { view: 'lifecycle', cursor: '0:59', limit: 50 })).toBe(true);
    expect(
      Value.Check(IdeaQuery, {
        view: 'awaiting',
        sort: 'score',
        kind: 'bug',
        source: 'phone',
        cursor: '454:12',
      }),
    ).toBe(true);
    expect(Value.Check(IdeaQuery, { messageId: ID })).toBe(true);
    expect(Value.Check(IdeaQuery, { view: 'awaiting', messageId: ID })).toBe(false);
    expect(Value.Check(IdeaQuery, { messageId: ID, cursor: '0:5' })).toBe(false);
    expect(Value.Check(IdeaQuery, { messageId: ID, sort: 'votes' })).toBe(false);
    expect(Value.Check(IdeaQuery, {})).toBe(false);
    expect(Value.Check(IdeaQuery, { view: 'all' })).toBe(false);
    expect(Value.Check(IdeaQuery, { view: 'awaiting', sort: 'stage' })).toBe(false);
    expect(Value.Check(IdeaQuery, { view: 'awaiting', limit: 101 })).toBe(false);
  });

  test('a cursor is the server’s key and number, never a bare number, a zero number or a padded one', () => {
    const at = (cursor: unknown): boolean => Value.Check(IdeaQuery, { view: 'awaiting', cursor });
    expect(at('0:1')).toBe(true);
    expect(at('99999999:999999999')).toBe(true);
    expect(at('100000000:1')).toBe(false);
    expect(at('2147483648:1')).toBe(false);
    expect(at('9999999999:999999999')).toBe(false);
    expect(at(59)).toBe(false);
    expect(at('59')).toBe(false);
    expect(at('0:0')).toBe(false);
    expect(at('01:5')).toBe(false);
    expect(at('1:05')).toBe(false);
    expect(at('-1:5')).toBe(false);
    expect(at('1:5:6')).toBe(false);
  });
});

describe('an idea as the server answers', () => {
  const idea = {
    id: ID,
    number: 59,
    title: 'Dark mode for the printer view',
    note: null,
    detail: { kind: 'idea' },
    origin: { source: 'web' },
    state: { status: 'new' },
    score: null,
    authorId: ID,
    createdAt: AT,
    updatedAt: AT,
    returnedAt: null,
    voteCount: 0,
    noteCount: 0,
    voted: false,
    following: true,
    works: [],
    milestones: [],
    release: null,
  };

  test('is valid with its parts', () => {
    expect(Value.Check(Idea, idea)).toBe(true);
    expect(
      Value.Check(Idea, {
        ...idea,
        origin: { source: 'chat', messageId: OTHER_ID },
        state: { status: 'decided', decision: decision('later') },
        score: { impact: 3, effort: 1, confidence: 2, scoredBy: ID, scoredAt: AT },
        works: [{ itemId: OTHER_ID, state: 'open', started: false, finishedAt: null }],
        milestones: ['open'],
        release: { itemId: ID, title: 'v0.16.0', finishedAt: null },
      }),
    ).toBe(true);
  });

  test('is refused without its release or a work without its finish: the fields are always sent', () => {
    expect(Value.Check(Idea, { ...idea, release: undefined })).toBe(false);
    expect(
      Value.Check(Idea, {
        ...idea,
        works: [{ itemId: OTHER_ID, state: 'done', started: true }],
      }),
    ).toBe(false);
  });

  test('cannot name a message without chat, nor chat without a message', () => {
    expect(Value.Check(Idea, { ...idea, origin: { source: 'web', messageId: ID } })).toBe(false);
    expect(Value.Check(Idea, { ...idea, origin: { source: 'chat' } })).toBe(false);
  });

  test('cannot hold half a score, a bug’s field on an idea, or a number below 1', () => {
    expect(Value.Check(Idea, { ...idea, score: { impact: 3, effort: 1 } })).toBe(false);
    expect(Value.Check(Idea, { ...idea, detail: { kind: 'idea', steps: ['a'] } })).toBe(false);
    expect(Value.Check(Idea, { ...idea, number: 0 })).toBe(false);
  });

  test('a bug holds every field of a bug, each maybe unset', () => {
    const bug = {
      kind: 'bug',
      severity: null,
      environment: null,
      steps: null,
      expected: null,
      actual: null,
    };
    expect(Value.Check(Idea, { ...idea, detail: bug })).toBe(true);
    expect(Value.Check(Idea, { ...idea, detail: { kind: 'bug' } })).toBe(false);
  });
});
