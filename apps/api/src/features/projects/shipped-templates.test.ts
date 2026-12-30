import { describe, expect, test } from 'bun:test';
import { templateDefinitionProblems } from '@purlay/types';
import { shippedTemplate, shippedTemplateNamed, SHIPPED_TEMPLATE_IDS } from './shipped-templates';
import { rowsFromTemplate } from './template-copy';

const counting = (): (() => string) => {
  let made = 0;
  return () => `id-${String(++made)}`;
};

const template = (id: string): NonNullable<ReturnType<typeof shippedTemplate>> => {
  const found = shippedTemplate(id);
  if (found === undefined) throw new Error(`${id} is not shipped`);
  return found;
};

describe('the shipped templates (design §6.2, D-366)', () => {
  test('there are four, and nothing is wrong with any of them', () => {
    expect(SHIPPED_TEMPLATE_IDS).toEqual([
      'simple-list',
      'software-team',
      'staged-delivery',
      'blank',
    ]);
    for (const id of SHIPPED_TEMPLATE_IDS) {
      expect({ id, problems: templateDefinitionProblems(template(id).definition) }).toEqual({
        id,
        problems: [],
      });
    }
  });

  test('Blank (design §6.33): one type Task; To do, In progress and In review open, Done done, each with its look; nothing ready-made', () => {
    const rows = rowsFromTemplate(template('blank').definition, null, 'en', counting());
    expect(rows.types.map((type) => [type.name, type.glyph, type.contains])).toEqual([
      ['Task', 'task', false],
    ]);
    expect(
      rows.statuses.map((status) => [status.name, status.category, status.tone, status.glyph]),
    ).toEqual([
      ['To do', 'open', 'neutral', 'dashed'],
      ['In progress', 'open', 'blue', 'half'],
      ['In review', 'open', 'violet', 'three_quarters'],
      ['Done', 'done', 'green', 'check'],
    ]);
    expect(rows.items).toEqual([]);
    const turkish = rowsFromTemplate(template('blank').definition, null, 'tr', counting());
    expect(turkish.types.map((type) => type.name)).toEqual(['Görev']);
    expect(turkish.statuses.map((status) => status.name)).toEqual([
      'Yapılacak',
      'Sürüyor',
      'İncelemede',
      'Bitti',
    ]);
    expect(shippedTemplateNamed('Boş')).toBe('blank');
    expect(shippedTemplateNamed('Blank')).toBe('blank');
  });

  test('Software team: Epic and Milestone hold others, Task and Bug do not; four open statuses and two done; nothing ready-made', () => {
    const rows = rowsFromTemplate(template('software-team').definition, null, 'en', counting());
    expect(rows.types.map((type) => [type.name, type.glyph, type.contains])).toEqual([
      ['Epic', 'epic', true],
      ['Milestone', 'milestone', true],
      ['Task', 'task', false],
      ['Bug', 'bug', false],
    ]);
    expect(rows.statuses.map((status) => [status.name, status.category])).toEqual([
      ['Backlog', 'open'],
      ['To do', 'open'],
      ['In progress', 'open'],
      ['In review', 'open'],
      ['Done', 'done'],
      ["Won't do", 'done'],
    ]);
    expect(rows.items).toEqual([]);
    const turkish = rowsFromTemplate(template('software-team').definition, null, 'tr', counting());
    expect(turkish.types.map((type) => type.name)).toEqual([
      'Epik',
      'Kilometre taşı',
      'Görev',
      'Hata',
    ]);
  });

  test('Staged delivery started on 2026-11-29: five stages from Plan on 13 Dec to Handover on 7 Mar, each starting where the one before is due', () => {
    const rows = rowsFromTemplate(
      template('staged-delivery').definition,
      '2026-11-29',
      'en',
      counting(),
    );
    expect(rows.types.map((type) => [type.name, type.contains])).toEqual([
      ['Stage', true],
      ['Task', false],
      ['Document', false],
    ]);
    expect(rows.statuses.map((status) => [status.name, status.category])).toEqual([
      ['Not started', 'open'],
      ['In progress', 'open'],
      ['Waiting', 'open'],
      ['Done', 'done'],
      ['Not needed', 'done'],
    ]);
    expect(rows.items.map((item) => [item.title, item.depth, item.startsOn, item.dueOn])).toEqual([
      ['Plan', 1, '2026-11-29', '2026-12-13'],
      ['Prepare', 1, '2026-12-13', '2027-01-10'],
      ['Trial', 1, '2027-01-10', '2027-02-07'],
      ['Approval', 1, '2027-02-07', '2027-02-21'],
      ['Handover', 1, '2027-02-21', '2027-03-07'],
    ]);
    const turkish = rowsFromTemplate(
      template('staged-delivery').definition,
      null,
      'tr',
      counting(),
    );
    // Each stage waits on the one before it (plan G2): Plan blocks Prepare, Prepare blocks Trial, and so on to Handover.
    const titleOf = new Map(rows.items.map((item) => [item.id, item.title]));
    expect(
      rows.links.map((link) => [link.kind, titleOf.get(link.sourceId), titleOf.get(link.targetId)]),
    ).toEqual([
      ['blocks', 'Plan', 'Prepare'],
      ['blocks', 'Prepare', 'Trial'],
      ['blocks', 'Trial', 'Approval'],
      ['blocks', 'Approval', 'Handover'],
    ]);
    expect(turkish.items.map((item) => item.title)).toEqual([
      'Planlama',
      'Hazırlık',
      'Deneme',
      'Onay',
      'Teslim',
    ]);
    expect(turkish.statuses.map((status) => status.name)).toEqual([
      'Başlamadı',
      'Sürüyor',
      'Bekliyor',
      'Bitti',
      'Gerekmiyor',
    ]);
  });
});

