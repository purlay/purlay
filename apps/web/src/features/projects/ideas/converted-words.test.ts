import { describe, expect, test } from 'bun:test';
import { en } from '../../../i18n/catalogue/en';
import { createTranslate } from '../../../i18n/translate';
import { convertedWords } from './converted-words';

const t = createTranslate('en', en);
const idea = { number: 7 };
const project = { key: 'IZM' };

describe('what is said once an idea is work', () => {
  test('the work by its key, by its title where it has none, and the idea alone where the answer holds no item', () => {
    const said = (
      items: Parameters<typeof convertedWords>[1]['items'],
      of: typeof project | undefined = project,
    ): string => convertedWords(t, { idea, items }, of, false).message;
    expect(said([{ title: 'Şube kurulumu', number: 41 }])).toBe('IZM-41 created; F-7 is Planned');
    expect(said([{ title: 'Şube kurulumu', number: null }])).toBe(
      'Şube kurulumu created; F-7 is Planned',
    );
    expect(said([])).toBe('F-7 created; F-7 is Planned');
  });

  test('made by an earlier press without what was named since, it says so', () => {
    const items = [{ title: 'Şube kurulumu', number: 41 }];
    expect(convertedWords(t, { idea, items }, project, true)).toEqual({
      message: 'IZM-41 had been made already',
      detail: en['projects.ideas.convert.madeEarlierKept'],
    });
  });
});
