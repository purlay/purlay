/**
 * A person's reminders on work items through HTTP (D-522): `work-items/:itemId/reminders`, and `item-reminders`, their own over the
 * workspace. Who may ask is settled by the core's read of the membership, outside the module's share, as every route of projects does.
 * None is set or changed on an item of an archived project, which is asked before the body is read (`../write-rule.ts`, D-371); one
 * is removed there, and a guest is refused nothing, as a reminder changes no item and is theirs alone. No answer says that somebody else has one.
 */
import { Elysia, type AnyElysia } from 'elysia';
import {
  ChangeItemReminderRequest,
  MyItemRemindersQuery,
  SetItemReminderRequest,
} from '@purlay/types';
import { atomicallyIn } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { queryOf, validated } from '../../../ingress/http/validate';
import { changeItemReminder, removeItemReminder, setItemReminder } from '../item-reminder-changes';
import { itemReminders, myItemReminders } from '../item-reminders';
import type { ProjectsDb, ProjectsTx } from '../schema';
import { requireItemInUse } from '../write-rule';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

const readOwn = async <Answer>(
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
  read: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(async (transaction) => await read(transaction, context));
};

const writeOwn = async <Answer>(
  { auth, database, clock }: Dependencies,
  request: Request,
  workspaceId: string,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyIn(
    database,
    clock,
    sessionId,
    context,
    async (transaction) => await write(transaction, context),
  );
};

export const itemReminderRoutes = (dependencies: Dependencies): AnyElysia => {
  const { clock } = dependencies;
  return new Elysia()
    .get(
      '/api/workspaces/:workspaceId/item-reminders',
      async ({ request, params: { workspaceId } }) =>
        await readOwn(dependencies, request, workspaceId, async (transaction, context) => {
          const query = validated(MyItemRemindersQuery, queryOf(new URL(request.url)));
          return await myItemReminders(transaction, context, query);
        }),
    )
    .get(
      '/api/workspaces/:workspaceId/work-items/:itemId/reminders',
      async ({ request, params: { workspaceId, itemId } }) =>
        await readOwn(
          dependencies,
          request,
          workspaceId,
          async (transaction, context) => await itemReminders(transaction, context, itemId),
        ),
    )
    .post(
      '/api/workspaces/:workspaceId/work-items/:itemId/reminders',
      async ({ request, params, body, set }) => {
        const { reminder, made } = await writeOwn(
          dependencies,
          request,
          params.workspaceId,
          async (transaction, context) => {
            await requireItemInUse(transaction, context, params.itemId);
            const input = validated(SetItemReminderRequest, body);
            return await setItemReminder(transaction, clock, context, params.itemId, input);
          },
        );
        set.status = made ? 201 : 200;
        return reminder;
      },
    )
    .patch(
      '/api/workspaces/:workspaceId/work-items/:itemId/reminders/:reminderId',
      async ({ request, params, body }) =>
        await writeOwn(dependencies, request, params.workspaceId, async (transaction, context) => {
          const { itemId, reminderId } = params;
          await requireItemInUse(transaction, context, itemId);
          const input = validated(ChangeItemReminderRequest, body);
          return await changeItemReminder(transaction, clock, context, itemId, reminderId, input);
        }),
    )
    .delete(
      '/api/workspaces/:workspaceId/work-items/:itemId/reminders/:reminderId',
      async ({ request, params, set }) => {
        await writeOwn(dependencies, request, params.workspaceId, async (transaction, context) => {
          await removeItemReminder(transaction, context, params.itemId, params.reminderId);
        });
        set.status = 204;
        return null;
      },
    );
};
