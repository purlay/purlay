/**
 * A project's health in words, from the server's counts of work (tasks and sub-tasks, never a stage): a project of stages and
 * no task says it has no tasks yet, one with nothing says it has no items yet, and every count a sentence says is the row's own.
 */
import { describe, expect, test } from 'bun:test';
import type { OverviewRow } from '@purlay/types';
import { en } from '../../i18n/catalogue/en';
import { tr } from '../../i18n/catalogue/tr';
import { createFormatters } from '../../i18n/format';
import { createTranslate } from '../../i18n/translate';
import { daysLateOf } from './dashboard/model';
import {
  causeWords,
  dueWords,
  healthWords,
  longDay,
  reasonIsQuiet,
  reasonWords,
  shortDay,
} from './health-words';
import { healthShapeOf } from './projects-sidebar';

const EN = createTranslate('en', en);
const TR = createTranslate('tr', tr);
/** The day of a finish as a reader in UTC has it; the fixtures finish at noon, so no zone near it moves them. */
const UTC_DAY = createFormatters('en', 'UTC').isoDay;

const row = (given: Partial<OverviewRow>): OverviewRow => ({
  projectId: '0199155c-8100-7b7f-8c11-2a4d3f9e1b70',
  name: 'Müşteri kurulumu',
  leadId: null,
  health: 'on_track',
  reason: null,
  stage: null,
  stageDueOn: null,
  dueOn: null,
  date: null,
  daysOver: null,
  openItems: 0,
  overdueItems: 0,
  totalItems: 0,
  doneItems: 0,
  containerItems: 0,
  finishedAt: null,
  ...given,
});

describe('a project with no work', () => {
  // What the server answers for five open stages and no task: no work counted, on track, the first stage current.
  const staged = row({
    stage: 'Planlama',
    stageDueOn: '2026-12-15',
    date: '2026-12-15',
    daysOver: -14,
    containerItems: 5,
  });
  const bare = row({});

  test('with stages and no task (as Staged delivery is made) says it has no tasks yet, never "on track with five open"', () => {
    expect(healthWords(EN, 'en', staged, UTC_DAY)).toBe('No tasks yet');
    expect(healthWords(TR, 'tr', staged, UTC_DAY)).toBe('Henüz görev yok');
    expect(reasonWords(EN, 'en', staged, UTC_DAY)).toBe(
      'Add the first task to see how this project is going',
    );
    expect(reasonWords(TR, 'tr', staged, UTC_DAY)).toBe(
      'Projenin nasıl gittiğini görmek için ilk görevi ekleyin',
    );
    expect(reasonIsQuiet(staged)).toBe(true);
    expect(healthShapeOf(staged)).toBe('empty');
  });

  test('with stages past their date is late and says so, not "no tasks yet"', () => {
    const late = row({
      health: 'late',
      reason: { code: 'stage_overdue', stage: 'Planlama', date: '2026-11-15', open: 0 },
      stage: 'Planlama',
      stageDueOn: '2026-11-15',
      date: '2026-11-15',
      daysOver: 16,
      containerItems: 5,
    });
    expect(healthWords(EN, 'en', late, UTC_DAY)).toBe('Stage 16 days late');
    expect(reasonWords(EN, 'en', late, UTC_DAY)).toBe(
      'Stage “Planlama” was due on Nov 15 with 0 items open',
    );
    expect(reasonIsQuiet(late)).toBe(false);
    expect(healthShapeOf(late)).toBe('late');
  });

  test('with nothing at all says it has no items yet, as the approved design words it', () => {
    expect(healthWords(EN, 'en', bare, UTC_DAY)).toBe('No items yet');
    expect(healthWords(TR, 'tr', bare, UTC_DAY)).toBe('Henüz iş yok');
    expect(reasonWords(EN, 'en', bare, UTC_DAY)).toBe(
      'Add the first item to see how this project is going',
    );
    expect(healthShapeOf(bare)).toBe('empty');
  });
});

