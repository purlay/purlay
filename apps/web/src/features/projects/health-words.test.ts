/**
 * A project's health in words, from the server's counts of work (tasks and sub-tasks, never a stage): a project of stages and
 * no task says it has none yet everywhere it is drawn, and every count a sentence says is the row's own.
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
  finishedAt: null,
  ...given,
});

describe('a project of stages with no task yet (as Staged delivery is made)', () => {
  // What the server answers for five open stages and no task: no work counted, on track, the first stage current.
  const staged = row({
    stage: 'Planlama',
    stageDueOn: '2026-12-15',
    date: '2026-12-15',
    daysOver: -14,
  });

  test('says it has no items yet in its pill, its Why and its sidebar shape, never "on track with five open"', () => {
    expect(healthWords(EN, 'en', staged)).toBe('No items yet');
    expect(healthWords(TR, 'tr', staged)).toBe('Henüz iş yok');
    expect(reasonWords(EN, 'en', staged)).toBe(
      'Add the first item to see how this project is going',
    );
    expect(reasonWords(TR, 'tr', staged)).toBe(
      'Projenin nasıl gittiğini görmek için ilk işi ekleyin',
    );
    expect(reasonIsQuiet(staged)).toBe(true);
    expect(healthShapeOf(staged)).toBe('empty');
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
      finishedAt: '2026-11-20T10:00:00.000Z',
    });
    expect(healthShapeOf(done)).toBe('done');
    expect(reasonWords(EN, 'en', done)).toContain('7');
  });
});
