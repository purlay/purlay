/** Kişinin işlerdeki hatırlatmalarının Türkçesi (D-522), `tr.ts`ye yayılır: hatırlatmayı kuran ve kaldıran pencere, bir de işteki satır. */
import type { itemRemindersEn } from './item-reminders-en';

type Words = {
  readonly [K in keyof typeof itemRemindersEn]: (typeof itemRemindersEn)[K] extends string
    ? string
    : { readonly other: string };
};

export const itemRemindersTr: Words = {
  'projects.itemReminders.open': 'Bana hatırlat…',
  'projects.itemReminders.title': 'Bana hatırlat',
  'projects.itemReminders.label': 'Hatırlatma',
  'projects.itemReminders.line': '{asked} ({standing})',
  'projects.itemReminders.lineMore': { other: '{said}, {count} tane daha var' },

  'projects.itemReminders.onDue': 'Son tarihte',
  'projects.itemReminders.daysBefore': { other: 'Son tarihten {count} gün önce' },
  'projects.itemReminders.weekBefore': 'Son tarihten 1 hafta önce',
  'projects.itemReminders.rest.told': 'Bu son tarih için hatırlatıldı',
  'projects.itemReminders.rest.noDue': 'Son tarih verilmesini bekliyor',
  'projects.itemReminders.rest.finished': 'İş bitmişken gelmez',
  'projects.itemReminders.rest.archived': 'Proje arşivdeyken gelmez',

  'projects.itemReminders.yours': 'Hatırlatmalarınız',
  'projects.itemReminders.remove': 'Kaldır: {reminder}',
  'projects.itemReminders.when': 'Ne zaman',
  'projects.itemReminders.another': 'Bir tane daha ekleyin',
  'projects.itemReminders.tomorrow': 'Yarın',
  'projects.itemReminders.monday': 'Gelecek pazartesi',
  'projects.itemReminders.other': 'Başka bir gün ve saat',
  'projects.itemReminders.day': 'Gün',
  'projects.itemReminders.time': 'Saat',
  'projects.itemReminders.notTold':
    'Yalnız size hatırlatılır. O zaman iş bitmişse, çöp kutusundaysa ya da projesi arşivlenmişse hatırlatma gelmez.',
  'projects.itemReminders.follows':
    'Son tarihe göre kurulan hatırlatma, tarih değişince onunla kayar.',
  'projects.itemReminders.workspaceClock':
    'Son tarihe göre kurulanlar çalışma alanının saat diliminde ({zone}) {time} için kurulur. Buradaki gün ve saatler sizin diliminize göredir.',
  'projects.itemReminders.wrong.missing': 'Bir gün ve saat seçin.',
  'projects.itemReminders.wrong.past': 'Şu andan en az bir dakika sonrası için bir zaman seçin.',
  'projects.itemReminders.wrong.far': 'Önümüzdeki bir yıl içinde bir zaman seçin.',
  'projects.itemReminders.set': 'Hatırlatma kur',

  'projects.itemReminders.finished': 'Bu iş bitmiş. Hatırlatma kurmak için yeniden açın.',
  'projects.itemReminders.archived': 'Bu proje arşivde. Hatırlatma kurmak için önce geri getirin.',
  'projects.itemReminders.limit.item':
    'Bu işte {max} hatırlatmanız var, daha fazlası olamaz. Yenisi için birini kaldırın.',
  'projects.itemReminders.limit.open':
    'Bu çalışma alanındaki açık işlerde {max} hatırlatmanız var, daha fazlası olamaz. Yenisi için birini kaldırın.',
  'projects.itemReminders.limit.kept':
    'Bu çalışma alanında, bitmiş işlerdekilerle birlikte {max} hatırlatmanız var, daha fazlası olamaz. Yenisi için birini kaldırın.',

  'projects.itemReminders.done.set': 'Hatırlatma kuruldu: {when}',
  'projects.itemReminders.done.setOnly': 'Hatırlatma kuruldu',
  'projects.itemReminders.done.removed': 'Hatırlatma kaldırıldı',
  'projects.itemReminders.failed.set': 'Hatırlatma kurulamadı.',
  'projects.itemReminders.failed.removed': 'Hatırlatma kaldırılamadı.',
  'projects.itemReminders.failed.moment':
    'O an geçti ya da son tarih değişti. Başka bir zaman seçin.',
  'projects.itemReminders.loading': 'Hatırlatmalarınız yükleniyor',
  'projects.itemReminders.readFailed': 'Hatırlatmalarınız yüklenemedi',

  'projects.itemReminders.mine.open': 'Hatırlatmalar',
  'projects.itemReminders.mine.title': 'Hatırlatmalarınız',
  'projects.itemReminders.mine.about':
    'İşlerde kurduklarınız, en yakını başta. Onları yalnız siz görürsünüz.',
  'projects.itemReminders.mine.aboutFinished':
    'Bitmiş, arşivlenmiş ya da çöp kutusundaki işlerde kurduklarınız. İşler böyle kaldıkça hiçbiri gelmez.',
  'projects.itemReminders.mine.which': 'Hangi işlerdeki hatırlatmalar',
  'projects.itemReminders.mine.onOpen': 'Açık işler',
  'projects.itemReminders.mine.onFinished': 'Biten işler',
  'projects.itemReminders.mine.listed': '{when} ({asked})',
  'projects.itemReminders.mine.trashed': 'Çöp kutusundaki bir iş',
  'projects.itemReminders.mine.removeOf': 'Kaldır: {title}, {reminder}',
  'projects.itemReminders.mine.refusedOf': '{title}: {why}',
  'projects.itemReminders.mine.mayBeOld': 'Bu liste yeniden okunamadı, eski olabilir.',
  'projects.itemReminders.mine.first':
    'İlk {max} hatırlatma listelenir. Daha varsa, bunlardan kaldırdıkça listeye girer.',
  'projects.itemReminders.mine.none': 'Hatırlatma yok',
  'projects.itemReminders.mine.noneHow':
    'Bir işin menüsünden “Bana hatırlat…”ı seçin, size hatırlatılana kadar burada durur.',
  'projects.itemReminders.mine.noneFinished': 'Biten işlerde hatırlatma yok',
};
