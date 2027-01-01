/**
 * The zone a workspace's days are read in (D-375, amended 2026-12-04): an owner's or an admin's setting, or its creator's zone
 * kept when it was made, an IANA name the runtime knows and stored as it spells it, or none. What reads it reads it through
 * `zoneOfDays`, so an unset zone is UTC everywhere, and the server sends the result with the session (`effectiveTimeZone`).
 */
import type { Transaction } from '@purlay/db';
import { canonicalTimeZone, zoneOfDays } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import {
  requireWorkspaceMembership,
  workspaceNotFound,
  type WorkspaceContext,
} from '../../platform/tenancy';
import { recordAudit } from '../audit/audit';
import { existingWorkspace } from '../../platform/workspace-standing';

const managersOnly = (): AppError =>
  new AppError({
    code: 'FORBIDDEN',
    message: 'Only an owner or admin can change the workspace time zone.',
  });

const unknownZone = (): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'That time zone is not one we know.',
    details: { fields: { timeZone: 'is not a known time zone' } },
  });

/** A zone asked for, as the runtime spells it; one it cannot format in is refused on the field. */
export const knownTimeZone = (requested: string): string => {
  const zone = canonicalTimeZone(requested.trim());
  if (zone === null) throw unknownZone();
  return zone;
};

/** What a change of the zone did: the zone as saved and the zone the days are read in, and the members to tell, nobody when it was already that one. */
export interface TimeZoneChange {
  readonly timeZone: string | null;
  readonly effectiveTimeZone: string;
  readonly memberIds: readonly string[];
}

export const setWorkspaceTimeZone = async (
  transaction: Transaction,
  clock: Clock,
  context: WorkspaceContext,
  requested: string | null,
): Promise<TimeZoneChange> => {
  if (context.role === 'member') throw managersOnly();
  const zone = requested === null ? null : knownTimeZone(requested);
  // The workspace's row first, as every writer that holds several rows takes it (projects' `lock-order.ts` level 0), so two
  // changes take turns and the trail's "from" is the zone the change replaced. No key update: the key share a projects
  // write's foreign keys take of the row goes on meanwhile, as nothing a write records waits on the zone being settled.
  const workspace = await transaction
    .selectFrom('workspaces')
    .select('time_zone')
    .where('id', '=', context.workspaceId)
    .where(existingWorkspace())
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (workspace === undefined) throw workspaceNotFound();
  const current = await requireWorkspaceMembership(
    transaction,
    context.userId,
    context.workspaceId,
  );
  if (current.role === 'member') throw managersOnly();
  if (workspace.time_zone === zone)
    return { timeZone: zone, effectiveTimeZone: zoneOfDays(zone), memberIds: [] };

  await transaction
    .updateTable('workspaces')
    .set({ time_zone: zone, updated_at: clock.now() })
    .where('id', '=', context.workspaceId)
    .execute();
  await recordAudit(transaction, clock, {
    workspaceId: context.workspaceId,
    actorUserId: context.userId,
    action: 'workspace.time_zone_changed',
    targetType: 'workspace',
    targetId: context.workspaceId,
    // A side left out is no zone: set from none, or cleared.
    metadata: {
      ...(workspace.time_zone === null ? {} : { from: workspace.time_zone }),
      ...(zone === null ? {} : { to: zone }),
    },
  });
  const members = await transaction
    .selectFrom('workspace_members')
    .select('user_id')
    .where('workspace_id', '=', context.workspaceId)
    .execute();
  return {
    timeZone: zone,
    effectiveTimeZone: zoneOfDays(zone),
    memberIds: members.map((member) => member.user_id),
  };
};
