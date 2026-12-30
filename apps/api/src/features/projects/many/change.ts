/**
 * Many work items changed in one request (D-511): held in one order (`hold.ts`), judged one by one in memory (`judge.ts`,
 * `plan.ts`), and what passed written together (`write.ts`), in one transaction. What one item is refused for is its own and
 * leaves the others; what the transaction itself is refused for (no room for keys, the workspace's outbox full) leaves all.
 */
import type { ChangeWorkItemsRequest, ChangedWorkItems } from '@purlay/types';
import type { PermissionTable } from '../../../platform/module-kit/permissions';
import type { WrittenNotice } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { changeStamp, invalid } from '../item-row';
import { linkCycle, namedItems } from '../links';
import type { ProjectsTx } from '../schema';
import { holdAll } from './hold';
import { planChanges, type Planned } from './plan';
import { writeAll, type Writer } from './write';

export interface ManyChanged {
  readonly answer: ChangedWorkItems;
  readonly told: readonly WrittenNotice[];
}

/** The items of every circle a change was refused for, named in one statement. */
const circlesNamed = async (
  transaction: ProjectsTx,
  { outcomes }: Planned,
): Promise<Awaited<ReturnType<typeof namedItems>>> =>
  await namedItems(transaction, [
    ...new Set(
      [...outcomes.values()].flatMap((outcome) => (outcome.kind === 'circle' ? outcome.path : [])),
    ),
  ]);

export const changeWorkItems = async (
  transaction: ProjectsTx,
  writer: Writer,
  context: WorkspaceContext,
  permissions: PermissionTable,
  { changes }: ChangeWorkItemsRequest,
): Promise<ManyChanged> => {
  if (new Set(changes.map(({ itemId }) => itemId)).size !== changes.length)
    throw invalid('changes', 'Name each item once.');
  if (changes.some(({ set }) => Object.keys(set.fieldValues ?? {}).length > 1))
    throw invalid('changes', 'Give one field’s value for each item.');
  const plan = await holdAll(transaction, context, permissions, changes);
  const planned = planChanges(plan, changes);
  const written =
    planned.accepted.length === 0
      ? undefined
      : await writeAll(transaction, writer, plan, planned.accepted);
  const named = new Map(
    (await circlesNamed(transaction, planned)).map((item) => [item.id, item] as const),
  );
  const results = changes.map(({ itemId }): ChangedWorkItems['results'][number] => {
    const outcome = planned.outcomes.get(itemId);
    const held = plan.items.get(itemId);
    if (outcome?.kind === 'refused')
      return { itemId, outcome: 'refused', error: outcome.error.body };
    if (outcome?.kind === 'circle') {
      const path = outcome.path.flatMap((id) => named.get(id) ?? []);
      return { itemId, outcome: 'refused', error: linkCycle(path).body };
    }
    if (outcome === undefined || held === undefined) throw new Error('a change was not judged');
    const content = outcome.kind === 'changed' && outcome.accepted.content;
    return {
      itemId,
      outcome: outcome.kind,
      // An item only put elsewhere among its siblings keeps its time of change, as after a single reorder.
      updatedAt: (content && written !== undefined
        ? changeStamp(held.updated_at, written.at)
        : held.updated_at
      ).toISOString(),
    };
  });
  return { answer: { results }, told: written?.told ?? [] };
};
