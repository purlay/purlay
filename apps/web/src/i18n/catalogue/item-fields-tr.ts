/** Bir işin klavyeden değiştirilen alanlarının sözleri (D-531), `tr.ts`ye yayılır: ⌘K'nin satırları ve çoğu değişince denilenler. */
import type { itemFieldsEn } from './item-fields-en';

type Words = {
  readonly [K in keyof typeof itemFieldsEn]: (typeof itemFieldsEn)[K] extends string
    ? string
    : { readonly one?: string; readonly other: string };
};

export const itemFieldsTr: Words = {
  'projects.menu.setStatus': 'Durum…',
  'projects.menu.setPriority': 'Öncelik…',
  'projects.menu.setAssignee': 'Atanan kişi…',
  'projects.menu.setLabels': 'Etiketler…',
  'projects.menu.setEstimate': 'Tahmin…',
  'projects.menu.noLabelsYet': 'Bu projede henüz etiket yok',
  'projects.bulk.labelOn': { other: '{count} işe “{label}” etiketi eklendi' },
  'projects.bulk.labelOff': { other: '{count} işten “{label}” etiketi çıkarıldı' },
};
