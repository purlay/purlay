/**
 * A project's saved views as the bar reads them (D-377, plan G1.V, views spec §4): what the API answered, each view read on its
 * own, what the project opens on, and who may do what — the rule the server holds, so the bar offers nothing it would refuse.
 *
 * - **Read on its own.** A view of a kind this build has not built is left out of the bar (it cannot be drawn); one whose
 *   definition is of a newer version is kept, opens as its kind with nothing applied, and is never saved over (`definition`
 *   `null`): Save as new keeps what the person sees, Save would destroy what they cannot. One a later build saved with clauses
 *   this one reads but cannot draw (a grouping the List lacks, a chain holding manual order, a column this build has no key
 *   for) opens as the nearest view it can show and is never saved over either (`newer`, D-431); columns it knows it draws
 *   (D-433).
 * - **The opening view**: the person's default, else the project's, else List, skipping a step that cannot be opened.
 */
import {
  SAVED_VIEW_NAME_MAX,
  savedViewNameKey,
  type ProjectField,
  type ProjectViewsReceived,
  type SavedViewDefinition,
  type SavedViewVisibility,
  type ViewChoice,
} from '@purlay/types';
import { keepsMoreThanDrawn } from './saved-sort';
import { isShippedViewKind, type ShippedViewKind } from './shipped-views';
import { readDefinition } from './view-state';

export interface BarView {
  readonly id: string;
  readonly name: string;
  readonly kind: ShippedViewKind;
  readonly visibility: SavedViewVisibility;
  /** Who made it (a personal view's maker is the person); `null` once nobody is known. */
  readonly createdBy: string | null;
  readonly updatedAt: string;
  /** What it keeps, or `null` for a definition of a version this build cannot read. */
  readonly definition: SavedViewDefinition | null;
  /** It keeps more than this build draws, whatever the project's fields are (`keepsMore`): Save as new only, never Save over it. */
  readonly newer: boolean;
}

interface ViewDefaults {
  readonly project: ViewChoice | null;
  readonly mine: ViewChoice | null;
}

export interface ViewsRead {
  /** The project's shared views in its lead's order, then the person's own in theirs. */
  readonly views: readonly BarView[];
  readonly defaults: ViewDefaults;
}

/** The standard view a project opens on when nothing else is chosen. */
const FIRST_VIEW: ShippedViewKind = 'list';

const choiceOf = (choice: ProjectViewsReceived['defaults']['mine']): ViewChoice | null => {
  if (choice === null) return null;
  if ('viewId' in choice) return { viewId: choice.viewId };
  return isShippedViewKind(choice.kind) ? { kind: choice.kind } : null;
};

/** One received view as the bar reads it, or nothing for a kind this build has not built. */
const barViewOf = (view: ProjectViewsReceived['views'][number]): BarView[] => {
  if (!isShippedViewKind(view.kind)) return [];
  const definition = readDefinition(view.definition);
  return [
    {
      id: view.id,
      name: view.name,
      kind: view.kind,
      visibility: view.visibility,
      createdBy: view.createdBy,
      updatedAt: view.updatedAt,
      definition,
      newer: definition !== null && keepsMoreThanDrawn(definition, view.kind),
    },
  ];
};

/** Whether a view keeps more than is drawn of it, by the project's fields too once they are read: their kinds are not in the view. */
export const keepsMore = (
  { newer, definition, kind }: BarView,
  fields: readonly ProjectField[] | null | undefined,
): boolean => newer || (definition !== null && keepsMoreThanDrawn(definition, kind, fields));

export const readViews = (received: ProjectViewsReceived): ViewsRead => ({
  views: received.views.flatMap(barViewOf),
  defaults: {
    project: choiceOf(received.defaults.project),
    mine: choiceOf(received.defaults.mine),
  },
});

/** The id a choice names: a standard view's kind, or a saved view's id. */
const choiceId = (choice: ViewChoice): string => ('kind' in choice ? choice.kind : choice.viewId);

/** What a project opens on with no view asked for. */
export const openingId = (read: ViewsRead | undefined): string => {
  if (read === undefined) return FIRST_VIEW;
  const opens = (choice: ViewChoice | null): choice is ViewChoice =>
    choice !== null && ('kind' in choice || read.views.some((view) => view.id === choice.viewId));
  const { mine, project } = read.defaults;
  if (opens(mine)) return choiceId(mine);
  if (opens(project)) return choiceId(project);
  return FIRST_VIEW;
};

/**
 * What the person may do with views here: `write` is a member's on a project that is not archived (a guest only reads, and keeps
 * no view of their own), `leads` the project's lead or a workspace owner or admin.
 */
export interface ViewRights {
  readonly write: boolean;
  readonly leads: boolean;
  readonly me: string;
}

/** Save, rename and delete: the maker; for a shared view also the lead and an admin. */
export const mayChange = (view: BarView, rights: ViewRights): boolean =>
  rights.write && (view.createdBy === rights.me || (view.visibility === 'shared' && rights.leads));

/** Share, or make personal again: the maker alone (a lead deletes a shared view instead). */
export const mayShare = (view: BarView, rights: ViewRights): boolean =>
  rights.write && view.createdBy === rights.me;

/** Move within a part: the person's own; the shared views are the lead's or an admin's to order. */
export const mayReorder = (visibility: SavedViewVisibility, rights: ViewRights): boolean =>
  rights.write && (visibility === 'personal' || rights.leads);

/** The project's default: a lead's or an admin's, and a standard view or a shared one, never someone's personal view. */
export const mayDefaultForProject = (
  view: BarView | ShippedViewKind,
  rights: ViewRights,
): boolean =>
  rights.write && rights.leads && (typeof view === 'string' || view.visibility === 'shared');

/** The first of `nameAt(1)`, `nameAt(2)`… that no name in `taken` already is, as the server compares names. */
export const freeName = (nameAt: (n: number) => string, taken: readonly string[]): string => {
  const keys = new Set(taken.map(savedViewNameKey));
  for (let n = 1; ; n++) {
    const name = nameAt(n).slice(0, SAVED_VIEW_NAME_MAX);
    if (!keys.has(savedViewNameKey(name))) return name;
  }
};