describe('the counts a sentence says are the row’s counts of work', () => {
  test('a missed stage says its open tasks; a missed project says the row’s open work', () => {
    const stageLate = row({
      health: 'late',
      reason: { code: 'stage_overdue', stage: 'Salon', date: '2026-11-21', open: 3 },
      openItems: 4,
      totalItems: 7,
      doneItems: 3,
      containerItems: 0,
    });
    expect(reasonWords(EN, 'en', stageLate, UTC_DAY)).toBe(
      'Stage “Salon” was due on Nov 21 with 3 items open',
    );
    const projectLate = row({
      health: 'late',
      reason: { code: 'project_overdue', date: '2026-11-21' },
      openItems: 4,
      totalItems: 7,
      doneItems: 3,
      containerItems: 0,
    });
    expect(reasonWords(TR, 'tr', projectLate, UTC_DAY)).toBe(
      'Proje 21 Kas tarihinde bitmeliydi, 4 iş hâlâ açık',
    );
  });

  test('a finished project says how many tasks it finished, its stages not counted', () => {
    const done = row({
      health: 'done',
      reason: { code: 'all_done' },
      totalItems: 7,
      doneItems: 7,
      containerItems: 0,
      finishedAt: '2026-11-20T10:00:00.000Z',
    });
    expect(healthShapeOf(done)).toBe('done');
    expect(reasonWords(EN, 'en', done, UTC_DAY)).toContain('7');
  });
});

