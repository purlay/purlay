/**
 * Bir projenin etiketlerinin seçici dışındaki sözleri (D-528), `tr.ts`ye yayılır: Pano'nun etikete göre sütunları ve proje
 * sorumlusunun ya da yöneticinin etiketleri adlandırdığı, renklendirdiği, sıraladığı, eklediği ve sildiği pencere.
 */
import type { labelsEn } from './labels-en';

type Words = {
  readonly [K in keyof typeof labelsEn]: (typeof labelsEn)[K] extends string
    ? string
    : { readonly one?: string; readonly other: string };
};

export const labelsTr: Words = {
  'projects.bulk.labelled': { other: '{count} iş “{label}” etiketine taşındı' },
  'projects.bulk.unlabelled': { other: '{count} işin etiketleri kaldırıldı' },
  'projects.labels.manage': 'Etiketleri yönet…',
  'projects.labels.unavailable':
    'Etiket penceresi açılmadı. Bağlantınızı kontrol edip tekrar deneyin.',
  'projects.labels.dialog.title': 'Etiketler',
  'projects.labels.dialog.about': 'Bu projedeki işleri düzenleyen herkes bunlardan seçer.',
  'projects.labels.dialog.list': 'Projenin etiketleri',
  'projects.labels.dialog.add': 'Etiket ekle',
  'projects.labels.dialog.keys':
    'Sırayı tutup sürükleyerek ya da etiketteyken Alt+↑ ↓ ile değiştirin.',
  'projects.labels.dialog.hint': 'Liste ve Pano, etikete göre bu sırayla gruplanır.',
  'projects.labels.dialog.nameless': 'Etiket {at}',
  'projects.labels.dialog.row': 'Etiket {at} / {count}',
  'projects.labels.dialog.remove': '{name} etiketini sil',
  'projects.labels.dialog.confirmRemove': 'Etiketi sil',
  'projects.labels.dialog.up': '{name} etiketini yukarı taşı',
  'projects.labels.dialog.down': '{name} etiketini aşağı taşı',
  'projects.labels.dialog.used': {
    other: '“{name}” {count} işte var. Kaydedince silinir, bu işlerden de kalkar, geri alınamaz.',
  },
  'projects.labels.problem.empty': 'Etikete bir ad verin ya da ✕ ile silin',
  'projects.labels.problem.repeated': 'Bu projede aynı adda bir etiket var',
  'projects.labels.done.saved': 'Etiketler kaydedildi',
  'projects.labels.failure.taken': 'Projenin başka bir etiketi bu adlardan birini taşıyor.',
  'projects.labels.failure.changed':
    'Projenin etiketleri bu arada değişti ve yeniden okundu. Bakıp yeniden deneyin.',
  'projects.labels.failure.save': 'Etiketler kaydedilemedi.',
};
