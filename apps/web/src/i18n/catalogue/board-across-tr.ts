/** Panonun sütunlarını kesen gruplar arasında taşınan kartın sözleri (D-542), `tr.ts`ye yayılır. */
import type { boardAcrossEn } from './board-across-en';

type Words = {
  readonly [K in keyof typeof boardAcrossEn]: (typeof boardAcrossEn)[K] extends string
    ? string
    : { readonly one?: string; readonly other: string };
};

export const boardAcrossTr: Words = {
  'projects.board.across.addTo': '{group} grubuna iş ekle',
  'projects.board.across.moveTo': 'Gruba taşı',
  'projects.board.across.movedTo': '{key}, {group} grubuna taşındı',
  'projects.board.across.movedBoth': '{key}, {group} grubunda {column} sütununa taşındı',
  'projects.board.across.bulkMovedTo': { other: '{count} iş {group} grubuna taşındı' },
  'projects.board.across.bulkMovedBoth': {
    other: '{count} iş {group} grubunda {column} sütununa taşındı',
  },
  'projects.board.across.cantGo': '{group} grubuna gidemez: {reason}',
  'projects.board.across.manyLabels': 'birden çok etiketi var',
  'projects.board.across.former': 'eski bir üyeye yeni iş verilemez',
  'projects.board.across.place': 'yeri “Başka bir işin altına taşı…” ile değişir',
  'projects.board.across.readOnly': 'burada artık değişiklik yapamazsınız',
  'projects.board.across.oneField': 'birlikte taşınan kartların bir kerede tek alanı değişir',
  'projects.board.across.carrying':
    '{key} taşınıyor: {column}, {group}. Ok tuşları taşır, Enter bırakır, Escape yerine koyar.',
  'projects.board.across.over': '{column}, {group}',
  'projects.board.across.putBack': '{key} eski yerinde',
  'projects.board.across.drop': 'bırakır',
  'projects.board.across.back': 'yerine koyar',
  'shortcuts.projects.carry': 'Odaktaki kartı başka bir gruba ya da sütuna taşı',
  'shortcuts.projects.carryScope': 'Alt gruplamalı panoda',
};
