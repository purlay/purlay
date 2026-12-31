/**
 * List'in sütunlarının altındaki hesabın sözleri (D-457 F8, D-542), `tr.ts`ye yayılır: her hesabın menüdeki
 * ve sayısının yanındaki adı, ekran okuyucunun hücreden duyduğu.
 */
import type { fieldCalcsEn } from './field-calcs-en';

type Words = { readonly [K in keyof typeof fieldCalcsEn]: string };

export const fieldCalcsTr: Words = {
  'projects.fields.calc.none': 'Yok',
  'projects.fields.calc.sum': 'Toplam',
  'projects.fields.calc.average': 'Ortalama',
  'projects.fields.calc.min': 'En az',
  'projects.fields.calc.max': 'En çok',
  'projects.fields.calc.filled': 'Dolu',
  'projects.fields.calc.empty': 'Boş',
  'projects.fields.calc.own.status': 'Biten payı',
  'projects.fields.calc.own.assignee': 'Kişi sayısı',
  'projects.fields.calc.own.due': 'Geciken',
  'projects.fields.calc.choose': 'Hesapla',
  'projects.fields.calc.menu': '{name} hesabı',
  'projects.fields.calc.cell': '{name}: {words}',
  'projects.fields.calc.noValue': 'değer yok',
  'projects.fields.calc.said': '{name}: {calc}',
};
