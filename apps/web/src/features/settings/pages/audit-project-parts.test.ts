/**
 * What the audit log says of a project's labels, fields, options and item templates, in both languages: a part made, renamed and
 * deleted is each said as what it was, and an option is never said to be its field.
 */
import { describe, expect, test } from 'bun:test';
import { en as enCatalogue } from '../../../i18n/catalogue/en';
import { tr as trCatalogue } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { projectPartSentence, type ProjectPartAction } from './audit-project-parts';

const en = createTranslate('en', enCatalogue);
const tr = createTranslate('tr', trCatalogue);

type Said = readonly [metadata: Readonly<Record<string, string>>, english: string, turkish: string];

const SAID: Readonly<Record<ProjectPartAction, readonly Said[]>> = {
  'project.labels_changed': [
    [
      { from: '', to: 'Acil' },
      'Alice added the label Acil to a project',
      'Alice bir projeye Acil etiketini ekledi',
    ],
    [
      { from: 'Acil', to: 'Şimdi' },
      'Alice renamed a project’s label from Acil to Şimdi',
      'Alice bir projenin etiketinin adını Acil yerine Şimdi yaptı',
    ],
    [
      { from: 'Acil', to: '' },
      'Alice deleted a project’s label Acil',
      'Alice bir projenin Acil etiketini sildi',
    ],
  ],
  'project.fields_changed': [
    [
      { from: '', to: 'Renk' },
      'Alice added the field Renk to a project',
      'Alice bir projeye Renk alanını ekledi',
    ],
    [
      { from: 'Renk', to: 'Ton' },
      'Alice renamed a project’s field from Renk to Ton',
      'Alice bir projenin alanının adını Renk yerine Ton yaptı',
    ],
    [
      { from: 'Renk', to: '' },
      'Alice deleted a project’s field Renk',
      'Alice bir projenin Renk alanını sildi',
    ],
    [
      { option: 'an-option', from: '', to: 'Mavi' },
      'Alice added the option Mavi to a project’s field',
      'Alice bir proje alanına Mavi seçeneğini ekledi',
    ],
    [
      { option: 'an-option', from: 'Mavi', to: 'Lacivert' },
      'Alice renamed an option of a project’s field from Mavi to Lacivert',
      'Alice bir proje alanının seçeneğinin adını Mavi yerine Lacivert yaptı',
    ],
    [
      { option: 'an-option', from: 'Mavi', to: '' },
      'Alice deleted the option Mavi of a project’s field',
      'Alice bir proje alanının Mavi seçeneğini sildi',
    ],
  ],
  'project.item_templates_changed': [
    [
      { from: '', to: 'Sürüm' },
      'Alice added the item template Sürüm to a project',
      'Alice bir projeye Sürüm iş şablonunu ekledi',
    ],
    [
      { from: 'Sürüm', to: 'Yayın' },
      'Alice renamed a project’s item template from Sürüm to Yayın',
      'Alice bir projenin iş şablonunun adını Sürüm yerine Yayın yaptı',
    ],
    // One name before and after: what the template holds was changed, not what it is called.
    [
      { from: 'Sürüm', to: 'Sürüm' },
      'Alice changed a project’s item template Sürüm',
      'Alice bir projenin Sürüm iş şablonunu değiştirdi',
    ],
    [
      { from: 'Sürüm', to: '' },
      'Alice deleted a project’s item template Sürüm',
      'Alice bir projenin Sürüm iş şablonunu sildi',
    ],
  ],
  'project.item_repeats_changed': [
    [
      { act: 'made' },
      'Alice set an item of a project to repeat',
      'Alice bir projede bir işi tekrarlanacak şekilde ayarladı',
    ],
    [
      { act: 'changed' },
      'Alice changed an item that repeats in a project',
      'Alice bir projede tekrarlanan bir işi değiştirdi',
    ],
    [
      { act: 'paused' },
      'Alice paused an item that repeats in a project',
      'Alice bir projede tekrarlanan bir işi duraklattı',
    ],
    [
      { act: 'resumed' },
      'Alice resumed an item that repeats in a project',
      'Alice bir projede tekrarlanan bir işi sürdürdü',
    ],
    [
      { act: 'deleted' },
      'Alice stopped an item from repeating in a project',
      'Alice bir projede bir işin tekrarını kaldırdı',
    ],
    // An act a later release added is still said to be a change.
    [
      { act: 'moved' },
      'Alice changed an item that repeats in a project',
      'Alice bir projede tekrarlanan bir işi değiştirdi',
    ],
  ],
};

describe('the audit log’s words for a project’s parts', () => {
  for (const [action, said] of Object.entries(SAID) as [ProjectPartAction, readonly Said[]][])
    test(`${action}: each thing done to one has its own sentence, in English and in Turkish`, () => {
      for (const [metadata, english, turkish] of said) {
        expect(projectPartSentence(en, action, 'Alice', metadata)).toBe(english);
        expect(projectPartSentence(tr, action, 'Alice', metadata)).toBe(turkish);
      }
    });
});
