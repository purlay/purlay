/**
 * The preview's work inside a project (D-366, the projects plan's M3): what the owner clicks through to see three levels, the
 * two shipped templates beside Simple list, comments with mentions and follows, and a project at each size the budgets name.
 *
 * - *Müşteri kurulumu* from Staged delivery, started on the seed's day: five dated stages, the owner its lead; under *Plan*, two
 *   tasks with sub-tasks (three levels), assigned to members; comments on a task mentioning a member, who answers.
 * - *Mobil uygulama* from Software team: an epic with a task and its sub-tasks, and a bug.
 * - *Ofis düzeni* from Blank (G1.12): its four statuses in use, and the owner's open items in every group My work draws —
 *   overdue, today, this week (where the week has a day left), later and with no date (G1.15).
 * - *Orta boy proje* (300 items over three levels), made by SQL as the tests' worlds are (`testing/projects-volume.ts`), the
 *   owner its lead, so a list and a board are seen at a working team's size. Its tasks and sub-tasks are in a hand order that is
 *   not the order they were made in (design §6.28), so Manual order is seen to be one. Its items were made and finished over the last
 *   twelve weeks, a few a day, so the Overview's dashboard reads a portfolio's pace and calendar, not one bulk day (G0b.5).
 *   The 5 000-item project lives in the volume tests' worlds only: in the preview it was one day of 2 345 finishes that every
 *   chart drew as the portfolio's history.
 *
 * Every date is relative to the seed's day. Requests go through the routes as people, so the gates, depths, follows and notices
 * are the product's own.
 */
import { sql } from '@purlay/db';
import {
  projectKeyFrom,
  uniqueProjectKey,
  type ProjectDetail,
  type WorkItem,
  type WorkItemComment,
} from '@purlay/types';
import { systemClock } from '../../platform/clock';
import { aProjectWorld, PROJECT_WORLDS, VOLUME_DAY_ZERO } from '../projects-volume';
import type { PreviewContext, PreviewSeeder } from './context';
import { VIEWER, type PreviewUsername } from './people';
import { WORKSPACE_PLANS, previewDayOf } from './workspaces';

/** The days back over which the typical project's done items were finished, and its open ones made (G0b.5). */
const FINISHED_SPREAD_DAYS = 70;
const MADE_SPREAD_DAYS = 84;

/** The day the seed runs on, in the workspace's zone: every date here counts from it. */
const today = (): string => previewDayOf(systemClock.now());

const dayFrom = (day: string, offset: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);

interface Placed {
  readonly projectId: string;
  readonly path: string;
}

const item = async (
  context: PreviewContext,
  who: PreviewUsername,
  at: Placed,
  body: Readonly<Record<string, unknown>>,
): Promise<WorkItem> =>
  (await context.expectOk(who, 'POST', at.path, { projectId: at.projectId, ...body })) as WorkItem;

const mention = (context: PreviewContext, username: PreviewUsername): string => {
  const person = context.people.get(username);
  if (person === undefined) throw new Error(`${username} is not in the preview`);
  return `<@${person.userId}>`;
};

