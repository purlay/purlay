/**
 * Bir projenin kendi alanlarını yapma, değiştirme ve silme sözleri (D-457, F4), `tr.ts`ye yayılır. Terimler onaylanan
 * prototipinkidir: Alan, Seçim, Çoklu seçim, Onay kutusu, Bağlantı; renk adları panonun sözlüğündendir.
 */
import type { fieldsEn } from './fields-en';

type Words = {
  readonly [K in keyof typeof fieldsEn]: (typeof fieldsEn)[K] extends string
    ? string
    : { readonly other: string };
};

export const fieldsTr: Words = {
  'projects.fields.kind.select': 'Seçim',
  'projects.fields.kind.select.about': 'Listeden bir seçenek',
  'projects.fields.kind.multi_select': 'Çoklu seçim',
  'projects.fields.kind.multi_select.about': 'Listeden birkaç seçenek',
  'projects.fields.kind.number': 'Sayı',
  'projects.fields.kind.number.about': 'Sayı, para ya da yüzde',
  'projects.fields.kind.date': 'Tarih',
  'projects.fields.kind.date.about': 'Bir gün',
  'projects.fields.kind.person': 'Kişi',
  'projects.fields.kind.person.about': 'Çalışma alanından biri',
  'projects.fields.kind.checkbox': 'Onay kutusu',
  'projects.fields.kind.checkbox.about': 'Evet ya da hayır',
  'projects.fields.kind.text': 'Metin',
  'projects.fields.kind.text.about': 'Tek satır yazı',
  'projects.fields.kind.url': 'Bağlantı',
  'projects.fields.kind.url.about': 'Bir web adresi',
  'projects.fields.kind.email': 'E-posta',
  'projects.fields.kind.email.about': 'Bir e-posta adresi',
  'projects.fields.group.choices': 'Seçenekler',
  'projects.fields.group.numbersDates': 'Sayı ve tarih',
  'projects.fields.group.people': 'Kişi ve iletişim',
  'projects.fields.group.text': 'Yazı',

  'projects.fields.add': 'Alan ekle',
  'projects.fields.kindMenu': 'Alan türü',
  'projects.fields.used': '{used}/{max} alan kullanılıyor',
  'projects.fields.limit':
    'Bu projede {max} alanın hepsi kullanılıyor. Yeni bir alan için önce birini silin.',
  'projects.fields.manage': 'Alanları yönet…',
  'projects.fields.unavailable':
    'Alan penceresi açılmadı. Bağlantınızı kontrol edip tekrar deneyin.',

  'projects.fields.popover.title': 'Bu projenin alanları',
  'projects.fields.popover.none': 'Henüz alan yok.',
  'projects.fields.popover.full': 'Sınıra ulaşıldı',
  'projects.fields.popover.readOnly': 'Alanları proje sorumlusu, sahipler ve yöneticiler düzenler.',
  'projects.fields.rowMenu': '{name} alanı için seçenekler',
  'projects.fields.edit': 'Alanı düzenle…',
  'projects.fields.delete': 'Alanı sil…',

  'projects.fields.dialog.titleCreate': 'Yeni alan',
  'projects.fields.dialog.titleEdit': 'Alanı düzenle',
  'projects.fields.dialog.aboutCreate':
    'Projedeki her işte görünür; List’te sütun, panelde satır olur.',
  'projects.fields.dialog.aboutEdit': 'Ad, biçim ve seçenekler her işte birden değişir.',
  'projects.fields.dialog.kind': 'Tür',
  'projects.fields.dialog.kindLocked': 'Tür sonradan değişmez',
  'projects.fields.dialog.name': 'Ad',
  'projects.fields.dialog.namePlaceholderNumber': 'Sözleşme bedeli',
  'projects.fields.dialog.personNote':
    'Kişi alanı işi kime atadığınızı değiştirmez; İşlerim yalnız atanan kişiyi gösterir.',
  'projects.fields.dialog.save': 'Kaydet',
  'projects.fields.dialog.add': 'Alanı ekle',
  'projects.fields.dialog.saving': 'Kaydediliyor…',

  'projects.fields.problem.empty': 'Alana bir ad verin',
  'projects.fields.problem.taken':
    'Bu projede “{name}” alanı var; büyük-küçük harf ve İ/ı farkı ayrı ad saymaz',
  'projects.fields.problem.unfit': 'Bu ad, karakterleri düzenlenince çok uzun kalıyor',

  'projects.fields.number.format': 'Biçim',
  'projects.fields.number.plain': 'Sayı',
  'projects.fields.number.currency': 'Para',
  'projects.fields.number.percent': 'Yüzde',
  'projects.fields.number.unit': 'Para birimi',
  'projects.fields.number.other': 'Diğer…',
  'projects.fields.number.search': 'Kod ya da ada göre ara',
  'projects.fields.number.noCurrency': 'Uyan para birimi yok',
  'projects.fields.number.decimals': 'Ondalık',
  'projects.fields.number.decimalsLabel': 'Ondalık basamak',
  'projects.fields.number.preview': 'Örnek',
  'projects.fields.number.note':
    'Biçim ve ondalık sonradan değişebilir; girilen değerler olduğu gibi kalır.',

  'projects.fields.options.title': 'Seçenekler',
  'projects.fields.options.count': '{used}/{max}',
  'projects.fields.options.add': 'Seçenek ekle',
  'projects.fields.options.hint':
    'Sırayı tutup sürükleyerek ya da seçenekteyken Alt+↑ ↓ ile değiştirin. Bu sıra gruplamada ve sıralamada kullanılır.',
  'projects.fields.option.placeholder': 'Seçenek {at}',
  'projects.fields.option.label': 'Seçenek {at} / {count}',
  'projects.fields.option.colour': 'Renk: {tone}',
  'projects.fields.option.colourMenu': '{name} rengi',
  'projects.fields.option.remove': '{name} seçeneğini sil',
  'projects.fields.option.moved': '{name} {place}. sıraya taşındı',
  'projects.fields.option.nameless': 'Seçenek {at}',
  'projects.fields.option.problem.empty': 'Seçeneğe bir ad verin ya da ✕ ile silin',
  'projects.fields.option.problem.repeated': 'Bu alanda aynı adda bir seçenek var',
  'projects.fields.option.problem.unfit': 'Bu ad, karakterleri düzenlenince çok uzun kalıyor',
  'projects.fields.option.used': {
    other: '“{name}” {count} işte seçili. Kaydedince bu işlerden de kalkar, geri alınamaz.',
  },
  'projects.fields.option.keep': 'Vazgeç',
  'projects.fields.option.confirmRemove': 'Seçeneği sil',

  'projects.fields.deleteTitle': '“{name}” alanı silinsin mi?',
  'projects.fields.deleteSome': {
    other: 'Alan ve {count} işteki değeri silinecek. Bu geri alınamaz.',
  },
  'projects.fields.deleteNone':
    'Henüz hiçbir işte bu alanda değer yok. Alan silinecek, bu geri alınamaz.',
  'projects.fields.deleteConfirm': 'Alanı sil',

  'projects.fields.done.created': '“{name}” alanı eklendi',
  'projects.fields.done.madeEarlier': '“{name}” alanı zaten oluşturulmuştu',
  'projects.fields.done.madeEarlierKept':
    'İlk istediğiniz haliyle duruyor. Sonradan değiştirdikleriniz Yeni alan’da saklanıyor.',
  'projects.fields.done.madeEarlierAsFirst': 'İlk istediğiniz haliyle duruyor.',
  'projects.fields.done.saved': '“{name}” alanı kaydedildi',
  'projects.fields.done.deleted': '“{name}” alanı silindi',

  'projects.fields.failure.optionTaken': 'Bu alanın başka bir seçeneği bu adlardan birini taşıyor.',
  'projects.fields.failure.limit': 'Bir projede en çok {max} alan olur. Önce birini silin.',
  'projects.fields.failure.optionsLimit': 'Bir alanda en çok {max} seçenek olur.',
  'projects.fields.failure.changed':
    'Projenin alanları bu arada değişti ve yeniden okundu. Bakıp yeniden deneyin.',
  'projects.fields.failure.save': 'Alan kaydedilemedi.',
  'projects.fields.failure.delete': 'Alan silinemedi.',
};
