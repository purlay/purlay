/**
 * The preview's work items, every one made through `POST /work-items` and closed through `PATCH`, at a time the seed's clock was
 * moved to: Önizleme Atölyesi's ~300 of every shape (the longest title and body, none, emoji, markdown, Turkish dotted and dotless
 * I, around midnight in Istanbul and in UTC, far in the past), Dolu Alan up to its limit, a few in Komşu Ekip and Yasak Bölge made
 * by others. Then what the API must refuse is attempted through the same route, and each answer is kept for the summary.
 */
import { WORK_ITEM_BODY_MAX, WORK_ITEM_TITLE_MAX } from '@purlay/types';
import type { PreviewContext, PreviewSeeder } from './context';
import { DEPARTING, ERASED, VIEWER, type PreviewUsername } from './people';
import { FULL_WORKSPACE_LIMIT, WORKSPACE_PLANS } from './workspaces';

const RICH_WORKSPACE_ITEMS = 300;

/** The last instant an item of Önizleme Atölyesi is made at: midnight of 29 November 2026 in Istanbul (UTC+3). */
export const ITEMS_END = new Date('2026-11-28T21:00:00.000Z');
const HOUR = 3_600_000;
const SPACING = 7 * HOUR + 13 * 60_000;
/** The far past, which a list must place and a date must render: the eve of 2000, its first second, Unix time 1234567890, a leap day. */
const FAR_PAST = [
  '1999-12-31T23:59:59.000Z',
  '2000-01-01T00:00:00.000Z',
  '2009-02-13T23:31:30.000Z',
  '2016-02-29T21:00:00.000Z',
] as const;

const CREATORS: readonly PreviewUsername[] = [
  VIEWER,
  'ayse',
  'ilker',
  'cagla',
  'gokhan',
  'isil',
  'sule',
  'emma',
  'oliver',
  ERASED,
  DEPARTING,
];
const ASSIGNEES: readonly PreviewUsername[] = [
  VIEWER,
  DEPARTING,
  'ayse',
  ERASED,
  'ilker',
  'cagla',
  'umit',
  'gokhan',
  'isil',
  'sule',
  'emma',
  'oliver',
];

const TITLES = [
  'İstanbul ofisinde ışık arızası',
  'Iğdır deposunun yıl sonu sayımı',
  'İŞ TAKİBİ: SÖZLEŞME YENİLEME',
  'ıı ile başlayan aramalar boş dönüyor',
  'Diyarbakır ve İzmir için teslim planı',
  'Fatura PDF’inde Ğ ve Ş harfleri bozuk',
  'Release notes for the spring update',
  'Onboarding checklist for new hires',
  'Müşteri görüşmesinin özetini paylaş',
  'Fix flaky login test on Safari',
  'Çağrı merkezi vardiya çizelgesi',
  'Öğle arası toplantı odası rezervasyonu',
] as const;
const EMOJI = [
  '🚀 Yayın hazırlığı',
  '🐛 Hata: kayıt ekranı',
  '👩‍💻 Kod incelemesi',
  '🇹🇷 Yerelleştirme',
  '🎉 Lansman',
];
const LONG_TITLE_TEXT =
  'Uzun başlık: İstanbul’daki ışık sistemi, Iğdır deposu ve İŞ birimi için ıı kontrolü, çğıöşü ÇĞİÖŞÜ harfleri bir arada; ';
const LONG_BODY_TEXT =
  'Bu paragraf uzun bir gövdeyi doldurur: İstanbul, Iğdır, ışık, İŞ ve ıı sözcükleri, çğıöşü ve ÇĞİÖŞÜ harfleri tekrar eder. ';
const MARKDOWN_BODY = [
  '## Adımlar',
  '',
  '1. `bun run preview` çalıştırın',
  '2. [Tasarım belgesi](https://example.com/tasarim) ve <https://example.com/iş> bağlantılarını açın',
  '',
  '```ts',
  "const ışık = 'İstanbul';",
  'console.log(ışık.toLocaleUpperCase("tr"));',
  '```',
  '',
  '> **Not:** _italik_, ~~üstü çizili~~ ve bir emoji 🎉',
].join('\n');

/** Text of exactly `length` characters, every one in the Basic Multilingual Plane, with no space at either end to be trimmed. */
const exactly = (text: string, length: number, prefix: string): string => {
  const filled = `${prefix}${text.repeat(Math.ceil(length / text.length) + 1)}`.slice(0, length);
  return filled.endsWith(' ') ? `${filled.slice(0, -1)}ş` : filled;
};

interface ItemPlan {
  readonly at: Date;
  readonly creator: PreviewUsername;
  readonly title: string;
  readonly body: string;
  readonly assignee: PreviewUsername | null;
  readonly done: boolean;
}

/** The instant of item `index`: the far past first, then every 7 h 13 min up to the end, some on a midnight of Istanbul or UTC. */
const instantOf = (index: number): Date => {
  const far = FAR_PAST[index];
  if (far !== undefined) return new Date(far);
  const base = new Date(ITEMS_END.getTime() - (RICH_WORKSPACE_ITEMS - index) * SPACING);
  const day = base.toISOString().slice(0, 10);
  if (index % 10 === 0) return new Date(`${day}T21:00:00.000Z`);
  if (index % 10 === 5) return new Date(`${day}T00:00:00.000Z`);
  if (index % 10 === 7) return new Date(`${day}T20:59:59.999Z`);
  return base;
};

const titleOf = (index: number): string => {
  if (index % 25 === 3) return exactly(LONG_TITLE_TEXT, WORK_ITEM_TITLE_MAX, `${String(index)}. `);
  const emoji = EMOJI[Math.floor(index / 20) % EMOJI.length];
  if (index % 20 === 4 && emoji !== undefined) return `${emoji} (${String(index)})`;
  return `${TITLES[index % TITLES.length] ?? TITLES[0]} (${String(index)})`;
};

