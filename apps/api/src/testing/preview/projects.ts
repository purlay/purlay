/**
 * The preview's projects, every one made through the real routes: in Önizleme Atölyesi a set that reads like a working team's —
 * late by a missed stage and by its own date, at risk by an overdue task and by a stage due within the week, due today, on track,
 * done, empty, one whose stage the API refuses to close while a task under it is open, two archived, one led by the member who
 * leaves, names with İ and ı, an emoji, and the longest name a project may have — with tasks given to everybody in the workspace.
 *
 * Its dates are days from the day the seed runs, by the wall clock and not the seed's, in the workspace's zone: health is judged
 * against the workspace's today, so a project made late is still late when somebody opens the preview, and not on track a week after it was seeded.
 * `PROJECT_PLANS` says what each project is meant to show; `projects.test.ts` holds each to the health function, so the words
 * printed for the preview are true.
 *
 * What the approved screens draw (design §6.26) is here too: the İzmir project keeps the key the design shows (`IZM`) and two
 * statuses between to do and done, in their tones; tasks carry priorities; a finished task is finished on its due day (or the
 * seed's day), so a done project reads "Finished" on the day its last task was, before or after its own due date.
 *
 * A project's words are one language's: the workspace is Turkish, so every project is made in Turkish (its template's
 * statuses and types, and the statuses and the stage type the seed adds), but one, which an English-speaking lead runs in
 * English, as a mixed team's would be. No project mixes "To do" with "Sürüyor".
 */
import { sql } from '@purlay/db';
import { PROJECT_NAME_MAX, type PushLocale, type WorkItemPriority } from '@purlay/types';
import { systemClock, type Clock } from '../../platform/clock';
import type { PreviewContext, PreviewSeeder } from './context';
import { DEPARTING, ERASED, VIEWER, type PreviewUsername } from './people';
import { WORKSPACE_PLANS, previewDayOf } from './workspaces';

interface TaskPlan {
  readonly title: string;
  /** Days from the seed's day; none for an undated task. */
  readonly due?: number;
  readonly done?: true;
  readonly assignee?: PreviewUsername;
  readonly priority?: WorkItemPriority;
  /** One of the two statuses between to do and done, in a project that has them (`ProjectPlan.inReview`). */
  readonly status?: 'doing' | 'review';
  /** Its estimate, in hours: what `short_of_time` weighs against the working days left. */
  readonly estimateHours?: number;
}

interface StagePlan extends TaskPlan {
  readonly tasks: readonly TaskPlan[];
}

export interface ProjectPlan {
  readonly name: string;
  /** The language its words are made in; Turkish unless said. */
  readonly language?: PushLocale;
  /** Its key, where it is not the one its name makes. */
  readonly key?: string;
  /** Statuses for work under way and in review between to do and done, each in its tone. */
  readonly inReview?: true;
  /** What it is meant to show, as the health function says it: `projects.test.ts` holds it there. */
  readonly health: 'late' | 'at_risk' | 'on_track' | 'done';
  /** The rule meant to set it, where the plan is there to show one of health's reasons (plan G5.5). */
  readonly reason?: 'blocked_by_late' | 'short_of_time';
  readonly lead?: PreviewUsername;
  readonly start?: number;
  readonly due?: number;
  readonly stages?: readonly StagePlan[];
  readonly tasks?: readonly TaskPlan[];
  readonly archived?: true;
  /** A stage the seed tries to close while a task under it is open, which the gate must refuse. */
  readonly refusedClose?: string;
}

/** A name of exactly the longest length a project may have, with no space at either end to be trimmed. */
const LONGEST_NAME =
  'Merkez ofis, İzmir ve Iğdır depoları için ortak çalışma düzeni: ışıklandırma, güvenlik, temizlik ve bakım sözleşmeleri'
    .padEnd(PROJECT_NAME_MAX, '.')
    .slice(0, PROJECT_NAME_MAX);

const EVERYBODY: readonly PreviewUsername[] = [
  VIEWER,
  'ayse',
  'ilker',
  'cagla',
  'gokhan',
  'isil',
  'sule',
  'emma',
  'oliver',
  DEPARTING,
  ERASED,
];

