/**
 * Bir projenin alanlarının Pano'daki sözleri (D-457, F7), `tr.ts`ye yayılır: kartların gösterdiği alanlar (Kart seçenekleri) ve
 * bir seçim alanına göre sütunlar; sütunlar arasında taşınan kart alanın değerini değiştirir.
 */
import type { fieldBoardEn } from './field-board-en';

type Words = {
  readonly [K in keyof typeof fieldBoardEn]: (typeof fieldBoardEn)[K] extends string
    ? string
    : { readonly one: string; readonly other: string };
};

export const fieldBoardTr: Words = {
  'projects.board.cardFieldsHeading': 'Bu projenin alanları ({count}/{max})',
  'projects.board.cardFieldsNote': 'Bu görünüme özel. Boş bir değer kartta yer kaplamaz.',
  'projects.board.cardField': '{field}: {value}',
  'projects.board.emptyOption': 'Boş',
  'projects.bulk.fieldSet': {
    one: '{count} işin {field} alanı {value} oldu',
    other: '{count} işin {field} alanı {value} oldu',
  },
  'projects.bulk.fieldCleared': {
    one: '{count} işin {field} alanı boşaltıldı',
    other: '{count} işin {field} alanı boşaltıldı',
  },
};
