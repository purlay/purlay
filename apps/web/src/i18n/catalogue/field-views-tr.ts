/**
 * List'in bir projenin kendi alanlarına göre süzülme, gruplanma ve sıralanma sözleri (D-457, F6), `tr.ts`ye yayılır. Sözcükler
 * onaylanan prototipinkidir; alanın kendi değerleri (Boş, Kimse, Evet, Hayır) hücrelerin sözleridir (`field-cells-tr.ts`).
 */
import type { fieldViewsEn } from './field-views-en';

type Words = { readonly [K in keyof typeof fieldViewsEn]: string };

export const fieldViewsTr: Words = {
  'projects.fieldViews.heading': 'Alanlar',
  'projects.fieldViews.groupNote':
    'Çoklu seçim, sayı, tarih, metin, bağlantı ve e-posta alanlarına göre sıralanır, gruplanmaz.',
  'projects.fieldViews.sortEmptyLast': 'Boş değerler her iki yönde de sonda kalır.',

  'projects.fieldViews.filled': 'Dolu',
  'projects.fieldViews.atLeast': 'En az',
  'projects.fieldViews.atMost': 'En çok',
  'projects.fieldViews.atLeastOf': '{field}: en az',
  'projects.fieldViews.atMostOf': '{field}: en çok',
  'projects.fieldViews.reversed': 'En az, en çoktan büyük olamaz',
  'projects.fieldViews.date.past': 'Geçmiş',
  'projects.fieldViews.date.today': 'Bugün',
  'projects.fieldViews.date.this_week': 'Bu hafta',
  'projects.fieldViews.date.next_week': 'Gelecek hafta',
  'projects.fieldViews.date.this_month': 'Bu ay',
};