export const seedWork: PreviewSeeder = async (context) => {
  const workspace = context.workspaces.get(WORKSPACE_PLANS.onizleme.slug);
  const owner = context.people.get(VIEWER);
  if (workspace === undefined || owner === undefined)
    throw new Error('the preview’s work is seeded into Önizleme Atölyesi, by its owner');
  const projects = `/api/workspaces/${workspace.id}/projects`;
  const path = `/api/workspaces/${workspace.id}/work-items`;
  const start = today();

  const staged = (await context.expectOk(VIEWER, 'POST', projects, {
    templateId: 'staged-delivery',
    name: 'Müşteri kurulumu',
    // The workspace is Turkish: the template's stages, statuses and types are made in Turkish.
    locale: 'tr',
    leadId: owner.userId,
    startsOn: start,
    dueOn: dayFrom(start, 98),
  })) as ProjectDetail;
  const firstStage = (
    await context.database
      .selectFrom('work_items')
      .select('id')
      .where('project_id', '=', staged.id)
      .orderBy('due_on')
      .limit(1)
      .executeTakeFirstOrThrow()
  ).id;
  const inStaged = { projectId: staged.id, path };
  const brief = await item(context, VIEWER, inStaged, {
    title: 'İş 1 — Kapsam belgesi',
    parentId: firstStage,
    assigneeId: context.people.get('cagla')?.userId,
    dueOn: dayFrom(start, 7),
  });
  await item(context, 'cagla', inStaged, {
    title: 'ışık testi',
    parentId: brief.id,
    dueOn: dayFrom(start, 5),
  });
  await item(context, 'cagla', inStaged, {
    title: 'Iğdır deposu ölçüleri',
    parentId: brief.id,
    dueOn: dayFrom(start, -2),
  });
  const kickoff = await item(context, 'ayse', inStaged, {
    title: 'Açılış toplantısı',
    parentId: firstStage,
    assigneeId: context.people.get('gokhan')?.userId,
    dueOn: dayFrom(start, 3),
  });
  await item(context, 'gokhan', inStaged, { title: 'Davet listesi', parentId: kickoff.id });
  const comments = `${path}/${brief.id}/comments`;
  const asked = (await context.expectOk(VIEWER, 'POST', comments, {
    body: `${mention(context, 'cagla')} ölçüleri cuma gününe kadar ekleyebilir misiniz? 📐`,
  })) as WorkItemComment;
  await context.expectOk('cagla', 'POST', comments, {
    body: `Tamam, ${mention(context, VIEWER)} — Iğdır için ışık testini de ekliyorum.`,
  });
  await context.expectOk('ilker', 'PUT', `${path}/${brief.id}/follow`);
  if (asked.kind !== 'comment') throw new Error('a comment was not made');

  const software = (await context.expectOk(VIEWER, 'POST', projects, {
    templateId: 'software-team',
    name: 'Mobil uygulama',
    locale: 'tr',
    leadId: owner.userId,
    dueOn: dayFrom(start, 45),
  })) as ProjectDetail;
  const typeOf = (name: string): string | undefined =>
    software.types.find((type) => type.glyph === name)?.id;
  const inSoftware = { projectId: software.id, path };
  const epic = await item(context, VIEWER, inSoftware, {
    title: 'Çevrimdışı çalışma',
    typeId: typeOf('epic'),
    dueOn: dayFrom(start, 30),
  });
  const sync = await item(context, 'emma', inSoftware, {
    title: 'Sync queue',
    typeId: typeOf('task'),
    parentId: epic.id,
    assigneeId: context.people.get('emma')?.userId,
    dueOn: dayFrom(start, 14),
  });
  await item(context, 'emma', inSoftware, {
    title: 'Retry with backoff',
    typeId: typeOf('task'),
    parentId: sync.id,
  });
  await item(context, 'oliver', inSoftware, {
    title: 'Crash on İstanbul locale dates',
    typeId: typeOf('bug'),
    assigneeId: context.people.get('oliver')?.userId,
  });

  const blank = (await context.expectOk(VIEWER, 'POST', projects, {
    templateId: 'blank',
    name: 'Ofis düzeni',
    locale: 'tr',
    leadId: owner.userId,
    dueOn: dayFrom(start, 21),
  })) as ProjectDetail;
  const inBlank = { projectId: blank.id, path };
  const statusAt = (position: number): string | undefined =>
    blank.statuses.find((status) => status.position === position)?.id;
  // Days left in the seed's week (Monday to Sunday): "this week" is drawn only while the week has one.
  const weekLeft = 7 - (((new Date(`${start}T00:00:00Z`).getUTCDay() + 6) % 7) + 1);
  const mine: readonly (readonly [string, number | null, number])[] = [
    ['Toplantı odası için perde seç', -3, 1],
    ['Yazıcı kartuşlarını sipariş et', 0, 0],
    ...(weekLeft > 0 ? [['Masa yerleşim planını paylaş', Math.min(2, weekLeft), 2] as const] : []),
    ['Yeni dolapların montajı', 14, 0],
    ['Bitki bakımı için firma araştır', null, 0],
  ];
  for (const [title, due, position] of mine) {
    await item(context, VIEWER, inBlank, {
      title,
      assigneeId: owner.userId,
      statusId: statusAt(position),
      ...(due === null ? {} : { dueOn: dayFrom(start, due) }),
    });
  }
  await item(context, 'ayse', inBlank, {
    title: 'Eski mobilyaların bağışı',
    assigneeId: context.people.get('ayse')?.userId,
    statusId: statusAt(3),
  });

  // Its members, not its guests, hold the large projects' items and last changed them, so rows name people, not the owner alone.
  const people = (
    await context.database
      .selectFrom('workspace_members')
      .select('user_id')
      .where('workspace_id', '=', workspace.id)
      .where('role', 'in', ['owner', 'admin', 'member'])
      .orderBy('user_id')
      .execute()
  ).map((row) => row.user_id);
  for (const [shape, name] of [[PROJECT_WORLDS.typical, 'Orta boy proje — üç düzey']] as const) {
    const world = await aProjectWorld(context.database, shape, {
      workspaceId: workspace.id,
      ownerId: owner.userId,
      people,
    });
    // Named as a person would name it, its key the one its name makes among the workspace's (design §6.26).
    const taken = await context.database
      .selectFrom('projects')
      .select('key')
      .where('workspace_id', '=', workspace.id)
      .where('id', '<>', world.projectId)
      .execute();
    const key = uniqueProjectKey(projectKeyFrom(name), new Set(taken.map((row) => row.key)));
    await context.database
      .updateTable('projects')
      .set({ name, key, starts_on: start })
      .where('id', '=', world.projectId)
      .execute();
    // The worlds' few English words, said in Turkish as the rest of this workspace's projects are.
    for (const [table, english, turkish] of [
      ['project_types', 'Task', 'Görev'],
      ['project_statuses', 'In progress', 'Sürüyor'],
    ] as const) {
      await context.database
        .updateTable(table)
        .set({ name: turkish })
        .where('project_id', '=', world.projectId)
        .where('name', '=', english)
        .execute();
    }
    // The worlds are dated from a fixed day; here every date counts from the seed's, as the rest of the preview's do.
    await sql`update work_items set due_on = due_on + (${start}::date - ${VOLUME_DAY_ZERO}::date)
              where project_id = ${world.projectId} and due_on is not null`.execute(
      context.database,
    );
    // Made and finished as a team works, not in one statement's instant: each done item finished on one of the last ten
    // weeks' days, made one to fourteen days before; each open one made on one of the last twelve weeks' days. The spread is
    // the item's number's, so every seed draws the same history.
    await sql`update work_items
              set completed_at = ${start}::date - ((number * 37) % ${FINISHED_SPREAD_DAYS}) * interval '1 day'
                                 + interval '13 hours 30 minutes',
                  created_at = ${start}::date - ((number * 37) % ${FINISHED_SPREAD_DAYS}) * interval '1 day'
                               - (1 + number % 14) * interval '1 day' + interval '9 hours',
                  updated_at = ${start}::date - ((number * 37) % ${FINISHED_SPREAD_DAYS}) * interval '1 day'
                               + interval '13 hours 30 minutes'
              where project_id = ${world.projectId} and completed_at is not null`.execute(
      context.database,
    );
    await sql`update work_items
              set created_at = ${start}::date - ((number * 29) % ${MADE_SPREAD_DAYS}) * interval '1 day'
                               + interval '9 hours',
                  updated_at = ${start}::date - ((number * 29) % ${MADE_SPREAD_DAYS}) * interval '1 day'
                               + interval '9 hours'
              where project_id = ${world.projectId} and completed_at is null`.execute(
      context.database,
    );
    // A hand order (design §6.28): under each stage and each task, its items in an order a person set, not the one they were
    // made in. The stages keep the plan's; each key four hexadecimal digits and a digit, so none ends on zero.
    await sql`update work_items as item set rank = placed.rank
              from (select id, lpad(to_hex(row_number() over (partition by parent_id
                                                               order by (number * 37) % 97, number)), 4, '0') || 'V' as rank
                      from work_items where project_id = ${world.projectId} and parent_id is not null) as placed
              where item.id = placed.id`.execute(context.database);
  }
};