describe('a finished project, and dates near or past', () => {
  const finished = (finishedAt: string | null, dueOn: string | null): OverviewRow =>
    row({
      health: 'done',
      reason: { code: 'all_done' },
      finishedAt,
      dueOn,
      totalItems: 6,
      doneItems: 6,
    });

  test('its pill says when it finished, or only that it is done when that is not known', () => {
    expect(healthWords(EN, 'en', finished('2026-11-20T12:00:00.000Z', '2026-11-25'), UTC_DAY)).toBe(
      'Finished Nov 20',
    );
    expect(healthWords(EN, 'en', finished(null, null), UTC_DAY)).toBe(EN('projects.health.done'));
  });

  test('its Due says how the finish met the date: early, on time, late, or nothing without a finish', () => {
    expect(
      dueWords(EN, finished('2026-11-20T12:00:00.000Z', '2026-11-25'), '2026-12-01', UTC_DAY),
    ).toBe('finished early');
    expect(
      dueWords(EN, finished('2026-11-25T12:00:00.000Z', '2026-11-25'), '2026-12-01', UTC_DAY),
    ).toBe('finished on time');
    expect(
      dueWords(EN, finished('2026-11-28T12:00:00.000Z', '2026-11-25'), '2026-12-01', UTC_DAY),
    ).toBe('finished late');
    expect(dueWords(EN, finished(null, '2026-11-25'), '2026-12-01', UTC_DAY)).toBeNull();
    expect(dueWords(EN, row({ dueOn: null }), '2026-12-01', UTC_DAY)).toBeNull();
  });

  test('a finish near midnight falls on the day of the person’s own zone, the same on the screen and in the export', () => {
    // 22:30 UTC on Dec 1 is still Dec 1 in UTC and already Dec 2 in Istanbul, whatever zone the device itself is in.
    const finishedAt = '2026-12-01T22:30:00.000Z';
    const project = finished(finishedAt, '2026-12-01');
    for (const [zone, late] of [
      ['UTC', null],
      ['Europe/Istanbul', 1],
    ] as const) {
      const dayOf = createFormatters('en', zone).isoDay;
      // What changed (the screen and the Markdown) dates the finish by the zone; the Why, the pill and the Due must agree.
      expect(daysLateOf(project.dueOn, dayOf(finishedAt))).toBe(late);
      expect(reasonWords(EN, 'en', project, dayOf)).toBe(
        late === null
          ? 'All 6 items done, on the due date'
          : 'All 6 items done, 1 day after the due date',
      );
      expect(dueWords(EN, project, '2026-12-03', dayOf)).toBe(
        late === null ? 'finished on time' : 'finished late',
      );
      expect(healthWords(EN, 'en', project, dayOf)).toBe(
        late === null ? 'Finished Dec 1' : 'Finished Dec 2',
      );
    }
  });

  test('its Why counts what was done and how far from the date, in each language', () => {
    expect(reasonWords(EN, 'en', finished('2026-11-20T12:00:00.000Z', '2026-11-25'), UTC_DAY)).toBe(
      'All 6 items done, 5 days before the due date',
    );
    expect(reasonWords(EN, 'en', finished('2026-11-25T12:00:00.000Z', '2026-11-25'), UTC_DAY)).toBe(
      'All 6 items done, on the due date',
    );
    expect(reasonWords(EN, 'en', finished('2026-11-26T12:00:00.000Z', '2026-11-25'), UTC_DAY)).toBe(
      'All 6 items done, 1 day after the due date',
    );
    expect(reasonWords(EN, 'en', finished('2026-11-26T12:00:00.000Z', null), UTC_DAY)).toBe(
      'All 6 items done',
    );
    expect(reasonWords(TR, 'tr', finished('2026-11-20T12:00:00.000Z', '2026-11-25'), UTC_DAY)).toBe(
      TR('projects.overview.reason.finishedEarly', { items: 6, count: 5 }),
    );
  });

  test('items past their dates are counted when none is named', () => {
    expect(
      reasonWords(
        EN,
        'en',
        row({
          health: 'late',
          totalItems: 4,
          reason: { code: 'items_overdue', count: 2, date: '2026-11-20', title: null },
        }),
        UTC_DAY,
      ),
    ).toBe('2 items are past their due date');
  });

  test('a stage or the project due today, due soon, or due on its day, says which and how many are open', () => {
    const soon = (reason: OverviewRow['reason'], given: Partial<OverviewRow> = {}): string =>
      reasonWords(EN, 'en', row({ health: 'at_risk', totalItems: 5, reason, ...given }), UTC_DAY);
    expect(soon({ code: 'stage_due_soon', stage: 'Onay', days: 0, open: 1 })).toBe(
      'Stage “Onay” is due today with 1 item open',
    );
    expect(soon({ code: 'stage_due_soon', stage: 'Onay', days: 3, open: 2 })).toBe(
      'Stage “Onay” is due in 3 days, with 2 still open',
    );
    expect(
      soon(
        { code: 'stage_due_soon', stage: 'Onay', days: 3, open: 2 },
        { stageDueOn: '2026-12-04' },
      ),
    ).toBe('Stage “Onay” is due on Dec 4 with 2 items open');
    expect(soon({ code: 'project_due_soon', days: 0, open: 3 })).toBe(
      'The project is due today with 3 items open',
    );
    expect(soon({ code: 'project_due_soon', days: 2, open: 3 })).toBe(
      'The project is due in 2 days, with 3 still open',
    );
    expect(soon({ code: 'project_due_soon', days: 2, open: 1 }, { dueOn: '2026-12-03' })).toBe(
      'The project is due on Dec 3 with 1 item open',
    );
  });

  test('days with no reason count from the stage when its date is the one shown, from the project otherwise', () => {
    const late = (given: Partial<OverviewRow>): string =>
      healthWords(
        EN,
        'en',
        row({ health: 'late', totalItems: 3, daysOver: 2, ...given, reason: null }),
        UTC_DAY,
      );
    expect(late({ date: '2026-11-29', stageDueOn: '2026-11-29' })).toBe('Stage 2 days late');
    expect(late({ date: '2026-11-29', stageDueOn: '2026-12-10' })).toBe(
      EN('projects.overview.days.projectLate', { count: 2 }),
    );
  });

  test('an open project’s Due says how far the date is: in days, today, or days ago', () => {
    const due = row({ dueOn: '2026-12-04', totalItems: 2 });
    expect(dueWords(EN, due, '2026-12-01', UTC_DAY)).toBe('in 3 days');
    expect(dueWords(EN, due, '2026-12-04', UTC_DAY)).toBe('today');
    expect(dueWords(EN, due, '2026-12-05', UTC_DAY)).toBe('1 day ago');
  });

  test('on track with no reason names the next stage and its date, else its open work and due date; an item late is named', () => {
    const track = (given: Partial<OverviewRow>): string =>
      reasonWords(EN, 'en', row({ totalItems: 4, ...given }), UTC_DAY);
    expect(track({ stage: 'Deneme', stageDueOn: '2026-12-08' })).toBe(
      'Next stage, “Deneme”, is due on Dec 8',
    );
    // Without stages the Why is still a sentence: what is open and by when (G0 minor 14).
    expect(track({ stage: null, openItems: 3, dueOn: '2026-12-12' })).toBe(
      '3 items open, due on Dec 12',
    );
    expect(track({ stage: null, openItems: 1, dueOn: null })).toBe('1 item open, no due date');
    expect(track({ stage: null, openItems: 0 })).toBe('—');
    expect(
      track({
        health: 'late',
        reason: { code: 'items_overdue', count: 1, date: '2026-11-20', title: 'Davetiyeler' },
      }),
    ).toBe('“Davetiyeler” was due on Nov 20');
    expect(
      healthWords(
        EN,
        'en',
        row({
          health: 'late',
          totalItems: 4,
          reason: { code: 'items_overdue', count: 2, date: '2026-11-20', title: null },
        }),
        UTC_DAY,
      ),
    ).toBe('2 items overdue');
  });

  test('days due today, or still to come, are said against the date they count from', () => {
    const days = (daysOver: number): string =>
      healthWords(
        EN,
        'en',
        row({ health: 'at_risk', totalItems: 3, daysOver, reason: null, date: '2026-12-01' }),
        UTC_DAY,
      );
    expect(days(0)).toBe('Project due today');
    expect(days(-4)).toBe(EN('projects.overview.days.projectLeft', { count: 4 }));
  });
});

