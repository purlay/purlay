/**
 * A project's health in words, from the server's counts of work (tasks and sub-tasks, never a stage): a project of stages and
 * no task says it has no tasks yet, one with nothing says it has no items yet, and every count a sentence says is the row's own.
 */
import { describe, expect, test } from 'bun:test';
import type { OverviewRow } from '@purlay/types';
import { en } from '../../i18n/catalogue/en';
import { tr } from '../../i18n/catalogue/tr';
import { createTranslate } from '../../i18n/translate';
import { healthWords, reasonIsQuiet, reasonWords } from './health-words';
import { healthShapeOf } from './projects-sidebar';

const EN = createTranslate('en', en);
const TR = createTranslate('tr', tr);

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
    expect(healthWords(EN, 'en', staged)).toBe('No tasks yet');
    expect(healthWords(TR, 'tr', staged)).toBe('Henüz görev yok');
    expect(reasonWords(EN, 'en', staged)).toBe(
      'Add the first task to see how this project is going',
    );
    expect(reasonWords(TR, 'tr', staged)).toBe(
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
    expect(healthWords(EN, 'en', late)).toBe('Stage 16 days late');
    expect(reasonWords(EN, 'en', late)).toBe(
      'Stage “Planlama” was due on Nov 15 with 0 items open',
    );
    expect(reasonIsQuiet(late)).toBe(false);
    expect(healthShapeOf(late)).toBe('late');
  });

  test('with nothing at all says it has no items yet, as the approved design words it', () => {
    expect(healthWords(EN, 'en', bare)).toBe('No items yet');
    expect(healthWords(TR, 'tr', bare)).toBe('Henüz iş yok');
    expect(reasonWords(EN, 'en', bare)).toBe('Add the first item to see how this project is going');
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
    expect(reasonWords(EN, 'en', stageLate)).toBe(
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
    expect(reasonWords(TR, 'tr', projectLate)).toBe(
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
    expect(reasonWords(EN, 'en', done)).toContain('7');
  });
});
