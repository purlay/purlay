/**
 * What New project holds, kept while the project is not made (#2483): its template, name, key and dates, by workspace. Its lead is
 * not among them, and is chosen anew each time: a lead is given a say over the project.
 */
import { useMemo } from 'react';
import { projectKeyFrom, uniqueProjectKey } from '@purlay/types';
import { begunDraft, useBegunDraft, type BegunDraft } from '../../data/use-begun-draft';
import { useSession } from '../session/session';
import { useWorkspace } from '../shell/workspace';
import { useProjectOverview } from './overview-query';
import { useToday } from './today';

export type TemplateId = 'staged-delivery' | 'software-team' | 'simple-list' | 'blank';

export interface NewProject {
  readonly template: TemplateId;
  readonly name: string;
  /** The key follows the name until the person writes one of their own. */
  readonly ownKey: string | null;
  readonly start: string | null;
  readonly due: string | null;
  /** Whether a lead other than the one the form opens with was chosen: said when it comes back, never who. */
  readonly leadChosen: boolean;
}

const NEW_PROJECT = begunDraft<NewProject>({
  keeps: ['template', 'name', 'ownKey', 'start', 'due', 'leadChosen'],
  choices: ['template', 'start', 'due', 'leadChosen'],
});

/** How far after its start a new project is first due (approved design: a start and a due date some months apart). */
const FIRST_DUE_MONTHS = 4;

/**
 * The day `months` calendar months after a `YYYY-MM-DD` day, kept in its month when that month is shorter: Oct 31 and four
 * months is Feb 28 (29 in a leap year), not a day in March.
 */
export const monthsAfter = (day: string, months: number): string => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last)))
    .toISOString()
    .slice(0, 10);
};

/**
 * The key a project will have: the person's own, else one made from its name that no other project holds. The project of the draft's
 * own `id`, made by a press whose answer was lost, is no other: what it holds does not stop the press that finds out.
 */
export const useProjectKey = (
  { name, ownKey }: Pick<NewProject, 'name' | 'ownKey'>,
  id: string,
): { readonly key: string; readonly taken: boolean } => {
  const overview = useProjectOverview().data;
  // The keys the workspace's projects hold, archived ones too: the suggestion is the one the server would make (G0 minor 6).
  const takenKeys = overview?.takenKeys;
  const taken = useMemo(() => new Set(takenKeys ?? []), [takenKeys]);
  if (ownKey !== null) {
    const isThere = overview?.rows.some((row) => row.projectId === id) === true;
    return { key: ownKey, taken: !isThere && taken.has(ownKey) };
  }
  const suggested = name.trim() === '' ? '' : uniqueProjectKey(projectKeyFrom(name), taken);
  return { key: suggested, taken: false };
};

export const useNewProject = (): BegunDraft<NewProject> => {
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const today = useToday();
  return useBegunDraft(NEW_PROJECT, {
    userId: user.id,
    about: workspace.id,
    empty: {
      template: 'staged-delivery',
      name: '',
      ownKey: null,
      // Opened with today and a due date some months on, as the design draws it; both stay the person's to change or clear.
      start: today,
      due: monthsAfter(today, FIRST_DUE_MONTHS),
      leadChosen: false,
    },
  });
};
