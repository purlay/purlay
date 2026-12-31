/** What New item was closed with, unmade, and what it opens on next (r5 R7). */
import { begunOnPage } from '../../data/begun-words';
import { bareWords } from './item-templates/template-fill';
import { NOTHING_SENT, type Held, type Placing } from './new-item-making';
import { NO_PROJECT } from './parts/item-pickers';

/** Where its work goes until the person chooses a parent. */
export const CURRENT_STAGE: Placing = 'current-stage';

/** What the dialog held when it closed with a title not made, and what it opens on. */
export type Draft = Held;

export const EMPTY: Omit<Draft, 'title' | 'projectId' | 'typeId'> = {
  statusId: null,
  assigneeId: null,
  dueOn: null,
  priority: 'none',
  place: CURRENT_STAGE,
  body: '',
  bodyFormat: 'markdown',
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
  const { title, body, bodyFormat } = kept ?? bareWords(null);
  if (kept === undefined || (asked.projectId !== undefined && kept.projectId !== asked.projectId))
    return {
      ...EMPTY,
      title,
      body,
      bodyFormat,
      projectId: asked.projectId ?? NO_PROJECT,
      typeId,
      assigneeId,
      ...(kept === undefined || kept.course.at === 'idle'
        ? {}
        : { priority: kept.priority, dueOn: kept.dueOn, assigneeId: kept.assigneeId }),
      // The same item still, with what a project does not decide, wherever it is to go: asked for again, it is not made twice.
      course: kept?.course ?? EMPTY.course,
      behind: kept?.behind ?? EMPTY.behind,
    };
  return {
    ...kept,
    typeId: kept.template === null ? (typeId ?? kept.typeId) : kept.typeId,
    assigneeId: kept.assigneeId ?? assigneeId,
  };
};
