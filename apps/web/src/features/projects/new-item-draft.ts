/** What New item was closed with, unmade, and what it opens on next (r5 R7). */
import type { ItemTemplate, WorkItemPriority } from '@purlay/types';
import { begunOnPage } from '../../data/begun-words';
import { wordsSince, type ItemWords } from './item-templates/template-fill';
import { NO_PROJECT } from './parts/item-pickers';
import type { Making } from './window-make';

/** Where its work goes in a project: the current stage until the person chooses a parent, or the top (`null`). */
export type Placing = 'current-stage' | { readonly parentId: string | null };
export const CURRENT_STAGE: Placing = 'current-stage';

/** What the dialog held when it closed with a title not made, and what it opens on. */
export interface Draft {
  readonly title: string;
  readonly projectId: string;
  readonly typeId: string | null;
  readonly statusId: string | null;
  readonly assigneeId: string | null;
  readonly dueOn: string | null;
  readonly priority: WorkItemPriority;
  readonly place: Placing;
  readonly body: string;
  readonly template: ItemTemplate | null;
  /** What was sent of it and never answered: made again, it is made once. */
  readonly making: Making | null;
}

export const EMPTY: Omit<Draft, 'title' | 'projectId' | 'typeId'> = {
  statusId: null,
  assigneeId: null,
  dueOn: null,
  priority: 'none',
  place: CURRENT_STAGE,
  body: '',
  template: null,
  making: null,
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
      // The same item still, wherever it is to go: asked for again, it is not made twice. A template's stay in its project.
      making: kept?.making?.templateId === null ? kept.making : null,
    };
  return {
    ...kept,
    typeId: kept.template === null ? (typeId ?? kept.typeId) : kept.typeId,
    assigneeId: kept.assigneeId ?? assigneeId,
  };
};

/** What is left of a draft once `sent` was made: the words written since the press, with their choices, or nothing. */
export const draftSince = (held: Draft, sent: ItemWords, bare: ItemWords): Draft | null => {
  const words = wordsSince(held, sent, bare);
  return words.title === bare.title && words.body === bare.body
    ? null
    : { ...held, ...words, making: null };
};