describe('what holds a project (design §6.15, §6.31)', () => {
  const late = row({
    health: 'at_risk',
    reason: {
      code: 'blocked_by_late',
      item: 'Data import',
      blocker: 'API credentials',
      project: 'Security review',
      archived: false,
      days: 5,
    },
    openItems: 18,
    totalItems: 33,
  });

  test('waiting on a late item: the pill says so, and Why names the item, its blocker, the blocker’s project and the days, in each language', () => {
    expect(healthWords(EN, 'en', late, UTC_DAY)).toBe('Waiting on a late item');
    expect(healthWords(TR, 'tr', late, UTC_DAY)).toBe('Geciken bir işi bekliyor');
    expect(reasonWords(EN, 'en', late, UTC_DAY)).toBe(
      'Data import waits on API credentials (Security review), 5 days late',
    );
    expect(reasonWords(TR, 'tr', late, UTC_DAY)).toBe(
      'Data import, API credentials işini bekliyor (Security review), 5 gün gecikti',
    );
    expect(reasonIsQuiet(late)).toBe(false);
  });

  test('a blocker in no project, and one in an archived project, say so', () => {
    const loose = row({
      ...late,
      reason: {
        code: 'blocked_by_late',
        item: 'Fit-out',
        blocker: 'Insurance',
        project: null,
        archived: false,
        days: 1,
      },
    });
    expect(reasonWords(EN, 'en', loose, UTC_DAY)).toBe(
      'Fit-out waits on Insurance (no project), 1 day late',
    );
    expect(reasonWords(TR, 'tr', loose, UTC_DAY)).toBe(
      'Fit-out, Insurance işini bekliyor (projesiz), 1 gün gecikti',
    );
    const shelved = row({
      ...late,
      reason: {
        code: 'blocked_by_late',
        item: 'Fit-out',
        blocker: 'Permit',
        project: 'Iğdır',
        archived: true,
        days: 2,
      },
    });
    expect(reasonWords(EN, 'en', shelved, UTC_DAY)).toBe(
      'Fit-out waits on Permit (Iğdır, archived), 2 days late',
    );
    expect(reasonWords(TR, 'tr', shelved, UTC_DAY)).toBe(
      'Fit-out, Permit işini bekliyor (Iğdır, arşivde), 2 gün gecikti',
    );
  });

  test('short of time: the pill says so, and Why says the hours needed and left, and the items without an estimate', () => {
    const short = row({
      health: 'at_risk',
      reason: {
        code: 'short_of_time',
        scope: 'stage',
        stage: 'Beta',
        needMinutes: 62 * 60,
        haveMinutes: 40 * 60,
        unestimated: 0,
      },
      openItems: 26,
      totalItems: 64,
    });
    expect(healthWords(EN, 'en', short, UTC_DAY)).toBe('Short of time');
    expect(healthWords(TR, 'tr', short, UTC_DAY)).toBe('Zaman yetmiyor');
    expect(reasonWords(EN, 'en', short, UTC_DAY)).toBe(
      'Stage “Beta” needs 62h of work and has 40h of working time left',
    );
    expect(reasonWords(TR, 'tr', short, UTC_DAY)).toBe(
      '“Beta” aşamasında 62 sa iş var, 40 sa çalışma süresi kaldı',
    );
    const project = row({
      ...short,
      reason: {
        code: 'short_of_time',
        scope: 'project',
        stage: null,
        needMinutes: 90,
        haveMinutes: 0,
        unestimated: 4,
      },
    });
    expect(reasonWords(EN, 'en', project, UTC_DAY)).toBe(
      'The project needs 1h 30m of work and has 0m of working time left; 4 items without an estimate',
    );
    expect(reasonWords(TR, 'tr', project, UTC_DAY)).toBe(
      'Projede 1 sa 30 dk iş var, 0 dk çalışma süresi kaldı; 4 işin tahmini yok',
    );
  });
});

