/** Projenin iş şablonlarının Türkçesi (D-516), `tr.ts`ye yayılır: Yeni iş'teki seçim, şablon kaydetme ve Şablonlar penceresi. */
import type { itemTemplatesEn } from './item-templates-en';

type Words = {
  readonly [K in keyof typeof itemTemplatesEn]: (typeof itemTemplatesEn)[K] extends string
    ? string
    : { readonly other: string };
};

export const itemTemplatesTr: Words = {
  'projects.itemTemplates.title': 'İş şablonları',
  'projects.itemTemplates.open': 'İş şablonları…',
  'projects.itemTemplates.about':
    'Yeni işler bunlardan başlar. Şablonu değiştirmek, ondan oluşturulmuş işleri değiştirmez.',
  'projects.itemTemplates.group': 'Şablonlar',
  'projects.itemTemplates.use': 'Kullan',
  'projects.itemTemplates.useNamed': 'Kullan: “{name}”',
  'projects.itemTemplates.under': { other: '{count} alt iş' },
  'projects.itemTemplates.full': 'Bir projede en çok {max} şablon olur. Yenisi için birini silin.',
  'projects.itemTemplates.fromItem': 'Bir işten oluştur',
  'projects.itemTemplates.pickItem': 'Şablonu oluşturulacak iş',
  'projects.itemTemplates.whoChanges': 'Bunları proje sorumlusu ve yöneticiler değiştirir',
  'projects.itemTemplates.leadUses':
    'Bunu yalnızca proje sorumlusu ya da bir yönetici kullanabilir',
  'projects.itemTemplates.none': 'Henüz şablon yok',
  'projects.itemTemplates.noneManager':
    'Tam istediğiniz gibi hazırlanmış bir iş seçin: açıklaması, etiketleri ve alt işleri sonrakilerin başlangıcı olur.',
  'projects.itemTemplates.noneYetToKeep':
    'Şablon bir işten oluşturulur. Projeye önce bir iş ekleyin, sonra onu buradan ya da kendi menüsünden şablon yapın.',
  'projects.itemTemplates.noneMember':
    'Şablonu proje sorumlusu ya da bir yönetici, bir işten oluşturur. Oluşturulunca burada ve Yeni iş’in altında görünür.',
  'projects.itemTemplates.failed': 'Şablonlar okunamadı',
  'projects.itemTemplates.loading': 'Şablonlar okunuyor',
  'projects.itemTemplates.rowMenu': '“{name}” işlemleri',
  'projects.itemTemplates.edit': 'Düzenle…',
  'projects.itemTemplates.replace': 'Bir işle değiştir…',
  'projects.itemTemplates.replacePick': '“{name}” yerine geçecek iş',
  'projects.itemTemplates.replaceTitle': '“{name}” değiştirilsin mi?',
  'projects.itemTemplates.replaceAbout':
    'Şablonun adı kalır, içindekilerin hepsi değişir. Ondan oluşturulmuş işler olduğu gibi kalır.',
  'projects.itemTemplates.goes': 'Gidecek olan',
  'projects.itemTemplates.comes': 'Yerine gelecek olan',
  'projects.itemTemplates.replaceConfirm': 'Şablonu değiştir',
  'projects.itemTemplates.changedShown':
    'Bu şablonu bu sırada başka biri değiştirdi. Gidecek olan yukarıda yenilendi.',
  'projects.itemTemplates.replaceGone': 'Bu şablon bu sırada silindi.',
  'projects.itemTemplates.delete': 'Sil…',
  'projects.itemTemplates.deleteTitle': 'Bu şablon silinsin mi?',
  'projects.itemTemplates.deleteBody':
    '“{name}” projedeki herkes için silinir. Ondan oluşturulmuş işler olduğu gibi kalır.',
  'projects.itemTemplates.deleteConfirm': 'Şablonu sil',
  'projects.itemTemplates.deleted': '“{name}” silindi',
  'projects.itemTemplates.replaced': '“{name}” artık {key} işinden başlıyor',
  'projects.itemTemplates.moved': '“{name}” {count} şablon içinde {place}. sıraya taşındı',
  'projects.itemTemplates.notChanged': 'Şablon değiştirilemedi.',
  'projects.itemTemplates.changedByAnother':
    'Bu şablonu bu sırada başka biri değiştirdi, sizin değişikliğiniz kaydedilmedi.',
  'projects.itemTemplates.changedKept':
    'Bu şablonu bu sırada başka biri değiştirdi, onun değişiklikleri görünüyor. Yazdıklarınız duruyor; korumak için yeniden kaydedin.',
  'projects.itemTemplates.deletedMeanwhile':
    'Bu şablonu bu sırada biri sildi. Yazdıklarınız kopyalayabilmeniz için burada duruyor.',
  'projects.itemTemplates.deletedAlready': 'Bu şablon silinmiş.',
  'projects.itemTemplates.underGone':
    'Adını değiştirdiğiniz alt işler artık bu şablonda yok: {titles}',
  'projects.itemTemplates.notDeleted': 'Şablon silinemedi.',
  'projects.itemTemplates.notMoved': 'Sıra değiştirilemedi.',
  'projects.itemTemplates.back': 'Tüm şablonlar',
  'projects.itemTemplates.editTitle': 'Şablonu düzenle',
  'projects.itemTemplates.editAbout': 'Ondan oluşturulmuş işler olduğu gibi kalır.',
  'projects.itemTemplates.itemPart': 'Oluşturacağı iş',
  'projects.itemTemplates.alsoHeld': 'Bu şablonda ayrıca var: {things}',
  'projects.itemTemplates.dueAfter': 'Son tarih',
  'projects.itemTemplates.daysAfter': 'gün, kullanıldığı günden sonra',
  'projects.itemTemplates.dueNone': 'Tarih yok',
  'projects.itemTemplates.underPart': 'Alt işler',
  'projects.itemTemplates.underTitle': '{place}. alt işin başlığı',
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
  'projects.itemTemplates.savedOpen': 'Şablonlar',
  'projects.itemTemplates.notSaved': 'Şablon kaydedilemedi.',
  'projects.itemTemplates.tooManyUnder':
    'Bir şablonda en çok {max} alt iş olur, bu işin {count} alt işi var.',
  'projects.itemTemplates.startsOn':
    'Şablon bunu {day} tarihinde başlatır. O günü veya sonrasını seçin.',
  'projects.itemTemplates.tooLong':
    'Bu işin açıklamaları birlikte saklanamayacak kadar uzun. Birini kısaltıp yeniden deneyin.',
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
  'projects.itemTemplates.brings.start': 'başlangıç tarihi {day}',
  'projects.itemTemplates.days.same': 'Tarihler: kullanıldığı gün',
  'projects.itemTemplates.days.after': { other: 'Tarihler: kullanıldığı günden {count} gün sonra' },
  'projects.itemTemplates.days.range': {
    other: 'Tarihler: kullanıldığı günden {first}–{count} gün sonra',
  },
  'projects.itemTemplates.openFailed': 'Şablon açılamadı',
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
