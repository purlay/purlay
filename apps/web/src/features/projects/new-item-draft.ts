/** What New item was closed with, unmade, and what it opens on next (r5 R7). */
import type { WorkItemPriority } from '@purlay/types';
import { begunOnPage } from '../../data/begun-words';
import { NOTHING_SENT, type Held } from './new-item-making';
import { NO_PROJECT } from './parts/item-pickers';

/** Where its work goes in a project: the current stage until the person chooses a parent, or the top (`null`). */
export type Placing = 'current-stage' | { readonly parentId: string | null };
export const CURRENT_STAGE: Placing = 'current-stage';

/** What the dialog held when it closed with a title not made, and what it opens on. */
export interface Draft extends Held {
  readonly projectId: string;
  readonly typeId: string | null;
  readonly statusId: string | null;
  readonly assigneeId: string | null;
  readonly dueOn: string | null;
  readonly priority: WorkItemPriority;
  readonly place: Placing;
}

export const EMPTY: Omit<Draft, 'title' | 'projectId' | 'typeId'> = {
  statusId: null,
  assigneeId: null,
  dueOn: null,
  priority: 'none',
  place: CURRENT_STAGE,
  body: '',
  template: null,
  ...NOTHING_SENT,
};

/**
 * Drafts by person and workspace, for the page's life: no free text is written to the browser's storage, and whoever signs in
 * next in this tab finds none of another's.
 */
export const drafts = begunOnPage<Draft>();

/** What the dialog was asked to open on. */
interface Asked {
  readonly projectId: string | undefined;
  readonly typeId: string | undefined;
  readonly assigneeId: string | undefined;
}

/**
 * What the dialog opens on. Opened from a project's screen it opens there, and a draft begun elsewhere keeps only its words. The
 * kind New item was pressed for wins over a draft's, as it is what the person just asked for; a draft's template brings its own.
 */
export const openingOf = (kept: Draft | undefined, asked: Asked): Draft => {
  const assigneeId = asked.assigneeId ?? null;
  const typeId = asked.typeId ?? null;
  if (kept === undefined || (asked.projectId !== undefined && kept.projectId !== asked.projectId))
    return {
      ...EMPTY,
      title: kept?.title ?? '',
      body: kept?.body ?? '',
      projectId: asked.projectId ?? NO_PROJECT,
      typeId,
      assigneeId,
      // The same item still, wherever it is to go: asked for again, it is not made twice.
      course: kept?.course ?? EMPTY.course,
      behind: kept?.behind ?? EMPTY.behind,
    };
  return {
    ...kept,
    typeId: kept.template === null ? (typeId ?? kept.typeId) : kept.typeId,
    assigneeId: kept.assigneeId ?? assigneeId,
  };
};
