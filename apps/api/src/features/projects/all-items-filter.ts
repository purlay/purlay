/**
 * The filter of a workspace's view as the database asks it (D-550): the same rule the browser reads a project's filter by
 * (`filterMatcher`, `packages/types/src/projects-filter.ts`), over the clauses all projects share. The two are held together by
 * `http/all-items.integration.test.ts`, which runs both over the same items; a change to one is a change to both.
 */
import { expressionBuilder, type Expression, type SqlBool } from '@purlay/db';
import { daysOfRange, type ItemClauses, type WorkspaceFilter } from '@purlay/types';
import type { ProjectsSchema } from './schema';

const items = expressionBuilder<ProjectsSchema, 'work_items'>();

type Test = Expression<SqlBool>;
type WorkspaceClauses = Omit<WorkspaceFilter, 'any' | 'hideFinished'>;

/** Any of the ids, `null` among them being none; nothing where the list asks nothing. */
const idTest = (
  column: 'project_id' | 'assignee_id' | 'created_by',
  asked: readonly (string | null)[] | undefined,
): Test[] => {
  if (asked === undefined || asked.length === 0) return [];
  const ids = asked.filter((id) => id !== null);
  return [
    items.or([
      ...(ids.length === 0 ? [] : [items(column, 'in', ids)]),
      ...(ids.length === asked.length ? [] : [items(column, 'is', null)]),
    ]),
  ];
};

const dayTest = (
  column: 'due_on' | 'starts_on',
  clause: ItemClauses['due'],
  today: string,
): Test[] => {
  if (clause === undefined) return [];
  if (clause.kind === 'none') return [items(column, 'is', null)];
  const day = (text: string): Expression<Date> => items.cast<Date>(items.val(text), 'date');
  if (clause.kind === 'before') return [items(column, '<', day(clause.day))];
  const { from, to } = clause.kind === 'between' ? clause : daysOfRange(clause.range, today);
  // The past has no first day.
  return [...(from === '' ? [] : [items(column, '>=', day(from))]), items(column, '<=', day(to))];
};

const estimateTest = (clause: ItemClauses['estimate']): Test[] => {
  if (clause === undefined) return [];
  if ('none' in clause) return [items('estimate_minutes', 'is', null)];
  return [
    ...('atLeast' in clause ? [items('estimate_minutes', '>=', clause.atLeast)] : []),
    ...(clause.atMost === undefined ? [] : [items('estimate_minutes', '<=', clause.atMost)]),
  ];
};

const testsOf = (clauses: WorkspaceClauses, today: string): Test[] => [
  ...idTest('project_id', clauses.projects),
  ...idTest('assignee_id', clauses.assignees),
  ...idTest('created_by', clauses.makers),
  ...(clauses.priorities === undefined || clauses.priorities.length === 0
    ? []
    : [items('priority', 'in', clauses.priorities)]),
  ...dayTest('due_on', clauses.due, today),
  ...dayTest('starts_on', clauses.start, today),
  ...estimateTest(clauses.estimate),
];

/** What the filter asks of an item: its own clauses, every one, and one of its "or" sets whole. A set that asks nothing falls out. */
export const testsOfFilter = (
  { any = [], hideFinished, ...own }: WorkspaceFilter,
  today: string,
): readonly Test[] => {
  const sets = any.map((set) => testsOf(set, today)).filter((set) => set.length > 0);
  return [
    ...(hideFinished === true ? [items('state', '=', 'open')] : []),
    ...testsOf(own, today),
    ...(sets.length === 0 ? [] : [items.or(sets.map((set) => items.and(set)))]),
  ];
};

/** The projects the filter names anywhere: one that is archived is then read all the same, as in every list that names it (design §6.4). */
export const projectsNamed = ({ projects = [], any = [] }: WorkspaceFilter): readonly string[] => [
  ...new Set(
    [...projects, ...any.flatMap((set) => set.projects ?? [])].filter((id) => id !== null),
  ),
];

/** The caller's own items, or those open past their day. */
export const testsOfOnly = (
  only: 'mine' | 'overdue' | undefined,
  userId: string,
  today: string,
): readonly Test[] => {
  if (only === undefined) return [];
  if (only === 'mine') return idTest('assignee_id', [userId]);
  return [items('state', '=', 'open'), ...dayTest('due_on', { kind: 'before', day: today }, today)];
};