const bodyOf = (index: number): string => {
  if (index % 30 === 6) return exactly(LONG_BODY_TEXT, WORK_ITEM_BODY_MAX, '');
  if (index % 4 === 1) return '';
  if (index % 5 === 2) return MARKDOWN_BODY;
  return `Kısa açıklama ${String(index)}: kim, ne zaman, neden.`;
};

/** Whose turn item `index` is: the rotation shifts by one each round, so everyone is given open items and done ones. */
const assigneeTurn = (index: number): number =>
  (index + Math.floor(index / ASSIGNEES.length)) % ASSIGNEES.length;

/** Önizleme Atölyesi's items, oldest first: the order they are made in, as the clock only moves forward. */
const richItems = (): readonly ItemPlan[] =>
  Array.from({ length: RICH_WORKSPACE_ITEMS }, (_, index) => ({
    at: instantOf(index),
    creator: CREATORS[index % CREATORS.length] ?? VIEWER,
    title: titleOf(index),
    body: bodyOf(index),
    assignee: index % 8 < 2 ? null : (ASSIGNEES[assigneeTurn(index)] ?? null),
    done: index % 3 === 0,
  })).sort((left, right) => left.at.getTime() - right.at.getTime());

const workspaceId = (context: PreviewContext, slug: string): string => {
  const workspace = context.workspaces.get(slug);
  if (workspace === undefined) throw new Error(`the preview has no workspace ${slug}`);
  return workspace.id;
};

const userIdOf = (context: PreviewContext, username: string): string => {
  const person = context.people.get(username);
  if (person === undefined) throw new Error(`the preview has nobody called ${username}`);
  return person.userId;
};

const make = async (context: PreviewContext, slug: string, item: ItemPlan): Promise<void> => {
  context.at(item.at);
  const path = `/api/workspaces/${workspaceId(context, slug)}/work-items`;
  const made = (await context.expectOk(item.creator, 'POST', path, {
    title: item.title,
    body: item.body,
    assigneeId: item.assignee === null ? null : userIdOf(context, item.assignee),
  })) as { id: string };
  if (item.done)
    await context.expectOk(item.creator, 'PATCH', `${path}/${made.id}`, { state: 'done' });
};

const fewItems = (
  creators: readonly PreviewUsername[],
  count: number,
  end: Date,
  assignee: PreviewUsername | null,
): readonly ItemPlan[] =>
  Array.from({ length: count }, (_, index) => ({
    at: new Date(end.getTime() - (count - index) * HOUR),
    creator: creators[index % creators.length] ?? VIEWER,
    title: `${TITLES[(index + 3) % TITLES.length] ?? TITLES[0]} (${String(index)})`,
    body: index % 2 === 0 ? '' : `Açıklama ${String(index)}`,
    assignee: index === 0 ? assignee : null,
    done: index % 3 === 2,
  }));

/** What the API must refuse, attempted as the viewer, each answer kept; one that is taken stops the seed. */
const attemptRefused = async (
  context: PreviewContext,
  what: string,
  slug: string,
  body: unknown,
): Promise<void> => {
  const answer = await context.call(
    VIEWER,
    'POST',
    `/api/workspaces/${workspaceId(context, slug)}/work-items`,
    body,
  );
  if (answer.status < 400) throw new Error(`the API took what it must refuse: ${what}`);
  context.refusals.push({ what, status: answer.status, code: answer.code });
};

export const seedWorkItems: PreviewSeeder = async (context) => {
  for (const item of richItems()) await make(context, WORKSPACE_PLANS.onizleme.slug, item);
  const quiet = new Date(ITEMS_END.getTime() - 10 * HOUR);
  for (const item of fewItems([VIEWER, 'ayse'], FULL_WORKSPACE_LIMIT, quiet, null)) {
    await make(context, WORKSPACE_PLANS.dolu.slug, item);
  }
  for (const item of fewItems(['ayse', 'ilker', 'emma'], 6, quiet, VIEWER)) {
    await make(context, WORKSPACE_PLANS.uye.slug, item);
  }
  for (const item of fewItems(['ilker', 'cagla'], 4, quiet, null)) {
    await make(context, WORKSPACE_PLANS.yasak.slug, item);
  }

  context.at(ITEMS_END);
  const rich = WORKSPACE_PLANS.onizleme.slug;
  await attemptRefused(context, 'a title with a bidi override (U+202E)', rich, {
    title: 'fatura‮gpj.exe',
  });
  await attemptRefused(context, `a title of ${String(WORK_ITEM_TITLE_MAX + 1)} characters`, rich, {
    title: exactly(LONG_TITLE_TEXT, WORK_ITEM_TITLE_MAX + 1, ''),
  });
  await attemptRefused(context, `a body of ${String(WORK_ITEM_BODY_MAX + 1)} characters`, rich, {
    title: 'Çok uzun gövde',
    body: exactly(LONG_BODY_TEXT, WORK_ITEM_BODY_MAX + 1, ''),
  });
  await attemptRefused(context, 'an empty title', rich, { title: '' });
  await attemptRefused(context, 'a title of spaces only', rich, { title: '   ' });
  await attemptRefused(context, 'one item past Dolu Alan’s limit', WORKSPACE_PLANS.dolu.slug, {
    title: 'Bir tane daha',
  });
  await attemptRefused(
    context,
    'an item in Yalnız Sohbet, which projects is not granted',
    WORKSPACE_PLANS.sohbet.slug,
    { title: 'Burada iş öğesi yok' },
  );
};