describe('what one blocked item waits on, the cause (design §6.15, §6.31)', () => {
  const blocker = {
    id: '0199155c-8100-7b7f-8c11-2a4d3f9e1b71',
    title: 'Brand photography',
    projectId: '0199155c-8100-7b7f-8c11-2a4d3f9e1b72',
    projectName: 'Ürün fotoğraf çekimi',
    projectArchived: false,
    dueOn: '2026-12-09',
  };
  const item = { id: '0199155c-8100-7b7f-8c11-2a4d3f9e1b73', title: 'Content draft' };
  const onTrack = row({
    health: 'on_track',
    stage: 'Content',
    stageDueOn: '2026-12-14',
    openItems: 29,
    totalItems: 58,
    cause: { item, blocker, via: 0, daysLate: -1 },
  });

  test('an On-track row says what it waits on as its Why, in the quiet ink, with the blocker’s day', () => {
    expect(reasonWords(EN, 'en', onTrack, UTC_DAY)).toBe(
      'Waiting on Brand photography (Ürün fotoğraf çekimi), due Dec 9',
    );
    expect(reasonWords(TR, 'tr', onTrack, UTC_DAY)).toBe(
      'Brand photography işini bekliyor (Ürün fotoğraf çekimi), son tarih 9 Ara',
    );
    expect(reasonIsQuiet(onTrack)).toBe(true);
    expect(causeWords(EN, 'en', onTrack)).toBeNull();
  });

  test('late, due today, undated, and a chain longer than one step say so', () => {
    const late = row({
      ...onTrack,
      health: 'at_risk',
      reason: { code: 'items_overdue', count: 1, date: '2026-12-01', title: 'Survey' },
      cause: {
        item,
        blocker: {
          ...blocker,
          title: 'Supplier sign-off',
          projectName: 'Customer B',
          dueOn: '2026-12-03',
        },
        via: 2,
        daysLate: 5,
      },
    });
    expect(causeWords(EN, 'en', late)).toBe(
      'Waiting on Supplier sign-off (Customer B), 5 days late, via 2 more',
    );
    expect(causeWords(TR, 'tr', late)).toBe(
      'Supplier sign-off işini bekliyor (Customer B), 5 gün gecikti, 2 iş üzerinden',
    );
    const today = row({ ...late, cause: { item, blocker, via: 0, daysLate: 0 } });
    expect(causeWords(EN, 'en', today)).toBe(
      'Waiting on Brand photography (Ürün fotoğraf çekimi), due today',
    );
    const undated = row({
      ...late,
      cause: {
        item,
        blocker: { ...blocker, dueOn: null, projectName: null, projectId: null },
        via: 1,
        daysLate: null,
      },
    });
    expect(causeWords(EN, 'en', undated)).toBe(
      'Waiting on Brand photography (no project), no due date, via 1 more',
    );
    expect(causeWords(TR, 'tr', undated)).toBe(
      'Brand photography işini bekliyor (projesiz), son tarihi yok, 1 iş üzerinden',
    );
  });

  test('an archived blocker is named so; the late item a row is at risk by says it once, not again as its cause', () => {
    const archived = row({
      ...onTrack,
      cause: { item, blocker: { ...blocker, projectArchived: true }, via: 0, daysLate: -1 },
    });
    expect(reasonWords(EN, 'en', archived, UTC_DAY)).toBe(
      'Waiting on Brand photography (Ürün fotoğraf çekimi, archived), due Dec 9',
    );
    const blocked = row({
      ...onTrack,
      health: 'at_risk',
      reason: {
        code: 'blocked_by_late',
        item: 'Content draft',
        blocker: 'Brand photography',
        project: 'Ürün fotoğraf çekimi',
        archived: false,
        days: 2,
      },
      cause: { item, blocker: { ...blocker, dueOn: '2026-12-06' }, via: 0, daysLate: 2 },
    });
    expect(causeWords(EN, 'en', blocked)).toBeNull();
  });

  test('no cause read (the sidebar’s depth) or none to read says nothing more', () => {
    expect(
      causeWords(
        EN,
        'en',
        row({
          health: 'at_risk',
          reason: { code: 'items_overdue', count: 1, date: '2026-12-01', title: null },
        }),
      ),
    ).toBeNull();
    expect(reasonWords(EN, 'en', row({ ...onTrack, cause: null }), UTC_DAY)).toBe(
      'Next stage, “Content”, is due on Dec 14',
    );
  });
});

describe('a day in words', () => {
  test('short in a row, its month in full in a sentence, the day it names in any zone', () => {
    expect(shortDay('tr', '2026-12-17')).toBe('17 Ara');
    expect(longDay('tr', '2026-12-17')).toBe('17 Aralık');
    expect(longDay('en', '2026-12-17')).toBe('December 17');
  });
});
