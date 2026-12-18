/**
 * İşlerim ekranının Türkçesi (plan G4, D-386, İşlerim tasarım tanımı v1 §9b), `tr.ts`ye yayılır. Terimler tasarımın
 * sözlüğündendir: Planlanacak, Bugün yap, Gelecek hafta yap, Sonra yap; "Projesiz" ve "Genel bakış" ürünün terimleridir.
 */
import type { myWorkEn } from './my-work-en';

type Words = {
  readonly [K in keyof typeof myWorkEn]: (typeof myWorkEn)[K] extends string
    ? string
    : { readonly other: string };
};

export const myWorkTr: Words = {
  'projects.mine.title': 'İşlerim',
  'shortcuts.projects.moveTo': 'Odaktaki işi İşlerim’deki başka bir bölüme taşı',
  'projects.mine.navCount': { other: '{count} açık iş' },
  'projects.mine.lede.open': 'açık',
  'projects.mine.lede.overdue': 'gecikmiş',
  'projects.mine.lede.dueToday': 'bugün bitmeli',
  'projects.mine.workspaceDay': 'Çalışma alanı günü: {day}, {place}',
  'projects.mine.workspaceDayTip':
    'Gecikti ve Bugün, çalışma alanının {zone} saatindeki gününe göre okunur; herkes için aynı gündür.',
  'projects.mine.tab.list': 'Liste',
  'projects.mine.search': 'İşlerimde ara',
  'projects.mine.hint.move': 'Taşı',
  'projects.mine.hint.step': 'Bir sıra kaydır',
  'projects.mine.hints': 'Tuşlar',
  'projects.mine.section.plan': 'Planlanacak',
  'projects.mine.section.today': 'Bugün yap',
  'projects.mine.section.next_week': 'Gelecek hafta yap',
  'projects.mine.section.later': 'Sonra yap',
  'projects.mine.sectionCount': { other: '{count} iş' },
  'projects.mine.planNote': 'Yeni atanan işler siz yerleştirene dek burada durur',
  'projects.mine.addTo': '{section} bölümüne iş ekle',
  'projects.mine.addToShort': 'İş ekle',
  'projects.mine.emptySection': 'Burası boş. Bir işi sürükleyin ya da satırda M’ye basın',
  'projects.mine.emptySectionPhone': 'Burası boş. Bir işi ⋯ menüsünden buraya taşıyın',
  'projects.mine.emptyPlan': 'Yerleştirilecek yeni iş yok',
  'projects.mine.noMatch': 'Burada “{search}” ile eşleşen iş yok',
  'projects.mine.column.project': 'Proje',
  'projects.mine.badge.overdue': 'Gecikti',
  'projects.mine.badge.today': 'Bugün',
  'projects.mine.markDone': 'Bitti yap',
  'projects.mine.dueDate': 'Bitiş tarihi',
  'projects.mine.moveTo': 'Taşı',
  'projects.mine.moveToFor': '{key} işini taşı',
  'projects.mine.openItem': 'İşi aç',
  'projects.mine.moreFor': '{key} için diğer',
  'projects.mine.moveNote': 'İşlerinizin nerede durduğunu yalnız siz görürsünüz',
  'projects.mine.dueNote': 'Bitiş tarihini {project} projesindeki herkes için değiştirir',
  'projects.mine.dueNoteNoProject': 'Bitiş tarihini onu görebilen herkes için değiştirir',
  'projects.mine.planNoOrder':
    'Önce bir bölüme taşıyın: Planlanacak bitiş tarihine göre sıralı kalır',
  'projects.mine.moved': '{key}, {section} bölümüne taşındı',
  'projects.mine.movedAt': '{key}, {section} bölümüne taşındı, {count} işin {place}.',
  'projects.mine.moveFailed': '{key} taşınamadı.',
  'projects.mine.moveGone': '{key} artık işleriniz arasında değil.',
  'projects.mine.doneFailed': '{key} bitti yapılamadı.',
  'projects.mine.undoFailed': '{key} üzerindeki değişiklik geri alınamadı.',
  'projects.mine.dueFailed': '{key} işinin bitiş tarihi değiştirilemedi.',
  'projects.mine.madeUnplaced': '“{title}” oluşturuldu ama Planlanacak’ta kaldı.',
  'projects.mine.quoted': '“{title}”',
  'projects.mine.guestBanner':
    'Bu işleri okuyabilir ve kendi bölümlerinizi düzenleyebilirsiniz. İşleri proje üyeleri değiştirir.',
  'projects.mine.firstUse.title': 'Size atanmış iş yok',
  'projects.mine.firstUse.body':
    'Biri size bir iş atadığında iş Planlanacak’a düşer. Onu Bugün yap, Gelecek hafta yap ya da Sonra yap bölümüne siz yerleştirirsiniz; nerede durduğunu yalnız siz görürsünüz.',
  'projects.mine.firstUse.projects': 'Projelere git',
  'projects.mine.allDone.title': 'Açık iş yok',
  'projects.mine.allDone.body': 'Size atanan her iş bitti. Yeni atanan işler Planlanacak’a düşer.',
  'projects.mine.error.title': 'İşleriniz yüklenemedi',
  'projects.mine.error.body': 'Bağlantınızı denetleyip yeniden deneyin.',
  'projects.mine.loading': 'İşleriniz yükleniyor',
  'projects.mine.ceiling': 'Açık işlerinizin ilk {count} tanesi, bitiş tarihine göre gösteriliyor',
  'projects.mine.list': 'İşlerim',
  'projects.mine.sheet': '{key} için işlemler',
  'projects.mine.back': 'Geri',
  'projects.mine.project': 'Yeni işin projesi',
  'projects.mine.collapse': '{section} bölümünü daralt',
  'projects.mine.expand': '{section} bölümünü genişlet',
  'projects.mine.dropInto': '{section} bölümüne bırak',
  'projects.mine.select': 'Seç',
  'projects.mine.bulk.moved': { other: '{count} iş {section} bölümüne taşındı' },
  'projects.mine.bulk.movedSome': {
    other:
      '{count} işten {done} tanesi {section} bölümüne taşındı, {failed} tanesi değiştirilemedi',
  },
  'projects.mine.bulk.done': { other: '{count} iş bitti olarak işaretlendi' },
  'projects.mine.bulk.doneSome': {
    other: '{count} işten {done} tanesi bitti olarak işaretlendi, {failed} tanesi değiştirilemedi',
  },
  'projects.mine.bulk.datedSome': {
    other: '{count} işten {done} tanesinin bitiş tarihi değişti, {failed} tanesi değiştirilemedi',
  },
  'projects.mine.bulk.blocked': 'açık bir iş tarafından engelleniyor',
  'projects.mine.bulk.notRead': 'projesi henüz yükleniyor',
  'projects.mine.bulk.dated': { other: '{count} işe {date} bitiş tarihi verildi' },
  'projects.mine.bulk.undated': { other: '{count} işin bitiş tarihi kaldırıldı' },
  'projects.mine.bulk.dueNote': 'Bitiş tarihini bu işlerin projelerindeki herkes için değiştirir',
  'projects.mine.done.title': 'Son bitenler',
  'projects.mine.done.note': 'Son 7 günde bitenler, en yenisi üstte',
  'projects.mine.done.count': { other: '{count} iş bitti' },
  'projects.mine.done.today': 'Bugün bitti',
  'projects.mine.done.on': '{date} bitti',
  'projects.mine.done.loading': 'Bitirdikleriniz yükleniyor',
  'projects.mine.done.failed': 'Bitirdikleriniz yüklenemedi.',
  'projects.mine.done.empty': 'Son 7 günde biten iş yok',
  'projects.mine.done.more': { other: '{count} işin en yeni {shown} tanesi gösteriliyor' },
};
