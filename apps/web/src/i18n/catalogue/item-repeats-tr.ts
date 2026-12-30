/** Projede tekrarlanan işlerin Türkçesi (D-521), `tr.ts`ye yayılır: tekrarı kuran ve değiştiren pencere, bir de işteki satır. */
import type { itemRepeatsEn } from './item-repeats-en';

type Words = {
  readonly [K in keyof typeof itemRepeatsEn]: (typeof itemRepeatsEn)[K] extends string
    ? string
    : { readonly other: string };
};

export const itemRepeatsTr: Words = {
  'projects.itemRepeats.open': 'Tekrarla…',
  'projects.itemRepeats.title': 'Tekrarla',
  'projects.itemRepeats.label': 'Tekrar',
  'projects.itemRepeats.repeats': 'Tekrarlanıyor',
  'projects.itemRepeats.everyDay': 'Her gün',
  'projects.itemRepeats.days': '{every} günde bir',
  'projects.itemRepeats.everyWeekday': 'Hafta içi her gün',
  'projects.itemRepeats.weekly': 'Her {days}',
  'projects.itemRepeats.weeks': '{every} haftada bir, {days}',
  'projects.itemRepeats.weeksWorking': '{every} haftada bir, hafta içi her gün',
  'projects.itemRepeats.weeksAll': '{every} haftada bir, haftanın her günü',
  'projects.itemRepeats.monthly': 'Her ayın {day}',
  'projects.itemRepeats.months': '{every} ayda bir, ayın {day}',
  'projects.itemRepeats.orLastDay': '{said}, kısa aylarda son günü',
  'projects.itemRepeats.yearly': 'Her yıl {day}',
  'projects.itemRepeats.yearlyLeap': 'Her yıl {day}, artık yıl değilse {otherwise}',
  'projects.itemRepeats.today': 'bugün',
  'projects.itemRepeats.next': 'Sıradaki: {days}',
  'projects.itemRepeats.nextDays': 'Sıradakiler: {days}',
  'projects.itemRepeats.nextResumed': 'Bugün sürdürülürse: {days}',
  'projects.itemRepeats.lastDay': 'Son gün: {day}',
  'projects.itemRepeats.line.next': '{rhythm}, sıradaki {day}',
  'projects.itemRepeats.line.paused': '{rhythm}, duraklatıldı',
  'projects.itemRepeats.line.ended': '{rhythm}, bitti',
  'projects.itemRepeats.line.until': '{said}, son gün {day}',

  'projects.itemRepeats.howOften': 'Ne sıklıkta',
  'projects.itemRepeats.every': 'Her',
  'projects.itemRepeats.everyHowMany': 'Her kaçta bir',
  'projects.itemRepeats.unit': 'Gün, hafta ya da ay',
  'projects.itemRepeats.unit.day': 'gün',
  'projects.itemRepeats.units.day': 'gün',
  'projects.itemRepeats.unit.week': 'hafta',
  'projects.itemRepeats.units.week': 'hafta',
  'projects.itemRepeats.unit.month': 'ay',
  'projects.itemRepeats.units.month': 'ay',
  'projects.itemRepeats.weekdays': 'Günler',
  'projects.itemRepeats.day': 'Ayın günü',
  'projects.itemRepeats.endsOn': 'Son gün',
  'projects.itemRepeats.never': 'Yok, sürer',
  'projects.itemRepeats.wrong.number': '1 ile {max} arasında bir tam sayı yazın.',
  'projects.itemRepeats.wrong.weekdays': 'En az bir gün seçin.',
  'projects.itemRepeats.wrong.neverAgain':
    'Son güne kadar bir daha gelmiyor. Daha ileri bir gün seçin ya da boş bırakın.',
  'projects.itemRepeats.skips': 'Yeni sıklık bugünden sayılır. Eski gün: {was}. Yeni gün: {day}.',

  'projects.itemRepeats.makes': 'Ne açılır',
  'projects.itemRepeats.givenTo': 'Atanan: {name}',
  'projects.itemRepeats.givenToNobody': 'Kimseye atanmaz',
  'projects.itemRepeats.with': 'Birlikte gelenler: {things}',
  'projects.itemRepeats.due': { other: 'Son tarihi açıldıktan {count} gün sonra' },
  'projects.itemRepeats.dueSameDay': 'Son tarihi açıldığı gün',
  'projects.itemRepeats.noDue': 'Son tarihi yok',
  'projects.itemRepeats.copyDates.same': 'Tarihler: açıldığı gün',
  'projects.itemRepeats.copyDates.after': { other: 'Tarihler: açıldıktan {count} gün sonra' },
  'projects.itemRepeats.copyDates.range': {
    other: 'Tarihler: açıldıktan {first}–{count} gün sonra',
  },
  'projects.itemRepeats.copyNew':
    'Her biri bu işin şimdiki hâlinin kopyasıdır. Bu işte sonradan yaptığınız değişiklikler yenilere geçmez.',
  'projects.itemRepeats.copyKept':
    'Her biri saklanan kopyadan açılır. Bir işte sonradan yapılan değişiklikler yenilere geçmez.',
  'projects.itemRepeats.evenIfOpen': 'Sonuncusu hâlâ açık olsa da sıradaki açılır.',
  'projects.itemRepeats.setBy': 'Kuran: {name}',
  'projects.itemRepeats.setByFormer': 'Kuran: eski bir üye',

  'projects.itemRepeats.paused': 'Duraklatıldı ({day}). Duraklatılmışken günü gelenler açılmaz.',
  'projects.itemRepeats.ended':
    'Bitti, son günü {day} idi. Sürmesi için daha ileri bir gün seçin ya da boş bırakın.',
  'projects.itemRepeats.endedReadOnly': 'Bitti, son günü {day} idi.',
  'projects.itemRepeats.notMade': 'Açılamadı ({day}).',
  'projects.itemRepeats.triedAgain': 'Kendiliğinden yeniden denenir.',
  'projects.itemRepeats.refusal.projectFull': 'Proje dolu: artık gerekmeyen işleri silin.',
  'projects.itemRepeats.refusal.workspaceFull':
    'Çalışma alanı dolu: artık gerekmeyen işleri silin.',
  'projects.itemRepeats.refusal.statusFull':
    'Durumu sınırında: o durumdan bir iş çıkarın ya da sınırı yükseltin.',
  'projects.itemRepeats.refusal.noType':
    'Projede bu işin alabileceği bir tür kalmadı: Projeyi düzenle’den bir tür ekleyin.',
  'projects.itemRepeats.refusal.unreadable':
    'Purlay’in daha yeni bir sürümüyle kurulmuş, bu sürüm okuyamıyor: sunucuyu yönetenden güncellemesini isteyin.',
  'projects.itemRepeats.refusal.busy': 'Proje o sırada meşguldü.',
  'projects.itemRepeats.refusal.other':
    'Sunucuda bir sorun oldu. Sürerse sunucuyu yönetene haber verin.',

  'projects.itemRepeats.notYours':
    'Bunu yalnız kuran kişi, projenin sorumlusu, bir sahip ya da yönetici değiştirebilir.',
  'projects.itemRepeats.unreadable':
    'Bu iş, Purlay’in bu sürümünün bilmediği bir biçimde tekrarlanıyor. Burada gösterilemez ve değiştirilemez.',
  'projects.itemRepeats.loading': 'Nasıl tekrarlandığı okunuyor',
  'projects.itemRepeats.readFailed': 'Nasıl tekrarlandığı okunamadı',

  'projects.itemRepeats.set': 'Tekrarı kur',
  'projects.itemRepeats.save': 'Kaydet',
  'projects.itemRepeats.pause': 'Duraklat',
  'projects.itemRepeats.resume': 'Sürdür',
  'projects.itemRepeats.deleteTitle': 'Tekrar silinsin mi?',
  'projects.itemRepeats.deleteAbout':
    '“{title}” bir daha açılmaz. Bugüne kadar açılan işler kalır.',
  'projects.itemRepeats.deleteNow': 'Tekrarı sil',

  'projects.itemRepeats.done.set': '“{title}” tekrarlanacak. Sıradaki: {day}',
  'projects.itemRepeats.done.saved': 'Kaydedildi. Sıradaki: {day}',
  'projects.itemRepeats.done.savedPaused': 'Kaydedildi. Hâlâ duraklatılmış',
  'projects.itemRepeats.done.paused': '“{title}” duraklatıldı',
  'projects.itemRepeats.done.resumed': '“{title}” sürüyor. Sıradaki: {day}',
  'projects.itemRepeats.done.resumedEnded': '“{title}” sürdürüldü ama son günü geçmiş',
  'projects.itemRepeats.done.deleted': '“{title}” artık tekrarlanmıyor',

  'projects.itemRepeats.failed.set': 'Tekrar kurulamadı.',
  'projects.itemRepeats.failed.saved': 'Kaydedilemedi.',
  'projects.itemRepeats.failed.paused': 'Duraklatılamadı.',
  'projects.itemRepeats.failed.resumed': 'Sürdürülemedi.',
  'projects.itemRepeats.failed.deleted': 'Tekrar silinemedi.',
  'projects.itemRepeats.failed.limit':
    'Bir yenisine yer yok: bir projede en çok {project}, bir çalışma alanında {workspace} iş tekrarlanabilir. Önce birini silin.',
  'projects.itemRepeats.failed.container':
    'Bu türden bir işin açılmasını yalnız projenin sorumlusu, bir sahip ya da yönetici isteyebilir.',
  'projects.itemRepeats.failed.tooManyUnder':
    'Birlikte en çok {max} alt iş açılır, bu işin {count} alt işi var.',
  'projects.itemRepeats.failed.itemGone': 'O iş artık bu projede değil.',
  'projects.itemRepeats.failed.replaced': 'Kopya değiştirilemedi.',
  'projects.itemRepeats.elsewhere.set': 'Biri bu işin tekrarını az önce kurdu. Şimdiki hâli bu.',
  'projects.itemRepeats.elsewhere.changed':
    'Siz pencereyi açtıktan sonra biri bunu değiştirdi. Sizinkini yerine koymak için yeniden kaydedin.',
  'projects.itemRepeats.elsewhere.deleted': 'Biri tekrarı sildi. Yeniden kurabilirsiniz.',

  'projects.itemRepeats.list.open': 'Tekrarlayan işler…',
  'projects.itemRepeats.list.title': 'Tekrarlayan işler',
  'projects.itemRepeats.list.about':
    'Her biri gününde, saklanan kopyasından açılır. Kurulduğu iş bitse ya da silinse de sürer.',
  'projects.itemRepeats.list.none': 'Henüz tekrarlayan iş yok',
  'projects.itemRepeats.list.noneHow':
    'Bir işin menüsünden Tekrarla…’yı seçin, iş günü geldikçe yeniden açılsın.',
  'projects.itemRepeats.list.loading': 'Tekrarlayan işler okunuyor',
  'projects.itemRepeats.list.failed': 'Tekrarlayan işler okunamadı',
  'projects.itemRepeats.list.back': 'Tüm tekrarlayan işler',
  'projects.itemRepeats.list.whoChanges':
    'Bir tekrarı kuran kişi, proje sorumlusu ve yöneticiler değiştirir',
  'projects.itemRepeats.list.notMade': {
    other: 'Bunların {count} tanesi açılamadı. Nedeni altında yazıyor.',
  },
  'projects.itemRepeats.list.gone': 'Biri “{title}” tekrarını sildi.',
  'projects.itemRepeats.list.changed':
    'Biri şu anda “{title}” tekrarını değiştiriyor. Yeniden deneyin.',
  'projects.itemRepeats.parentLeft':
    'Altına kurulduğu iş bitti, taşındı ya da silindi; bu yüzden projenin en üstünde açılır.',

  'projects.itemRepeats.replacePick': '“{title}” hangi işten açılsın',
  'projects.itemRepeats.replaceTitle': 'Saklanan kopya değiştirilsin mi?',
  'projects.itemRepeats.replaceAbout':
    'Günleri ve bugüne kadar açtığı işler olduğu gibi kalır. Sıradakinden başlayarak yeni kopya açılır.',
  'projects.itemRepeats.replaceConfirm': 'Kopyayı değiştir',
  'projects.itemRepeats.replaceChanged':
    'Ne açılacağı bu sırada değişti. Gidecek olan yukarıda yenilendi.',
  'projects.itemRepeats.madeUnder': '“{title}” altında',
  'projects.itemRepeats.atTop': 'Projenin en üstünde',
  'projects.itemRepeats.done.replaced': '“{title}” artık {key} işinden açılacak',
};