export const PROJECT_PLANS: readonly ProjectPlan[] = [
  {
    name: 'Yeni şube açılışı — İzmir Alsancak',
    key: 'IZM',
    inReview: true,
    health: 'late',
    lead: 'ayse',
    start: -40,
    due: 25,
    stages: [
      {
        title: 'Yer seçimi',
        due: -25,
        done: true,
        tasks: [
          {
            title: 'Üç adayı gez ve fotoğrafla',
            due: -30,
            done: true,
            assignee: 'ayse',
            priority: 'medium',
          },
          {
            title: 'Kira tekliflerini karşılaştır',
            due: -27,
            done: true,
            assignee: 'gokhan',
            priority: 'high',
          },
        ],
      },
      {
        title: 'Kira ve tadilat',
        due: -9,
        tasks: [
          {
            title: 'Kira sözleşmesini imzala',
            due: -12,
            done: true,
            assignee: VIEWER,
            priority: 'high',
          },
          {
            title: 'Tadilat firması seçimi',
            due: -12,
            assignee: 'ayse',
            priority: 'high',
            status: 'review',
          },
          {
            title: 'Elektrik tesisatını yeniletme',
            due: -6,
            assignee: 'ilker',
            priority: 'urgent',
            status: 'doing',
          },
          { title: 'Zemin kaplaması için usta bul', assignee: 'cagla', priority: 'low' },
        ],
      },
      {
        title: 'Açılış',
        due: 25,
        tasks: [
          { title: 'Açılış davetiyelerini bas', due: 20, assignee: 'isil', priority: 'medium' },
        ],
      },
    ],
  },
  {
    name: 'Ofis taşıma',
    health: 'late',
    lead: 'gokhan',
    start: -30,
    due: -4,
    tasks: [
      { title: 'Taşıma firmasından teklif al', due: -20, done: true, assignee: 'gokhan' },
      { title: 'Kolileri etiketle', due: -6, assignee: 'sule' },
      { title: 'İnternet hattını yeni adrese taşı', assignee: 'oliver' },
    ],
  },
  {
    name: 'Yıl sonu envanter sayımı',
    health: 'at_risk',
    lead: 'ilker',
    start: -10,
    due: 30,
    stages: [
      {
        title: 'Sayım',
        due: 20,
        tasks: [
          { title: 'Iğdır deposu raf listesi', due: -2, assignee: 'isil' },
          { title: 'İstanbul deposu raf listesi', due: 5, assignee: 'emma' },
          { title: 'Sayım ekiplerini belirle', due: -1, done: true, assignee: 'ilker' },
        ],
      },
    ],
  },
  {
    name: 'Web sitesi yenileme',
    health: 'at_risk',
    lead: VIEWER,
    start: -21,
    due: 40,
    stages: [
      {
        title: 'Tasarım',
        due: -7,
        done: true,
        tasks: [{ title: 'Renk ve yazı tipi önerisi', due: -10, done: true, assignee: 'emma' }],
      },
      {
        title: 'İçerik',
        due: 4,
        tasks: [
          { title: 'Hakkımızda metni', due: 3, assignee: 'cagla' },
          { title: 'Ürün fotoğrafları', due: 4, assignee: 'oliver' },
          { title: 'Sık sorulan sorular', assignee: 'sule' },
          { title: 'İletişim formu metinleri', assignee: 'isil' },
          { title: 'İngilizce çeviri', assignee: 'emma' },
        ],
      },
    ],
  },
  {
    name: 'Aylık bülten hazırlığı',
    health: 'at_risk',
    lead: 'sule',
    due: 0,
    tasks: [
      { title: 'Bu ayın haberlerini topla', done: true, assignee: 'sule' },
      { title: 'Bülteni gönder', due: 0, assignee: 'sule' },
    ],
  },
  {
    name: 'Tedarikçi sözleşmeleri yenileme',
    health: 'at_risk',
    lead: 'ilker',
    due: 45,
    refusedClose: 'Hukuk onayı',
    stages: [
      {
        title: 'Hukuk onayı',
        due: 2,
        tasks: [
          { title: 'Ambalaj tedarikçisi sözleşmesi', due: 1, done: true, assignee: 'ilker' },
          { title: 'Kargo sözleşmesindeki ceza maddesi', due: 2, assignee: 'ayse' },
        ],
      },
    ],
  },
  {
    name: 'Müşteri memnuniyeti anketi 2027',
    health: 'on_track',
    lead: 'cagla',
    start: 0,
    due: 60,
    stages: [
      {
        title: 'Soruların hazırlanması',
        due: 14,
        tasks: [
          { title: 'Geçen yılın sorularını gözden geçir', due: 7, assignee: 'cagla' },
          { title: 'Yeni soruları müşteri ekibiyle konuş', due: 10, assignee: 'gokhan' },
        ],
      },
    ],
  },
  {
    name: 'İç eğitim programı: yeni çalışanlar için oryantasyon, mentorluk eşleştirmesi ve ilk doksan günün takibi',
    health: 'on_track',
    lead: 'ayse',
    start: -5,
    due: 90,
    tasks: EVERYBODY.map((person, index) => ({
      title: `Mentorluk görüşmesi ${String(index + 1)}: ilk hafta`,
      due: 10 + index,
      assignee: person,
    })),
  },
  {
    name: '🚀 Mobil uygulama lansmanı',
    health: 'on_track',
    lead: 'oliver',
    due: 50,
    tasks: [
      { title: 'Mağaza açıklamasını yaz', due: 30, assignee: 'oliver' },
      { title: 'Ekran görüntüleri 📱', due: 35, assignee: 'emma' },
    ],
  },
  {
    // Its open item waits on İzmir's overdue wiring (`dependencies.ts`).
    name: 'ışık sistemi bakımı',
    health: 'at_risk',
    reason: 'blocked_by_late',
    lead: DEPARTING,
    tasks: [
      { title: 'Arızalı armatürlerin listesi', assignee: DEPARTING },
      { title: 'Yedek ampul siparişi', done: true, assignee: 'gokhan' },
    ],
  },
  {
    // Its labels wait on the stock count's overdue Iğdır shelf list (`dependencies.ts`).
    name: 'Iğdır deposu düzenleme',
    health: 'at_risk',
    reason: 'blocked_by_late',
    lead: 'isil',
    due: 21,
    tasks: [{ title: 'Raf etiketlerini yenile', due: 12, assignee: 'isil' }],
  },
  {
    // Ninety hours of estimated work for one person, and the stage due in ten days: fewer than ninety working hours.
    name: 'Mobil uygulama 3.2 sürümü',
    health: 'at_risk',
    reason: 'short_of_time',
    lead: 'oliver',
    start: -4,
    due: 60,
    stages: [
      {
        title: 'Beta',
        due: 10,
        tasks: [
          { title: 'Çevrimdışı eşitleme', due: 8, assignee: 'oliver', estimateHours: 30 },
          { title: 'Bildirim ayarları', due: 9, assignee: 'oliver', estimateHours: 30 },
          { title: 'Çökme düzeltmeleri', due: 10, assignee: 'oliver', estimateHours: 30 },
          { title: 'Mağaza notları', due: 10, assignee: 'oliver' },
        ],
      },
    ],
  },
  { name: LONGEST_NAME, health: 'on_track', lead: VIEWER, due: 120 },
  {
    name: 'Spring catalogue',
    language: 'en',
    health: 'done',
    lead: 'emma',
    start: -60,
    due: -10,
    tasks: [
      { title: 'Product selection', due: -40, done: true, assignee: 'emma' },
      { title: 'Print sign-off', due: -15, done: true, assignee: 'oliver' },
    ],
  },
  { name: 'Boş proje — henüz iş eklenmedi', health: 'on_track' },
  {
    name: 'Yaz kampanyası 2026',
    health: 'done',
    lead: 'cagla',
    archived: true,
    tasks: [{ title: 'Kampanya raporu', due: -90, done: true, assignee: 'cagla' }],
  },
  {
    name: 'Eski intranet taşıması',
    health: 'late',
    lead: 'gokhan',
    due: -120,
    archived: true,
    tasks: [{ title: 'Eski sayfaları arşivle', assignee: 'gokhan' }],
  },
];

