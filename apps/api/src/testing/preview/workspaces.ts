/**
 * The preview's workspaces, each made to show one thing: Önizleme Atölyesi (every role and ~300 items), Dolu Alan (at its work-item
 * limit), Komşu Ekip (the viewer a plain member), Yasak Bölge (the viewer not in it) and Yalnız Sohbet (chat without projects).
 *
 * Through the routes: each workspace's making, the admins' promotion. Written directly, because no route does it: the members
 * (an invitation is accepted by mail, which the preview has none of) and the guest whose access names projects (a guest is
 * admitted by an invitation too). The limit and the grant are written with the operator's own writers, the ones `quota:set` and
 * `entitlements:apply` and the console call: an operator is nobody a request can be made as.
 */
import { composition } from '../../composition';
import { applyEntitlements } from '../../modules/entitlements/apply';
import { operateQuota } from '../../modules/quotas/operate';
import type { QuotaKind } from '../../platform/quotas';
import { atomicallyOn } from '../../platform/transactions';
import type { PreviewContext, PreviewSeeder } from './context';
import { VIEWER, type PreviewUsername } from './people';

export const FULL_WORKSPACE_LIMIT = 5;
const WORK_ITEMS_KIND: QuotaKind = 'projects:items';

interface Plan {
  readonly slug: string;
  readonly name: string;
  readonly owner: PreviewUsername;
  readonly admins: readonly PreviewUsername[];
  readonly members: readonly PreviewUsername[];
  readonly guests: readonly PreviewUsername[];
  readonly shows: string;
}

export const WORKSPACE_PLANS = {
  onizleme: {
    slug: 'onizleme',
    name: 'Önizleme Atölyesi',
    owner: VIEWER,
    admins: ['ayse', 'ilker'],
    members: ['cagla', 'gokhan', 'isil', 'sule', 'emma', 'oliver', 'burak', 'nora'],
    guests: ['umit'],
    shows:
      'you are the owner; every role, a member who left, an erased account, ~300 items of every shape',
  },
  dolu: {
    slug: 'dolu',
    name: 'Dolu Alan',
    owner: VIEWER,
    admins: [],
    members: ['ayse'],
    guests: [],
    shows: `at its limit of ${String(FULL_WORKSPACE_LIMIT)} work items: Add item is refused`,
  },
  uye: {
    slug: 'uye',
    name: 'Komşu Ekip',
    owner: 'ayse',
    admins: [],
    members: [VIEWER, 'ilker', 'emma'],
    guests: [],
    shows: 'you are a plain member; items made by others, which you cannot delete',
  },
  yasak: {
    slug: 'yasak',
    name: 'Yasak Bölge',
    owner: 'ilker',
    admins: [],
    members: ['cagla'],
    guests: [],
    shows: 'you are not in it: the not-found state',
  },
  sohbet: {
    slug: 'sohbet',
    name: 'Yalnız Sohbet',
    owner: VIEWER,
    admins: [],
    members: ['gokhan'],
    guests: [],
    shows: 'chat only: projects is not granted, so its paths answer as a module that is not run',
  },
} as const satisfies Record<string, Plan>;

const personOf = (context: PreviewContext, username: string): string => {
  const person = context.people.get(username);
  if (person === undefined) throw new Error(`the preview has nobody called ${username}`);
  return person.userId;
};

const makeWorkspace = async (context: PreviewContext, plan: Plan): Promise<void> => {
  const made = (await context.expectOk(plan.owner, 'POST', '/api/workspaces', {
    name: plan.name,
    slug: plan.slug,
  })) as { id: string };
  for (const username of [...plan.admins, ...plan.members]) {
    await context.database
      .insertInto('workspace_members')
      .values({
        workspace_id: made.id,
        user_id: personOf(context, username),
        role: 'member',
        joined_at: context.clock.now(),
      })
      .execute();
  }
  for (const username of plan.admins) {
    await context.expectOk(
      plan.owner,
      'PATCH',
      `/api/workspaces/${made.id}/members/${personOf(context, username)}`,
      { role: 'admin' },
    );
  }
  for (const username of plan.guests) {
    await context.database
      .insertInto('workspace_members')
      .values({
        workspace_id: made.id,
        user_id: personOf(context, username),
        access_kind: 'guest',
        guest_since: context.clock.now(),
        guest_modules: ['projects'],
        joined_at: context.clock.now(),
      })
      .execute();
  }
  context.workspaces.set(plan.slug, {
    id: made.id,
    slug: plan.slug,
    name: plan.name,
    shows: plan.shows,
  });
};

const lowerTheLimit = async (context: PreviewContext): Promise<void> => {
  const operated = await atomicallyOn(context.database)(
    async (transaction) =>
      await operateQuota(transaction, context.clock, {
        slug: WORKSPACE_PLANS.dolu.slug,
        kind: WORK_ITEMS_KIND,
        limit: FULL_WORKSPACE_LIMIT,
        reason: 'The preview shows a workspace at its work-item limit.',
      }),
  );
  if (operated.kind !== 'done') throw new Error(`the limit was not lowered: ${operated.kind}`);
};

const withholdProjects = async (context: PreviewContext): Promise<void> => {
  const workspace = context.workspaces.get(WORKSPACE_PLANS.sohbet.slug);
  if (workspace === undefined) throw new Error('the chat-only workspace was not made');
  const catalogue = {
    carried: composition.bundled.map((module) => module.manifest),
    mode: composition.entitlementMode,
  };
  await atomicallyOn(context.database)(
    async (transaction) =>
      await applyEntitlements(
        transaction,
        context.clock,
        catalogue,
        { source: 'operator', userId: null },
        [{ workspaceId: workspace.id, module: 'projects', state: 'off' }],
      ),
  );
};

export const seedWorkspaces: PreviewSeeder = async (context) => {
  for (const plan of Object.values(WORKSPACE_PLANS)) await makeWorkspace(context, plan);
  await lowerTheLimit(context);
  await withholdProjects(context);
  context.notes.push(
    'A projects-only workspace cannot be made: chat is in every workspace that runs it (entitlement "always", design §4.1, §8).',
  );
};
