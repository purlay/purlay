/**
 * What the tests that walk every module need of projects (`MODULES.md` §9): `seedLifecycle` writes a row of each table it owns
 * into a workspace — a project with its type and status, two items in it with a comment and a link between them, a line of its
 * recorded week, a shared view, a label worn by an item, two fields the first item holds values in, an idea that became the first item, that item's GitHub issue and the attempt that opened it, and a template — so that erasure, purge and export
 * are proven on something (`module-lifecycle.integration.test.ts` finds this file by its folder). The rows name nobody: what
 * projects keeps of a person is seeded by that test's own probe. Test code: nothing in the product imports it.
 */
import { messageId as newId } from '@purlay/types';
import type { ProjectsTx } from './schema';

/** A fixed moment: the id of a row, and nothing else here reads the clock. */
const SEEDED_AT = new Date('2026-01-01T00:00:00Z');

export const seedLifecycle = async (
  transaction: ProjectsTx,
  workspaceId: string,
): Promise<void> => {
  const projectId = newId(SEEDED_AT);
  const typeId = newId(SEEDED_AT);
  const statusId = newId(SEEDED_AT);
  const inWorkspace = { workspace_id: workspaceId };
  await transaction
    .insertInto('projects')
    .values({
      id: projectId,
      ...inWorkspace,
      name: 'seeded for the lifecycle',
      key: 'SEED',
      last_item_number: 2,
    })
    .execute();
  await transaction
    .insertInto('project_types')
    .values({
      id: typeId,
      ...inWorkspace,
      project_id: projectId,
      name: 'Task',
      position: 0,
      glyph: 'task',
    })
    .execute();
  await transaction
    .insertInto('project_statuses')
    .values({
      id: statusId,
      ...inWorkspace,
      project_id: projectId,
      name: 'To do',
      position: 0,
      category: 'open',
    })
    .execute();
  const itemId = newId(SEEDED_AT);
  await transaction
    .insertInto('work_items')
    .values({
      id: itemId,
      ...inWorkspace,
      title: 'seeded for the lifecycle',
      project_id: projectId,
      number: 1,
      rank: 'V',
      type_id: typeId,
      status_id: statusId,
    })
    .execute();
  // A second item that the first blocks (plan G2), linked by nobody known.
  const blockedId = newId(SEEDED_AT);
  await transaction
    .insertInto('work_items')
    .values({
      id: blockedId,
      ...inWorkspace,
      title: 'seeded for the lifecycle, blocked',
      project_id: projectId,
      number: 2,
      rank: 'W',
      type_id: typeId,
      status_id: statusId,
    })
    .execute();
  await transaction
    .insertInto('work_item_links')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      kind: 'blocks',
      source_id: itemId,
      target_id: blockedId,
    })
    .execute();
  // The blocked item's description refers to the first, written by nobody known (D-391).
  await transaction
    .insertInto('work_item_references')
    .values({
      ...inWorkspace,
      source_item_id: blockedId,
      target_id: itemId,
      referenced_at: SEEDED_AT,
    })
    .execute();
  // A comment of nobody's on it (D-366), and the follow of a member of the workspace, whoever is there: a follow is always
  // somebody's, so it is the one row here that names a person.
  await transaction
    .insertInto('work_item_comments')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      item_id: itemId,
      body: 'seeded for the lifecycle',
    })
    .execute();
  const member = await transaction
    .selectFrom('workspace_members')
    .select('user_id')
    .where('workspace_id', '=', workspaceId)
    .orderBy('user_id')
    .limit(1)
    .executeTakeFirst();
  if (member !== undefined) {
    await transaction
      .insertInto('work_item_followers')
      .values({ ...inWorkspace, item_id: itemId, user_id: member.user_id })
      .execute();
    // Their default view on the project (D-377), a person's as a follow is.
    await transaction
      .insertInto('project_view_prefs')
      .values({
        ...inWorkspace,
        project_id: projectId,
        user_id: member.user_id,
        default_kind: 'board',
      })
      .execute();
    // Their reminder on the item (D-522), a person's as a follow is.
    await transaction
      .insertInto('work_item_reminders')
      .values({
        id: newId(SEEDED_AT),
        ...inWorkspace,
        user_id: member.user_id,
        item_id: itemId,
        days_before: 2,
      })
      .execute();
    // And their own My work placement of the item (D-386), a person's as a follow is.
    await transaction
      .insertInto('my_work_placements')
      .values({
        ...inWorkspace,
        user_id: member.user_id,
        work_item_id: itemId,
        section: 'today',
        rank: 'V',
      })
      .execute();
  }
  // A line of the project's recorded week (D-375), written by the date check, so it names nobody.
  await transaction
    .insertInto('project_events')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      project_id: projectId,
      occurred_at: SEEDED_AT,
      kind: 'health_changed',
      from_health: 'on_track',
      to_health: 'at_risk',
      cause: 'item_overdue',
      cause_ref: itemId,
    })
    .execute();
  // A view shared with the project (D-377), made by nobody known, so it names nobody; a person's own views and defaults are
  // seeded by that test's probe, as a follow is.
  await transaction
    .insertInto('project_saved_views')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      project_id: projectId,
      visibility: 'shared',
      name: 'seeded for the lifecycle',
      name_key: 'seeded for the lifecycle',
      kind: 'list',
      definition: JSON.stringify({ v: 1 }),
      position: 0,
    })
    .execute();
  // A view shared with the workspace (D-547), made by nobody known.
  await transaction
    .insertInto('workspace_saved_views')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      visibility: 'shared',
      name: 'seeded for the lifecycle',
      name_key: 'seeded for the lifecycle',
      kind: 'list',
      definition: JSON.stringify({ v: 1 }),
      position: 0,
    })
    .execute();
  // An item template of the project (D-516), made by nobody known.
  await transaction
    .insertInto('project_item_templates')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      project_id: projectId,
      name: 'seeded for the lifecycle',
      name_key: 'seeded for the lifecycle',
      definition: JSON.stringify({ v: 1 }),
      position: 0,
    })
    .execute();
  // An item that repeats (D-521), set by nobody known, and the day it was made on.
  const repeatId = newId(SEEDED_AT);
  await transaction
    .insertInto('project_item_repeats')
    .values({
      id: repeatId,
      ...inWorkspace,
      project_id: projectId,
      definition: JSON.stringify({ v: 1 }),
      rule: JSON.stringify({ unit: 'day', every: 1 }),
      starts_on: '2026-09-09',
    })
    .execute();
  await transaction
    .insertInto('project_item_repeat_runs')
    .values({ repeat_id: repeatId, occurs_on: '2026-09-09', ...inWorkspace })
    .execute();
  // A label of the project and the first item wearing it (D-439), made by nobody known.
  const labelId = newId(SEEDED_AT);
  await transaction
    .insertInto('project_labels')
    .values({
      id: labelId,
      ...inWorkspace,
      project_id: projectId,
      name: 'seeded for the lifecycle',
      name_key: 'seeded for the lifecycle',
      tone: 'neutral',
      position: 0,
    })
    .execute();
  await transaction
    .insertInto('work_item_labels')
    .values({
      ...inWorkspace,
      project_id: projectId,
      work_item_id: itemId,
      label_id: labelId,
      position: 0,
    })
    .execute();
  // Two fields of the project (D-457), made by nobody known: a text the first item holds a value in, and a select with one
  // option it ticks. No person field: a value of one names a person, which that test's own probe seeds.
  const [textFieldId, selectFieldId, optionId] = [
    newId(SEEDED_AT),
    newId(SEEDED_AT),
    newId(SEEDED_AT),
  ];
  await transaction
    .insertInto('project_fields')
    .values([
      {
        id: textFieldId,
        ...inWorkspace,
        project_id: projectId,
        name: 'seeded text',
        name_key: 'seeded text',
        kind: 'text',
        position: 0,
      },
      {
        id: selectFieldId,
        ...inWorkspace,
        project_id: projectId,
        name: 'seeded select',
        name_key: 'seeded select',
        kind: 'select',
        position: 1,
      },
    ])
    .execute();
  await transaction
    .insertInto('project_field_options')
    .values({
      id: optionId,
      ...inWorkspace,
      field_id: selectFieldId,
      kind: 'select',
      name: 'seeded option',
      name_key: 'seeded option',
      tone: 'neutral',
      position: 0,
    })
    .execute();
  await transaction
    .insertInto('work_item_field_values')
    .values({
      ...inWorkspace,
      project_id: projectId,
      work_item_id: itemId,
      field_id: textFieldId,
      kind: 'text',
      text_value: 'seeded for the lifecycle',
    })
    .execute();
  await transaction
    .insertInto('work_item_field_choices')
    .values({
      ...inWorkspace,
      project_id: projectId,
      work_item_id: itemId,
      field_id: selectFieldId,
      kind: 'select',
      option_id: optionId,
      position: 0,
    })
    .execute();
  // An idea of the workspace and what hangs on it (`projects/0030`), made by nobody known, so it names nobody; a person's votes,
  // follows and seen marks follow it, as a follow of an item does. The idea became the first item.
  const ideaId = newId(SEEDED_AT);
  await transaction
    .insertInto('idea_counters')
    .values({ ...inWorkspace, last_number: 1 })
    .execute();
  await transaction
    .insertInto('ideas')
    .values({
      id: ideaId,
      ...inWorkspace,
      number: 1,
      kind: 'idea',
      title: 'seeded for the lifecycle',
      source: 'web',
    })
    .execute();
  await transaction
    .insertInto('idea_notes')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      idea_id: ideaId,
      body: 'seeded for the lifecycle',
    })
    .execute();
  await transaction
    .insertInto('idea_events')
    .values({ id: newId(SEEDED_AT), ...inWorkspace, idea_id: ideaId, kind: 'captured' })
    .execute();
  await transaction
    .insertInto('idea_work_items')
    .values({ ...inWorkspace, idea_id: ideaId, work_item_id: itemId })
    .execute();
  // The first item's GitHub issue, opened from it, and the attempt that opened it (`projects/0032`), by nobody known.
  const requestId = newId(SEEDED_AT);
  await transaction
    .insertInto('work_item_github_operations')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      work_item_id: itemId,
      client_request_id: requestId,
      content_digest: '0'.repeat(64),
      repository_id: 1,
      repository_full_name: 'seeded/lifecycle',
      marker: `<!-- purlay:${requestId} -->`,
      status: 'created',
      issue_number: 1,
      created_at: SEEDED_AT,
      updated_at: SEEDED_AT,
    })
    .execute();
  await transaction
    .insertInto('work_item_github_links')
    .values({
      ...inWorkspace,
      work_item_id: itemId,
      repository_id: 1,
      repository_full_name: 'seeded/lifecycle',
      kind: 'issue',
      number: 1,
      title: 'seeded for the lifecycle',
      state: 'open',
      state_at: SEEDED_AT,
      origin: 'created',
    })
    .execute();
  if (member !== undefined) {
    const theirs = { ...inWorkspace, idea_id: ideaId, user_id: member.user_id };
    await transaction.insertInto('idea_votes').values(theirs).execute();
    await transaction.insertInto('idea_followers').values(theirs).execute();
    await transaction
      .insertInto('idea_views')
      .values({ ...theirs, seen_at: SEEDED_AT })
      .execute();
  }
  await transaction
    .insertInto('project_templates')
    .values({
      id: newId(SEEDED_AT),
      ...inWorkspace,
      name: 'seeded for the lifecycle',
      definition: JSON.stringify({ version: 1, types: [], statuses: [], items: [] }),
    })
    .execute();
};
