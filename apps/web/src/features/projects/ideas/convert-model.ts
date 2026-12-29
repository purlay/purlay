/**
 * Turning an idea into work (D-450 §11, approved design §2 "Dönüştür", §3 flow 4): the rules the dialog follows before anything
 * is sent, as the server holds them (`idea-convert.ts`). Only an owner or an admin converts, only an idea decided Yap, and only
 * once; anything else is a reason said instead of a form. The work is one item, or an epic with at least one named sub-item,
 * in a project in use, starting in an open status; a sub-item's title follows an item's rules.
 */
import {
  IDEA_CONVERT_CHILDREN_MAX,
  IDEA_SEVERITY_PRIORITY,
  type ConvertIdeaRequest,
  type Idea,
  type ProjectDetail,
  type ProjectStatus,
  type WorkItemPriority,
} from '@purlay/types';
import { titleProblem, type TitleProblem } from '../work-item-text';

export type ConvertShape = ConvertIdeaRequest['shape'];

/** Why an idea does not convert here: said in the dialog in place of its steps, whether it opened from the panel or an address. */
export type ConvertRefusal =
  | { readonly kind: 'decidersOnly' }
  | { readonly kind: 'converted'; readonly itemId: string }
  | { readonly kind: 'merged' }
  | { readonly kind: 'undecided' }
  | { readonly kind: 'notDo'; readonly value: 'later' | 'no' };

/**
 * The reason an idea does not convert, or `null` when it does. Who may comes first: a member opening the address hears the
 * same sentence the panel says, never what the idea's state is. Work already made comes before the decision, so an idea
 * converted and then decided again still names its work.
 */
export const convertRefusal = (
  idea: Pick<Idea, 'state' | 'works'>,
  decides: boolean,
): ConvertRefusal | null => {
  if (!decides) return { kind: 'decidersOnly' };
  const [work] = idea.works;
  if (work !== undefined) return { kind: 'converted', itemId: work.itemId };
  const { state } = idea;
  if (state.status === 'merged') return { kind: 'merged' };
  if (state.status !== 'decided') return { kind: 'undecided' };
  if (state.decision.value !== 'do') return { kind: 'notDo', value: state.decision.value };
  return null;
};

/** A sub-item's row in the dialog: its own key, so removing one keeps the focus and the words of the others where they were. */
export interface ChildRow {
  readonly key: number;
  readonly title: string;
}

/** What the dialog's first step holds. */
export interface ConvertDraft {
  readonly shape: ConvertShape;
  /** `''` while no project is chosen (a workspace with none in use). */
  readonly projectId: string;
  /** `null` for the project's first open status, the server's own: not sent. */
  readonly statusId: string | null;
  readonly children: readonly ChildRow[];
}

/** The rows a title was written in, trimmed; a row left empty is no sub-item. */
const namedRows = (children: readonly ChildRow[]): readonly ChildRow[] =>
  children.filter((row) => row.title.trim() !== '');

/** The sub-items named, as they will be made. */
export const namedChildren = (children: readonly ChildRow[]): readonly string[] =>
  namedRows(children).map((row) => row.title.trim());

/** Whether another sub-item row may be added: an epic is given at most `IDEA_CONVERT_CHILDREN_MAX` at once. */
export const roomForChild = (children: readonly ChildRow[]): boolean =>
  children.length < IDEA_CONVERT_CHILDREN_MAX;

/** What stops the first step, the first field in the dialog's order: the project, the shape, then the sub-items top down. */
export type ConvertProblem =
  | { readonly field: 'project' }
  | { readonly field: 'status' }
  | { readonly field: 'shape' }
  | { readonly field: 'children'; readonly index: number; readonly problem: 'none' }
  | { readonly field: 'children'; readonly index: number; readonly problem: TitleProblem };

/** What the chosen project offers a convert: an epic type (`hasEpicType`), and an open status to start the work in. */
export interface ProjectOffers {
  readonly epic: boolean;
  readonly openStatus: boolean;
}

/**
 * The first thing that stops the draft, or `null` when it may be previewed. The work starts in an open status, which the project
 * must have; an epic needs the project's epic type and one named sub-item at least; a row with a title the server would refuse is
 * named by its place, so its field takes the focus.
 */
export const convertProblem = (
  draft: ConvertDraft,
  offers: ProjectOffers,
): ConvertProblem | null => {
  if (draft.projectId === '') return { field: 'project' };
  if (!offers.openStatus) return { field: 'status' };
  if (draft.shape === 'single') return null;
  if (!offers.epic) return { field: 'shape' };
  const index = draft.children.findIndex(
    (row) => row.title.trim() !== '' && titleProblem(row.title) !== null,
  );
  const row = draft.children[index];
  if (row !== undefined) {
    const problem = titleProblem(row.title);
    if (problem !== null) return { field: 'children', index, problem };
  }
  if (namedRows(draft.children).length === 0)
    return { field: 'children', index: 0, problem: 'none' };
  return null;
};

/** The request the draft sends, under the id the dialog made when it opened, so a try again is the same convert. */
export const convertRequest = (id: string, draft: ConvertDraft): ConvertIdeaRequest => {
  const place = {
    id,
    projectId: draft.projectId,
    ...(draft.statusId === null ? {} : { statusId: draft.statusId }),
  };
  if (draft.shape === 'single') return { ...place, shape: 'single' };
  const titles = namedChildren(draft.children);
  return { ...place, shape: 'epic', children: titles.map((title) => ({ title })) };
};

/** The rows named that are not among `made`, each title counted as often as it is there. */
export const rowsLeft = (rows: readonly ChildRow[], made: readonly string[]): ChildRow[] => {
  const there = [...made];
  return namedRows(rows).filter((row) => {
    const at = there.indexOf(row.title.trim());
    if (at >= 0) there.splice(at, 1);
    return at < 0;
  });
};

/** Whether the project can hold an epic made from an idea: a container type with the epic's glyph, as the server looks for one. */
export const hasEpicType = (project: Pick<ProjectDetail, 'types'>): boolean =>
  project.types.some((type) => type.glyph === 'epic' && type.contains);

/** The statuses work made from an idea may start in: the open ones, as the server refuses a done one. */
export const openStatuses = (project: Pick<ProjectDetail, 'statuses'>): readonly ProjectStatus[] =>
  project.statuses.filter((status) => status.category === 'open');

/** The priority a bug's work is made with, from its severity (spec §4); an idea, or a bug of no severity, has none. */
export const convertPriority = (idea: Pick<Idea, 'detail'>): WorkItemPriority | null =>
  idea.detail.kind === 'bug' && idea.detail.severity !== null
    ? IDEA_SEVERITY_PRIORITY[idea.detail.severity]
    : null;