describe('the fields the shipped templates carry (D-523)', () => {
  /** Each field in a language as a project made in it holds it: its name, its kind, its options with their tones. */
  const fieldsIn = (id: string, language: 'en' | 'tr'): readonly unknown[] => {
    const rows = rowsFromTemplate(template(id).definition, null, language, counting());
    return rows.fields.map((field) => [
      field.name,
      field.kind,
      ...rows.options
        .filter((option) => option.fieldId === field.id)
        .map((option) => [option.name, option.tone]),
    ]);
  };

  test('Software team: the environment a bug is seen in', () => {
    expect(fieldsIn('software-team', 'en')).toEqual([
      ['Environment', 'select', ['Production', 'red'], ['Test', 'amber'], ['Development', 'teal']],
    ]);
    expect(fieldsIn('software-team', 'tr')).toEqual([
      ['Ortam', 'select', ['Canlı', 'red'], ['Test', 'amber'], ['Geliştirme', 'teal']],
    ]);
  });

  test('Staged delivery: whom waiting work waits for, and where a document is', () => {
    expect(fieldsIn('staged-delivery', 'en')).toEqual([
      ['Waiting for', 'text'],
      ['Document link', 'url'],
    ]);
    expect(fieldsIn('staged-delivery', 'tr')).toEqual([
      ['Kimden bekleniyor', 'text'],
      ['Belge bağlantısı', 'url'],
    ]);
  });

  test('Simple list and Blank carry none: they promise a plain list, and nothing else', () => {
    for (const id of ['simple-list', 'blank'])
      expect({ id, fields: fieldsIn(id, 'en') }).toEqual({ id, fields: [] });
  });
});

describe('the template a project was made from, by the name it kept', () => {
  test('one template in either language, and nothing for a name no shipped template has', () => {
    expect(shippedTemplateNamed('Staged delivery')).toBe('staged-delivery');
    expect(shippedTemplateNamed('Aşamalı teslim')).toBe('staged-delivery');
    expect(shippedTemplateNamed('Basit liste')).toBe('simple-list');
    expect(shippedTemplateNamed('Branch opening')).toBeNull();
    expect(shippedTemplateNamed(null)).toBeNull();
  });
});
