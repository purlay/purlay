/** İşlerin çöp kutusunun Türkçesi (D-508), `tr.ts`ye yayılır: silme bildirimi, Çöp kutusu sayfası, soruları ve denetim kaydı. */
import type { trashEn } from './trash-en';

type Words = {
  readonly [K in keyof typeof trashEn]: (typeof trashEn)[K] extends string
    ? string
    : { readonly other: string };
};

export const trashTr: Words = {
  'projects.trash.title': 'Çöp kutusu',
  'projects.trash.kept': 'Silinen işler {days} gün burada durur, sonra kalıcı olarak silinir',
  'projects.trash.items': { other: '{count} iş' },
  'projects.trash.archived':
    'Bu proje arşivde: arşivden çıkarılana kadar buradan bir iş geri getirilemez ve kalıcı olarak silinemez.',
  'projects.trash.whoRestores':
    'Başkasının sildiği işi proje sorumlusu ya da bir yönetici geri getirir.',
  'projects.trash.whoRestoresNoProject': 'Başkasının sildiği işi bir yönetici geri getirir.',
  'projects.trash.column.item': 'İş',
  'projects.trash.column.deletedBy': 'Silen',
  'projects.trash.column.deletedAt': 'Silinme',
  'projects.trash.column.left': 'Kalan süre',
  'projects.trash.under': { other: 've altındaki {count} iş' },
  'projects.trash.left': { other: '{count} gün' },
  'projects.trash.leftToday': 'Bugün',
  'projects.trash.leftSaid': { other: '{count} gün kaldı' },
  'projects.trash.leftTodaySaid': 'Bugün kalıcı olarak silinir',
  'projects.trash.restore': 'Geri getir',
  'projects.trash.restoreItem': '“{title}” işini geri getir',
  'projects.trash.purge': 'Kalıcı olarak sil',
  'projects.trash.purgeItem': '“{title}” işini kalıcı olarak sil',
  'projects.trash.purgeTitle': 'Bu iş kalıcı olarak silinsin mi?',
  'projects.trash.purgeBody': '“{title}” herkes için silinir. Bu geri alınamaz.',
  'projects.trash.purgeBodyUnder': {
    other: '“{title}” ve altındaki {count} iş herkes için silinir. Bu geri alınamaz.',
  },
  'projects.trash.purged': 'Kalıcı olarak silindi',
  'projects.trash.purgeFailed': 'Silinmedi.',
  'projects.trash.purgeUnknown':
    'Yanıt gelmediği için işin kalıcı olarak silinip silinmediği bilinmiyor. Bağlantınızı kontrol edip çöp kutusuna bakın.',
  'projects.trash.empty': 'Çöp kutusunu boşalt',
  'projects.trash.emptyTitle': 'Çöp kutusu boşaltılsın mı?',
  'projects.trash.emptyBody': {
    other: '{count} iş herkes için kalıcı olarak silinir. Bu geri alınamaz.',
  },
  'projects.trash.emptying': 'Çöp kutusu boşaltılıyor…',
  'projects.trash.emptied': {
    other: 'Çöp kutusu boşaltıldı: {count} iş kalıcı olarak silindi',
  },
  'projects.trash.emptyFailed': 'Çöp kutusu sonuna kadar boşaltılamadı.',
  'projects.trash.emptyUnknown':
    'Yanıt gelmediği için çöp kutusunun boşaltılıp boşaltılmadığı bilinmiyor. Bağlantınızı kontrol edip yeniden bakın.',
  'projects.trash.none.title': 'Çöp kutusu boş',
  'projects.trash.none.body': 'Bu projeden silinen işler burada görünür ve geri getirilebilir.',
  'projects.trash.none.bodyNoProject':
    'Projesi olmayan işler silinince burada görünür ve geri getirilebilir.',
  'projects.trash.none.back': 'Projeye dön',
  'projects.trash.none.backNoProject': 'İşlere dön',
  'projects.trash.guest.title': 'Misafirler çöp kutusunu görmez',
  'projects.trash.guest.body': 'Çöp kutusu çalışma alanının üyelerine açıktır.',
  'projects.trash.error': 'Çöp kutusu yüklenemedi',
  'projects.trash.loading': 'Çöp kutusu yükleniyor',
  'projects.trash.more': 'Daha fazla yükle',
  'projects.trash.loadingMore': 'Yükleniyor…',
  'projects.trash.moreFailed': 'Kalanlar yüklenemedi.',
  'projects.trash.moved': 'Çöp kutusuna taşındı',
  'projects.trash.movedUnder': { other: 'Altındaki {count} işle birlikte çöp kutusuna taşındı' },
  'projects.trash.movedMany': { other: '{count} iş çöp kutusuna taşındı' },
  'projects.trash.movedManyUnder': { other: 'Altlarındaki {count} işle birlikte' },
  'projects.trash.alreadyMany': { other: '{count} iş zaten silinmiş' },
  'projects.trash.unsureOf': '{items} için yanıt gelmedi; silinmiş olabilir',
  'projects.trash.restoreUnsureOf': '{items} için yanıt gelmedi; geri getirilmiş olabilir',
  'projects.trash.unsureFailed': 'Yine de silinmiş olabilir: {items}',
  'projects.trash.restoreUnsureFailed': 'Yine de geri getirilmiş olabilir: {items}',
  'projects.trash.noneKnown': 'Bağlantı kesildi',
  'projects.trash.noneMoved': 'Hiçbir iş silinmedi',
  'projects.trash.notMoved': 'Silinemeyenler: {items}. {reason}',
  'projects.trash.restored': 'Geri getirildi',
  'projects.trash.restoredUnder': { other: 'Altındaki {count} işle birlikte geri getirildi' },
  'projects.trash.restoredMany': { other: '{count} iş geri getirildi' },
  'projects.trash.noneRestored': 'Hiçbir iş geri getirilmedi',
  'projects.trash.notRestored': 'Geri getirilemeyenler: {items}. {reason}',
  'projects.trash.progressRestore': '{total} işten {done} tanesi geri getirildi…',
  'projects.trash.toTop':
    'Artık projesinin en üst düzeyinde: altında olduğu iş onu yeniden alamıyor.',
  'projects.trash.linksDropped': {
    other: 'İşler birbirini beklemesin diye {count} engelleme bağlantısı kaldırıldı',
  },
  'projects.trash.isIn': '“{title}” çöp kutusunda',
  'projects.trash.isInShort': 'Çöp kutusunda',
  'projects.trash.deletedOn': 'Silinme: {when}.',
  'projects.trash.open': 'Çöp kutusunu aç',
  'projects.trash.restoreFailed': 'Geri getirilemedi.',
  'projects.trash.restoreUnknown':
    'Yanıt gelmediği için işin geri getirilip getirilmediği bilinmiyor. Bağlantınızı kontrol edip çöp kutusuna bakın.',
  'projects.trash.notThere':
    'Artık çöp kutusunda değil: geri getirilmiş ya da kalıcı olarak silinmiş.',
  'audit.action.project.trash_emptied': {
    other: '{actor} bir projenin çöp kutusunu boşalttı: {count} iş kalıcı olarak silindi',
  },
  'audit.action.project.trash_emptiedNone': {
    other: '{actor} projesiz işlerin çöp kutusunu boşalttı: {count} iş kalıcı olarak silindi',
  },
  'audit.kind.project.trash_emptied': 'Çöp kutusu boşaltıldı',
};
