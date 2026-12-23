/**
 * Who a project names (`ProjectDetail.people` and `formerPeople`), told to whoever sees the project: a guest's members list holds
 * only the people of their conversations, and a name is no secret once the project shows the id. Public projections alone, and
 * of an erased account only that it is one.
 */
import type { Expression, ExpressionBuilder, SqlBool } from '@purlay/db';
import { erasedPerson, type User } from '@purlay/types';
import { liveItems, notInTrash } from './live-items';
import type { ProjectsDb, ProjectsSchema } from './schema';

const PUBLIC_USER = [
  'users.id',
  'users.username',
  'users.display_name as displayName',
  'users.avatar_url as avatarUrl',
] as const;

type UsersWhere = ExpressionBuilder<ProjectsSchema, 'users'>;

/** Named by a person field's value in the project. */
const namedByAField = (where: UsersWhere, projectId: string): Expression<SqlBool> =>
  where(
    'users.id',
    'in',
    where
      .selectFrom('project_fields')
      .innerJoin('work_item_field_values', 'work_item_field_values.field_id', 'project_fields.id')
      .select('work_item_field_values.user_id')
      .where((value) => notInTrash(value.ref('work_item_field_values.work_item_id')))
      .where('project_fields.project_id', '=', projectId)
      .where('project_fields.kind', '=', 'person')
      .$castTo<{ user_id: string }>(),
  );

/** Holds a membership of the project's workspace. */
const isMember = (where: UsersWhere, projectId: string): Expression<SqlBool> =>
  where(
    'users.id',
    'in',
    where
      .selectFrom('workspace_members')
      .innerJoin('projects', 'projects.workspace_id', 'workspace_members.workspace_id')
      .select('workspace_members.user_id')
      .where('projects.id', '=', projectId),
  );

/**
 * The current members the project names, by id: its lead, its items' assignees, makers and last changers, its comments' authors
 * and its person fields' people. One statement over the project's items; a person who left is not among them.
 */
export const peopleOf = async (executor: ProjectsDb, projectId: string): Promise<User[]> => {
  const itemsOfProject = executor.selectFrom(liveItems()).where('project_id', '=', projectId);
  const named = executor
    .selectFrom('projects')
    .select('lead_id as id')
    .where('id', '=', projectId)
    .union(itemsOfProject.select('assignee_id as id'))
    .union(itemsOfProject.select('created_by as id'))
    .union(itemsOfProject.select('updated_by as id'))
    .union(
      executor
        .selectFrom('work_item_comments')
        .innerJoin(liveItems(), 'work_items.id', 'work_item_comments.item_id')
        .select('work_item_comments.author_id as id')
        .where('work_items.project_id', '=', projectId),
    );
  return await executor
    .selectFrom('users')
    .select(PUBLIC_USER)
    .where('users.deleted_at', 'is', null)
    .where((where) => isMember(where, projectId))
    .where((where) =>
      where.or([
        where('users.id', 'in', named.$castTo<{ id: string }>()),
        namedByAField(where, projectId),
      ]),
    )
    .orderBy('users.id')
    .execute();
};

/**
 * Those a person field still names who are no longer of the team (D-457 §10 keeps the value): no longer members, or erased,
 * whose membership stays as an anonymised one. Only a field's: whoever else the project once named (a lead, an assignee) is
 * not told. A value is written for a current member alone (`item-fields.ts`), so nobody who was never of the workspace is here.
 * An erased account is the "deleted user" every answer shows, never what it was called (D-139 §5).
 */
export const formerPeopleOf = async (executor: ProjectsDb, projectId: string): Promise<User[]> => {
  const named = await executor
    .selectFrom('users')
    .select(PUBLIC_USER)
    .select('users.deleted_at as deletedAt')
    .where((where) => namedByAField(where, projectId))
    .where((where) =>
      where.or([where('users.deleted_at', 'is not', null), where.not(isMember(where, projectId))]),
    )
    .orderBy('users.id')
    .execute();
  return named.map(({ deletedAt, ...person }) =>
    deletedAt === null ? person : erasedPerson(person.id),
  );
};

export const fieldCountOf = async (executor: ProjectsDb, projectId: string): Promise<number> => {
  const counted = await executor
    .selectFrom('project_fields')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  return Number(counted.count);
};