/** The day `offset` days from `today`, both `YYYY-MM-DD`. */
export const dayFrom = (today: string, offset: number): string => {
  const [year = 0, month = 1, date = 1] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + offset)).toISOString().slice(0, 10);
};

const idOf = (context: PreviewContext, username: PreviewUsername): string => {
  const person = context.people.get(username);
  if (person === undefined) throw new Error(`the preview has nobody called ${username}`);
  return person.userId;
};

interface MadeProject {
  readonly id: string;
  readonly types: readonly {
    readonly id: string;
    readonly name: string;
    readonly glyph: string;
    readonly contains: boolean;
  }[];
  readonly statuses: readonly MadeStatus[];
}

interface MadeStatus {
  readonly id: string;
  readonly name: string;
  readonly category: 'open' | 'done';
  readonly tone: string;
  readonly glyph: string;
}

/** A status as a PUT keeps it: by its id, with what it is. */
const kept = ({ id, name, category, tone, glyph }: MadeStatus): MadeStatus => ({
  id,
  name,
  category,
  tone,
  glyph,
});

/**
 * The words the seed adds to a project, in its language: the statuses an `inReview` project gains between to do and done (the
 * Software team template's own words for them), and the type that holds others (Staged delivery's).
 */
const ADDED_WORDS = {
  tr: { doing: 'Sürüyor', review: 'İncelemede', stage: 'Aşama' },
  en: { doing: 'In progress', review: 'In review', stage: 'Stage' },
} as const satisfies Readonly<Record<PushLocale, unknown>>;

