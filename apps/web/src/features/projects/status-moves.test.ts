import { describe, expect, test } from 'bun:test';
import { tr } from '../../i18n/catalogue/tr';
import { createTranslate } from '../../i18n/translate';

describe('a status move, said in Turkish (r3 M15)', () => {
  const t = createTranslate('tr', tr);

  test('names the status as the bulk bar does, never a column: the List and the panel have none', () => {
    const one = t('projects.board.movedTo', { key: 'KF-21', status: 'Bekliyor' });
    const bulk = t('projects.bulk.moved', { count: 2, status: 'Bekliyor' });
    expect(one).toBe('KF-21, Bekliyor durumuna taşındı');
    expect(bulk).toContain('Bekliyor durumuna taşındı');
  });
});
