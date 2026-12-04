/**
 * Genel bakışın dışa aktarma penceresinin Türkçesi (onaylı tasarım v1.6, spec §3 "Export dialog"), `tr.ts`ye yayılır. Sözcükler
 * tasarımın kendi Türkçesidir (Proje sorumlusu, Gidişat, Tür).
 */
import type { dashboardExportEn } from './dashboard-export-en';

type Words = {
  readonly [K in keyof typeof dashboardExportEn]: (typeof dashboardExportEn)[K] extends string
    ? string
    : { readonly other: string };
};

export const dashboardExportTr: Words = {
  'projects.dashboard.xd.title': 'Genel bakışı dışa aktar',
  'projects.dashboard.xd.scope.all': {
    other: 'Tüm projeler, toplantı sırasıyla {count} satır: önce gecikenler.',
  },
  'projects.dashboard.xd.scope.filtered': {
    other: 'Filtreli: {filter}, {count} proje. Dosyanın ilk satırı bunu yazar.',
  },
  'projects.dashboard.xd.format': 'Biçim',
  'projects.dashboard.xd.format.csv': 'Tablo dosyası',
  'projects.dashboard.xd.format.csvLine': 'Excel, Numbers, Sheets',
  'projects.dashboard.xd.format.md': 'Markdown',
  'projects.dashboard.xd.format.mdLine': 'Not, wiki, sohbet',
  'projects.dashboard.xd.format.copy': 'Özeti kopyala',
  'projects.dashboard.xd.format.copyLine': 'Yapıştırmak için düz metin',
  'projects.dashboard.xd.format.print': 'Yazdır ya da PDF',
  'projects.dashboard.xd.format.printLine': 'Pano kâğıtta',
  'projects.dashboard.xd.separator': 'Ayraç',
  'projects.dashboard.xd.sep.semicolon': 'Noktalı virgül ;',
  'projects.dashboard.xd.sep.semicolonLine': 'Türkçe Excel ve Avrupa’nın çoğu',
  'projects.dashboard.xd.sep.comma': 'Virgül ,',
  'projects.dashboard.xd.sep.commaLine': 'İngilizce Excel, Google Sheets',
  'projects.dashboard.xd.sep.tab': 'Sekme',
  'projects.dashboard.xd.sep.tabLine': 'Her tabloya yapışır',
  'projects.dashboard.xd.isoHint':
    'Tarihler 2026-12-04 biçiminde yazılır; her tablo onları sıralar ve yıl hiç eksik kalmaz.',
  'projects.dashboard.xd.columns': 'Sütunlar',
  'projects.dashboard.xd.col.project': 'Proje',
  'projects.dashboard.xd.col.health': 'Gidişat',
  'projects.dashboard.xd.col.why': 'Neden',
  'projects.dashboard.xd.col.lead': 'Proje sorumlusu',
  'projects.dashboard.xd.col.stage': 'Şu anki aşama',
  'projects.dashboard.xd.col.stage_due': 'Aşama son günü',
  'projects.dashboard.xd.col.days': 'Kalan gün (eksi = gecikme)',
  'projects.dashboard.xd.col.done': 'Biten iş',
  'projects.dashboard.xd.col.total': 'Toplam iş',
  'projects.dashboard.xd.col.pct': '% bitti',
  'projects.dashboard.xd.col.open': 'Açık iş',
  'projects.dashboard.xd.col.overdue': 'Gecikmiş iş',
  'projects.dashboard.xd.col.start': 'Önce',
  'projects.dashboard.xd.col.due': 'Proje son günü',
  'projects.dashboard.xd.col.note': 'Toplantı notu',
  'projects.dashboard.xd.col.discussed': 'Konuşuldu',
  'projects.dashboard.xd.include': 'Dahil et',
  'projects.dashboard.xd.include.done': 'Biten projeler',
  'projects.dashboard.xd.include.empty': 'Henüz işi olmayan projeler',
  'projects.dashboard.xd.preview': 'Önizleme',
  'projects.dashboard.xd.preview.print':
    'Panoyu ekrandaki haliyle yazdırır: başlık, adı yazılı filtreler, her bileşen açık, uygulama düğmeleri yok.',
  'projects.dashboard.xd.guardNote': '= + − @ ile başlayan hücreler metin olarak yazılır.',
  'projects.dashboard.xd.action.csv': '.csv indir',
  'projects.dashboard.xd.action.md': '.md indir',
  'projects.dashboard.xd.action.copy': 'Özeti kopyala',
  'projects.dashboard.xd.action.print': 'Yazdır',
  'projects.dashboard.xd.csvTitle': 'Purlay genel bakış',
  'projects.dashboard.xd.filterLine': 'Filtre: {filter}',
  'projects.dashboard.xd.noFilter': 'Filtre yok: tüm projeler',
  'projects.dashboard.xd.filter.lead': 'Proje sorumlusu = {name}',
  'projects.dashboard.xd.filter.type': 'Tür = {name}',
  'projects.dashboard.xd.filter.health': 'Gidişat = {name}',
  'projects.dashboard.xd.filter.overdue': 'Gecikmiş işi olan',
  'projects.dashboard.xd.file': 'purlay-genel-bakis',
  'projects.dashboard.xd.reviewFile': 'purlay-haftalik-degerlendirme',
  'projects.dashboard.xd.fileFiltered': '-filtreli',
  'projects.dashboard.xd.yes': 'evet',
  'projects.dashboard.xd.reviewTitle': 'Haftalık değerlendirme, {from} – {to}',
  'projects.dashboard.xd.overviewTitle': 'Purlay genel bakış, {from} – {to}',
  'projects.dashboard.xd.summary.health':
    '{late} gecikmiş, {risk} riskte, {onTrack} yolunda, {empty} henüz işi yok, bu ay {done} biten.',
  'projects.dashboard.xd.summary.finished': { other: '{count} iş bitti' },
  'projects.dashboard.xd.summary.overdue': { other: '{count} iş gecikmiş' },
  'projects.dashboard.xd.md.lead': 'Proje sorumlusu',
  'projects.dashboard.xd.md.due': 'son günü',
  'projects.dashboard.xd.md.stage': 'aşama',
  'projects.dashboard.xd.md.why': 'Neden',
  'projects.dashboard.xd.md.start': 'Önce',
  'projects.dashboard.xd.md.note': 'Not',
  'projects.dashboard.xd.md.discussed': 'Konuşuldu',
  'projects.dashboard.xd.md.delivered': 'Son 7 günde teslim edilenler',
  'projects.dashboard.xd.md.daysLate': { other: '{count} gün geç' },
  'projects.dashboard.xd.md.changed': 'Ne değişti, kayda göre',
  'projects.dashboard.xd.md.dueTitle': { other: 'Önümüzdeki {count} gün' },
  'projects.dashboard.xd.md.dueStage': 'aşama {stage}',
  'projects.dashboard.xd.md.dueProject': 'proje son günü',
  'projects.dashboard.xd.downloaded': '{name} indirildi',
  'projects.dashboard.xd.downloadedDetail': { other: '{count} proje, önce gecikenler.' },
  'projects.dashboard.xd.downloadFailed': 'İndirilemedi: tarayıcı engelledi',
  'projects.dashboard.xd.downloadFailedDetail': 'Bunun yerine özeti kopyalayın ya da yazdırın.',
  'projects.dashboard.xd.copied': 'Özet kopyalandı',
  'projects.dashboard.xd.copiedDetail': {
    other: 'Tüm sayılar, ardından karar bekleyen {count} proje.',
  },
  'projects.dashboard.xd.copyFailed': 'Kopyalanamadı: tarayıcı panoyu engelledi',
  'projects.dashboard.xd.copyFailedDetail': 'Bunun yerine Markdown olarak indirin.',
  'projects.dashboard.xd.weekLoading':
    'Haftanın değişiklikleri hâlâ okunuyor. Biraz sonra yeniden deneyin.',
};
