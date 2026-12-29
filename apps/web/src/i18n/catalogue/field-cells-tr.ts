/**
 * Bir projenin alanlarının List sütunlarında ve iş panelinde gösterilip yerinde düzenlenme sözleri (D-457, D-458, F5), `tr.ts`ye
 * yayılır. Sözcükler onaylanan prototipinkidir: Boş, Kimse, Evet/Hayır, ayrıldı.
 */
import type { fieldCellsEn } from './field-cells-en';

type Words = {
  readonly [K in keyof typeof fieldCellsEn]: (typeof fieldCellsEn)[K] extends string
    ? string
    : { readonly other: string };
};

export const fieldCellsTr: Words = {
  'projects.work.field.fields': 'bir alan',

  'projects.fields.hint.select': 'Seçenek seç',
  'projects.fields.hint.multi_select': 'Seçenek ekle',
  'projects.fields.hint.amount': 'Tutar gir',
  'projects.fields.hint.rate': 'Oran gir',
  'projects.fields.hint.number': 'Sayı gir',
  'projects.fields.hint.date': 'Tarih seç',
  'projects.fields.hint.person': 'Kişi seç',
  'projects.fields.hint.checkbox': 'İşaretle',
  'projects.fields.hint.text': 'Metin yaz',
  'projects.fields.hint.url': 'Bağlantı ekle',
  'projects.fields.hint.email': 'E-posta ekle',

  'projects.fields.value.none': 'Boş',
  'projects.fields.value.nobody': 'Kimse',
  'projects.fields.value.left': '{name} (eski üye)',
  'projects.fields.value.yes': 'Evet',
  'projects.fields.value.no': 'Hayır',
  'projects.fields.value.more': { other: 've {count} seçenek daha' },

  'projects.fields.open.url': 'Bağlantıyı aç',
  'projects.fields.open.email': 'E-posta yaz',

  'projects.fields.editor.name': '{key} {field}',
  'projects.fields.editor.clear': 'Seçimi kaldır',
  'projects.fields.editor.options': 'Seçenekleri düzenle…',
  'projects.fields.editor.find': 'Seçenek bul',
  'projects.fields.editor.none': 'Bu alanın henüz seçeneği yok',
  'projects.fields.editor.noMatch': 'Bu adla seçenek yok',
  'projects.fields.editor.found': { other: '{count} seçenek' },
  'projects.fields.editor.gone': '“{option}” seçeneği {field} alanından kaldırıldı.',
  'projects.fields.editor.goneMany': { other: '{field} alanından {count} seçenek kaldırıldı.' },
  'projects.fields.editor.save': 'kaydeder',
  'projects.fields.editor.cancel': 'vazgeçer',

  'projects.fields.problem.number': 'Bir sayı yazın: 412500 ya da 412.500,50 (ondalık virgülle)',
  'projects.fields.problem.tooBig': 'Ondalıktan önce en çok 11 basamak olabilir',
  'projects.fields.problem.decimals': 'En çok 4 ondalık olabilir',
  'projects.fields.problem.url': 'http:// ya da https:// ile başlayan bir adres yazın',
  'projects.fields.problem.email': 'ad@alan.com biçiminde bir adres yazın',
  'projects.fields.problem.text': 'Tek satırda en çok {max} karakter olabilir',

  'projects.fields.save.set': '{key} {field} alanı {value} olarak değişti',
  'projects.fields.save.cleared': '{key} {field} alanı boşaltıldı',
  'projects.fields.save.unsent': '{key} {field} alanı kaydedilemedi. Bağlantınızı denetleyin.',
  'projects.fields.save.dropped': '{key} {field} alanı kaydedilmedi',

  'projects.fields.conflict.changed':
    '{name} siz düzenlerken {field} alanını {value} olarak değiştirdi.',
  'projects.fields.conflict.cleared': '{name} siz düzenlerken {field} alanını boşalttı.',
  'projects.fields.conflict.mineCleared': '{field} alanını boşaltmanız kaydedilmedi.',
  'projects.fields.conflict.gone': '{name} siz düzenlerken bu işi değiştirdi; bu alan artık yok.',
  'projects.fields.conflict.selfField': '{field} alanı',
  'projects.fields.conflict.selfGone': 'Siz düzenlerken bu iş değişti; bu alan artık yok.',
  'projects.fields.conflict.mineGone': 'Bu alana yaptığınız değişiklik kaydedilmedi.',

  'projects.fields.panel.title': 'Alanlar',
  'projects.fields.panel.invite':
    'Bu projenin kendi alanı yok. Müşteri, bedel, onay gibi bilgileri her işte tutmak için alan ekleyin.',
};