const wordsOf = (plan: ProjectPlan): (typeof ADDED_WORDS)[PushLocale] =>
  ADDED_WORDS[plan.language ?? 'tr'];

const makeProject = async (
  context: PreviewContext,
  base: string,
  today: string,
  plan: ProjectPlan,
): Promise<MadeProject> => {
  let project = (await context.expectOk(VIEWER, 'POST', `${base}/projects`, {
    templateId: 'simple-list',
    name: plan.name,
    locale: plan.language ?? 'tr',
    ...(plan.key === undefined ? {} : { key: plan.key }),
    ...(plan.lead === undefined ? {} : { leadId: idOf(context, plan.lead) }),
    ...(plan.start === undefined ? {} : { startsOn: dayFrom(today, plan.start) }),
    ...(plan.due === undefined ? {} : { dueOn: dayFrom(today, plan.due) }),
  })) as MadeProject;
  if (plan.inReview === true) {
    const [toDo, ...done] = project.statuses;
    project = (await context.expectOk(VIEWER, 'PUT', `${base}/projects/${project.id}/statuses`, {
      statuses: [
        ...(toDo === undefined ? [] : [kept(toDo)]),
        { name: wordsOf(plan).doing, category: 'open', tone: 'blue', glyph: 'half' },
        { name: wordsOf(plan).review, category: 'open', tone: 'violet', glyph: 'three_quarters' },
        ...done.map(kept),
      ],
    })) as MadeProject;
  }
  if (plan.stages === undefined) return project;
  // A project with stages has a type that holds others, after the template's own task.
  return (await context.expectOk(VIEWER, 'PUT', `${base}/projects/${project.id}/types`, {
    types: [
      ...project.types.map(({ id, name, glyph, contains }) => ({ id, name, glyph, contains })),
      { name: wordsOf(plan).stage, glyph: 'stage', contains: true },
    ],
  })) as MadeProject;
};

const makeItem = async (
  context: PreviewContext,
  base: string,
  today: string,
  project: MadeProject,
  fields: { readonly typeId?: string; readonly parentId?: string },
  plan: TaskPlan,
): Promise<string> => {
  const status =
    plan.status === undefined
      ? undefined
      : project.statuses.find((candidate) =>
          Object.values(ADDED_WORDS).some(
            (words) => words[plan.status ?? 'doing'] === candidate.name,
          ),
        );
  const made = (await context.expectOk(VIEWER, 'POST', `${base}/work-items`, {
    title: plan.title,
    projectId: project.id,
    ...fields,
    ...(plan.due === undefined ? {} : { dueOn: dayFrom(today, plan.due) }),
    ...(plan.assignee === undefined ? {} : { assigneeId: idOf(context, plan.assignee) }),
    ...(plan.priority === undefined ? {} : { priority: plan.priority }),
    ...(status === undefined ? {} : { statusId: status.id }),
  })) as { readonly id: string };
  // An estimate is a change, not a field of the make (`CreateWorkItemRequest`).
  if (plan.estimateHours !== undefined)
    await context.expectOk(VIEWER, 'PATCH', `${base}/work-items/${made.id}`, {
      estimateMinutes: plan.estimateHours * 60,
    });
  return made.id;
};

/** The hour of a day things are finished at in the preview, in UTC: an afternoon in Istanbul and in London. */
const FINISHED_AT_HOUR = 'T13:30:00.000Z';

/**
 * Finished on its due day when that is past, else on the seed's day: the instant the request is judged at, so its `completedAt`
 * and its project's finish are days a person reads as when the work was done.
 */
