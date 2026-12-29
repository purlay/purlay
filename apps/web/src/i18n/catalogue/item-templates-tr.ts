/** Projenin iş şablonlarının Türkçesi (D-516), `tr.ts`ye yayılır: Yeni iş'teki seçim ve şablon kaydetme. */
import type { itemTemplatesEn } from './item-templates-en';

type Words = {
  readonly [K in keyof typeof itemTemplatesEn]: (typeof itemTemplatesEn)[K] extends string
    ? string
    : { readonly other: string };
};

export const itemTemplatesTr: Words = {
  'projects.itemTemplates.group': 'Şablonlar',
  'projects.itemTemplates.under': { other: '{count} alt iş' },
  'projects.itemTemplates.save': 'Şablonu kaydet',
  'projects.itemTemplates.saveTitle': 'Şablon olarak kaydet',
  'projects.itemTemplates.saveAbout': 'Bu projede yeni işler ondan başlayabilir.',
  'projects.itemTemplates.saveAsTemplate': 'Şablon olarak kaydet…',
  'projects.itemTemplates.name': 'Şablonun adı',
  'projects.itemTemplates.nameTaken': 'Bu projede bu adda bir şablon zaten var.',
  'projects.itemTemplates.nameTooLong': 'Şablon adı en çok {max} karakter olur.',
  'projects.itemTemplates.nameEmpty': 'Şablona bir ad verin.',
  'projects.itemTemplates.keeps': 'Alınır',
  'projects.itemTemplates.leaves': 'Alınmaz',
  'projects.itemTemplates.keeps.title': 'Başlık',
  'projects.itemTemplates.keeps.description': 'açıklama',
  'projects.itemTemplates.keeps.type': 'tür',
  'projects.itemTemplates.keeps.status': 'durum',
  'projects.itemTemplates.keeps.priority': 'öncelik',
  'projects.itemTemplates.keeps.assignee': 'Atanan kişi',
  'projects.itemTemplates.keeps.fields': 'Alanlar',
  'projects.itemTemplates.keeps.dates': 'Tarihler, kullanıldığı günden sonraki gün sayısı olarak',
  'projects.itemTemplates.leavesList':
    'Yorumlar, dosyalar, takip edenler ve başka işlere bağlantılar',
  'projects.itemTemplates.leavesDone': 'Bitmiş alt işler açık olarak başlar.',
  'projects.itemTemplates.saved': '“{name}” şablon olarak kaydedildi',
  'projects.itemTemplates.notSaved': 'Şablon kaydedilemedi.',
  'projects.itemTemplates.tooManyUnder':
    'Bir şablonda en çok {max} alt iş olur, bu işin {count} alt işi var.',
  'projects.itemTemplates.choose': 'Şablon kullan',
  'projects.itemTemplates.chosen': 'Şablon: {name}',
  'projects.itemTemplates.filled': 'Alanlar “{name}” şablonundan dolduruldu.',
  'projects.itemTemplates.emptied': 'Şablon kaldırıldı.',
  'projects.itemTemplates.chooseNone': 'Şablon yok',
  'projects.itemTemplates.readFailed': 'Bu şablon okunamadı. Yeniden ya da başka birini seçin.',
  'projects.itemTemplates.gone':
    'Bu şablon silinmiş. Başka birini seçin ya da şablonsuz devam edin.',
  'projects.itemTemplates.brings': 'Şablondan ayrıca gelir: {things}',
  'projects.itemTemplates.brings.labels': { other: '{count} etiket' },
  'projects.itemTemplates.brings.fields': { other: '{count} alan' },
  'projects.itemTemplates.brings.estimate': '{time} tahmin',
  'projects.itemTemplates.brings.start': 'başlangıç tarihi',
  'projects.itemTemplates.madeEarlier': '{item} zaten oluşturulmuştu',
  'projects.itemTemplates.madeEarlierKept':
    'Önceki yazdıklarınızı taşıyor. Sonradan değiştirdikleriniz Yeni iş penceresinde duruyor.',
  'projects.itemTemplates.addedUnder': { other: '{item} ve {count} alt iş eklendi' },
  'projects.itemTemplates.left': 'Projede artık olmadığı için alınmadı: {things}.',
  'projects.itemTemplates.left.type': { other: '{count} tür' },
  'projects.itemTemplates.left.status': { other: '{count} durum' },
  'projects.itemTemplates.left.label': { other: '{count} etiket' },
  'projects.itemTemplates.left.field': { other: '{count} alan' },
  'projects.itemTemplates.left.option': { other: '{count} seçenek' },
  'projects.itemTemplates.left.person': { other: '{count} kişi' },
};
