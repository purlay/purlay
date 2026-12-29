import { describe, expect, test } from 'bun:test';
import { en } from '../../../i18n/catalogue/en';
import { createTranslate } from '../../../i18n/translate';
import { madeViewWords } from './made-view-words';

const t = createTranslate('en', en);
const ask = { name: 'Geciken işler', kind: 'board', visibility: 'shared' } as const;

describe('what is said of a view just made', () => {
  test('made as asked, it is created', () => {
    expect(madeViewWords(t, ask, ask)).toEqual({ message: '“Geciken işler” created' });
  });

  test('made by an earlier press, who sees it is said as it is, not as it was asked now', () => {
    expect(madeViewWords(t, ask, { ...ask, visibility: 'personal' })).toEqual({
      message: '“Geciken işler” had been made already',
      detail: 'It is as you first asked. Only you see it.',
    });
    expect(madeViewWords(t, ask, { ...ask, name: 'İlk ad' })).toEqual({
      message: '“İlk ad” had been made already',
      detail: 'It is as you first asked. Everyone in this project sees it.',
    });
  });
});