const close = async (
  context: PreviewContext,
  base: string,
  today: string,
  id: string,
  plan: TaskPlan,
): Promise<void> => {
  const day = plan.due !== undefined && plan.due <= 0 ? dayFrom(today, plan.due) : today;
  context.at(new Date(`${day}${FINISHED_AT_HOUR}`));
  await context.expectOk(VIEWER, 'PATCH', `${base}/work-items/${id}`, { state: 'done' });
};

/** The earliest day a plan's work was finished on, or its start: the day its project and items are made, before any finish. */
const madeOn = (today: string, plan: ProjectPlan): string => {
  const tasks: readonly TaskPlan[] = [
    ...(plan.tasks ?? []),
    ...(plan.stages ?? []).flatMap((stage) => [stage, ...stage.tasks]),
  ];
  const offsets = tasks.flatMap((task) => (task.due === undefined ? [] : [task.due]));
  return dayFrom(today, Math.min(plan.start ?? 0, ...offsets, 0) - 1);
};

/** Seeds Önizleme Atölyesi's projects against the wall clock's day (`clock`, the system's unless a test sets another). */
const seedProjectsAt =
  (clock: Clock): PreviewSeeder =>
  async (context) => {
    const workspace = context.workspaces.get(WORKSPACE_PLANS.onizleme.slug);
    if (workspace === undefined) throw new Error('the preview has no Önizleme Atölyesi');
    const base = `/api/workspaces/${workspace.id}`;
    const today = previewDayOf(clock.now());
    // The seed's clock as the items before left it, given back once the projects are made.
    const resume = context.clock.now();
    for (const plan of PROJECT_PLANS) {
      context.at(new Date(`${madeOn(today, plan)}T07:00:00.000Z`));
      const project = await makeProject(context, base, today, plan);
      // What is finished waits until everything is made: a task made into a project already done reopens it, and a finish with
      // its reopening a minute later is a history nobody lived.
      const closings: (() => Promise<void>)[] = [];
      const stageType = project.types.find((type) => type.contains)?.id;
      for (const stage of plan.stages ?? []) {
        const stageId = await makeItem(
          context,
          base,
          today,
          project,
          stageType === undefined ? {} : { typeId: stageType },
          stage,
        );
        for (const task of stage.tasks) {
          const taskId = await makeItem(context, base, today, project, { parentId: stageId }, task);
          if (task.done === true) closings.push(() => close(context, base, today, taskId, task));
        }
        if (stage.done === true) closings.push(() => close(context, base, today, stageId, stage));
        if (plan.refusedClose === stage.title)
          closings.push(async () => {
            const answer = await context.call(VIEWER, 'PATCH', `${base}/work-items/${stageId}`, {
              state: 'done',
            });
            if (answer.status < 400)
              throw new Error(`the gate let ${stage.title} close over an open task`);
            context.refusals.push({
              what: `closing the stage “${stage.title}” while a task under it is open`,
              status: answer.status,
              code: answer.code,
            });
          });
      }
      for (const task of plan.tasks ?? []) {
        const taskId = await makeItem(context, base, today, project, {}, task);
        if (task.done === true) closings.push(() => close(context, base, today, taskId, task));
      }
      for (const closing of closings) await closing();
      if (plan.archived === true) {
        await context.expectOk(VIEWER, 'PATCH', `${base}/projects/${project.id}`, {
          archived: true,
        });
      }
    }
    context.at(resume);
    // The log is recorded from the day the seed's first line is dated, not from the day the seed ran: the note under the week
    // says "Recorded since", and no row of it may be older than that.
    await sql`update project_events_since
              set recorded_since = least(recorded_since, (select min(occurred_at) from project_events))`.execute(
      context.database,
    );
    await sql`update workspaces set created_at = least(created_at, (select min(occurred_at) from project_events))
              where id = ${workspace.id}`.execute(context.database);
    const shown = PROJECT_PLANS.filter((plan) => plan.archived !== true);
    const count = (health: ProjectPlan['health']): number =>
      shown.filter((plan) => plan.health === health).length;
    context.notes.push(
      `Önizleme Atölyesi’s projects as planned (against ${today}): late ${String(count('late'))}, at risk ${String(count('at_risk'))}, on track ${String(count('on_track'))}, done ${String(count('done'))}; archived ${String(PROJECT_PLANS.length - shown.length)}`,
    );
  };

export const seedProjects: PreviewSeeder = seedProjectsAt(systemClock);
