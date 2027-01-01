/** Bir işin klavyeden değiştirilen alanlarının sözleri (D-531), `tr.ts`ye yayılır: ⌘K'nin satırları, tuşlar ve çoğu değişince denilenler. */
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
  'projects.menu.makeLabelFirst': 'Tek bir işin Etiketler alanında oluşturun',
  'projects.menu.dueWords': 'bitiş tarihi, son gün',
  'projects.bulk.labelOn': { other: '{count} işe “{label}” etiketi eklendi' },
  'projects.bulk.labelOff': { other: '{count} işten “{label}” etiketi çıkarıldı' },
  'projects.menu.estimateTyped': 'Tahmini {value} yap',
  'projects.menu.estimatePlaceholder': 'Örneğin 2 sa, 90 dk, 1:30',
  'projects.menu.estimateUnread': 'Örneğin 6 sa ya da 1 sa 30 dk yazın',
  'projects.bulk.estimated': { other: '{count} işe {value} tahmin verildi' },
  'projects.bulk.unestimated': { other: '{count} işin tahmini kaldırıldı' },
  'projects.bulk.estimateOldServer':
    'Sunucu hâlâ güncelleniyor ve tahmini tek tek alıyor. Biraz sonra yeniden deneyin.',
  'shortcuts.projects.setStatus': 'Odaktaki işin ya da seçilenlerin durumu',
  'shortcuts.projects.setPriority': 'Odaktaki işin ya da seçilenlerin önceliği',
  'shortcuts.projects.setAssignee': 'Odaktaki işin ya da seçilenlerin atanan kişisi',
  'shortcuts.projects.setLabels': 'Odaktaki işin ya da seçilenlerin etiketleri',
  'shortcuts.projects.setEstimate': 'Odaktaki işin ya da seçilenlerin tahmini',
};
