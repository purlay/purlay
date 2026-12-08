/**
 * The preview's dependencies (plan G2.9, design §6.12, §6.29): links between the seeded projects' open work, made through the
 * route by the owner after every project and finish (the one into an archived project as it was before the archive), so the panel's Blocked by and Blocks, the Blocked chip, Filter → Blocked and
 * the dashboard's blocked items are seen with what they are drawn for:
 *
 * - a chain of three across two projects: İzmir's overdue wiring blocks its flooring, which blocks the office move's internet line;
 * - an overdue blocker in another project: the stock count's Iğdır shelf list blocks the Iğdır depot's labels;
 * - a project whose lead leaves (`ışık sistemi bakımı`, its lead Burak removed by `departures.ts`): its open item is blocked by
 *   İzmir's wiring, so only an owner or an admin may finish it anyway;
 * - a blocker in an archived project: the old intranet's open item blocks the website's contact form, drawn "(archived project)";
 * - two items of two projects related, neither waiting;
 * - an On-track project waiting on another's work not yet late: the survey's customer questions wait on the app launch's store
 *   text, which the Overview says in the quiet ink (plan G5.5).
 *
 * The overdue blockers make `ışık sistemi bakımı` and `Iğdır deposu düzenleme` at risk, "Waiting on a late item".
 *
 * Staged delivery's stages (`work.ts`) are each blocked by the one before by the template itself: the blocked stage. Then a
 * member's finish of a blocked task is refused, as the refusals list says, and nothing is stored.
 */
import { messageId } from '@purlay/types';
import type { PreviewContext, PreviewSeeder } from './context';
import { VIEWER } from './people';
import { WORKSPACE_PLANS } from './workspaces';

/** An item of a seeded project, by the project's name and its title (`PROJECT_PLANS`). */
export interface PlannedEnd {
  readonly project: string;
  readonly title: string;
}

export interface DependencyPlan {
  readonly kind: 'blocks' | 'relates';
  readonly from: PlannedEnd;
  readonly to: PlannedEnd;
}

const IZMIR = 'Yeni şube açılışı — İzmir Alsancak';
const WIRING: PlannedEnd = { project: IZMIR, title: 'Elektrik tesisatını yeniletme' };
const FLOORING: PlannedEnd = { project: IZMIR, title: 'Zemin kaplaması için usta bul' };
const INTERNET: PlannedEnd = { project: 'Ofis taşıma', title: 'İnternet hattını yeni adrese taşı' };

export const DEPENDENCY_PLANS: readonly DependencyPlan[] = [
  { kind: 'blocks', from: WIRING, to: FLOORING },
  { kind: 'blocks', from: FLOORING, to: INTERNET },
  {
    kind: 'blocks',
    from: { project: 'Yıl sonu envanter sayımı', title: 'Iğdır deposu raf listesi' },
    to: { project: 'Iğdır deposu düzenleme', title: 'Raf etiketlerini yenile' },
  },
  {
    kind: 'blocks',
    from: WIRING,
    to: { project: 'ışık sistemi bakımı', title: 'Arızalı armatürlerin listesi' },
  },
  {
    kind: 'blocks',
    from: { project: 'Eski intranet taşıması', title: 'Eski sayfaları arşivle' },
    to: { project: 'Web sitesi yenileme', title: 'İletişim formu metinleri' },
  },
  {
    kind: 'blocks',
    from: { project: '🚀 Mobil uygulama lansmanı', title: 'Mağaza açıklamasını yaz' },
    to: {
      project: 'Müşteri memnuniyeti anketi 2027',
      title: 'Yeni soruları müşteri ekibiyle konuş',
    },
  },
  {
    kind: 'relates',
    from: { project: 'Web sitesi yenileme', title: 'Ürün fotoğrafları' },
    to: { project: '🚀 Mobil uygulama lansmanı', title: 'Ekran görüntüleri 📱' },
  },
];

/** The project whose lead the seed removes: its blocked item is finished anyway only by an owner or an admin. */
export const LEADLESS_PROJECT = 'ışık sistemi bakımı';

/** The blocked task a member tries to finish, which the API must refuse, and who tries. */
const REFUSED_FINISH = { end: INTERNET, who: 'oliver' } as const;

/** A seeded item by its project's name and its title, and whether that project is archived. */
const endOf = async (
  context: PreviewContext,
  workspaceId: string,
  end: PlannedEnd,
): Promise<{ readonly id: string; readonly archived: boolean }> => {
  const row = await context.database
    .selectFrom('work_items')
    .innerJoin('projects', 'projects.id', 'work_items.project_id')
    .select(['work_items.id', 'projects.archived_at'])
    .where('work_items.workspace_id', '=', workspaceId)
    .where('projects.name', '=', end.project)
    .where('work_items.title', '=', end.title)
    .executeTakeFirstOrThrow();
  return { id: row.id, archived: row.archived_at !== null };
};

export const seedDependencies: PreviewSeeder = async (context) => {
  const workspace = context.workspaces.get(WORKSPACE_PLANS.onizleme.slug);
  if (workspace === undefined) throw new Error('the preview has no Önizleme Atölyesi');
  const owner = context.people.get(VIEWER);
  if (owner === undefined) throw new Error('the preview has no owner');
  const path = `/api/workspaces/${workspace.id}/work-items`;
  for (const plan of DEPENDENCY_PLANS) {
    const from = await endOf(context, workspace.id, plan.from);
    const to = await endOf(context, workspace.id, plan.to);
    if (from.archived || to.archived) {
      // Made before its project was archived, as a team's would be: the route writes nothing into an archived project (D-371),
      // and the projects were archived by `projects.ts` already, so the link is written as the route would have written it then.
      await context.database
        .insertInto('work_item_links')
        .values({
          id: messageId(context.clock.now()),
          workspace_id: workspace.id,
          kind: plan.kind,
          source_id: from.id,
          target_id: to.id,
          created_by: owner.userId,
        })
        .execute();
      continue;
    }
    await context.expectOk(VIEWER, 'POST', `${path}/${from.id}/links`, {
      kind: plan.kind,
      otherId: to.id,
    });
  }
  const blocked = await endOf(context, workspace.id, REFUSED_FINISH.end);
  const answer = await context.call(REFUSED_FINISH.who, 'PATCH', `${path}/${blocked.id}`, {
    state: 'done',
  });
  if (answer.status < 400)
    throw new Error(`${REFUSED_FINISH.end.title} finished over an open blocker`);
  context.refusals.push({
    what: `finishing “${REFUSED_FINISH.end.title}” while what blocks it is open`,
    status: answer.status,
    code: answer.code,
  });
  context.notes.push(
    `Önizleme Atölyesi’s dependencies: ${String(DEPENDENCY_PLANS.filter((plan) => plan.kind === 'blocks').length)} blocking links across projects (a chain of three, an overdue blocker elsewhere, one in an archived project, one into “${LEADLESS_PROJECT}”, whose lead leaves, an On-track project waiting on work not yet late), ${String(DEPENDENCY_PLANS.filter((plan) => plan.kind === 'relates').length)} related; Müşteri kurulumu’s stages each blocked by the one before`,
  );
};
