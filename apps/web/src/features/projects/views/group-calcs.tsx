/**
 * The calculations a group's head says after its words of today (D-542): the ones the foot shows under the columns drawn,
 * each over the group's own work, folded or not. What today's words already say (the estimate's sum) is no second time.
 *
 * Counted when the groups or the calculations change, one pass over each group's items, never for a row or a scroll. The
 * headings read them from a context, so a calculation chosen draws the headings again and no item's row.
 */
import { createContext, useContext, useMemo } from 'react';
import type { ProjectDetail, SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { isWork } from '../project-work';
import type { CalcColumnModel } from './calc-columns';
import { summariesOfItems, type CalcSummary } from './calc-tally';
import { amountWords, calcColumnName } from './calc-words';
import { everyGroup } from './group-lines';

/** A group as it is counted: its fold's key, every item of its own, and its sub-groups, each counted by itself. */
interface CountedGroup {
  readonly line: { readonly fold: string };
  readonly items: readonly SnapshotItem[];
  readonly subgroups?: readonly CountedGroup[] | undefined;
}

type GroupSummaries = ReadonlyMap<
  string,
  readonly (CalcSummary & { readonly column: CalcColumnModel })[]
>;

export const groupSummariesOf = (
  groups: readonly CountedGroup[],
  project: ProjectDetail,
  columns: readonly CalcColumnModel[],
): GroupSummaries => {
  const said = columns.filter((column) => column.counted !== null);
  if (said.length === 0) return new Map();
  return new Map(
    everyGroup(groups).map((group) => {
      const summaries = summariesOfItems(
        said,
        group.items.filter((item) => isWork(project, item)),
      );
      return [
        group.line.fold,
        said.flatMap((column) => {
          const summary = summaries.get(column.key);
          return summary === undefined ? [] : [{ ...summary, column }];
        }),
      ];
    }),
  );
};

/**
 * One calculation of a group's head: its column's name, which gives way where it is long, then what it says of it, which is
 * never cut; and as it is heard where a dash stands for no value.
 */
export interface HeadCalc {
  readonly key: string;
  readonly name: string;
  readonly said: string;
  readonly spoken: string;
}

const NONE: readonly HeadCalc[] = [];
const GroupCalcsContext = createContext<ReadonlyMap<string, readonly HeadCalc[]>>(new Map());
export const GroupCalcs = GroupCalcsContext.Provider;

/** What one group's head says of its calculations, by its fold's key. */
export const useHeadCalcs = (fold: string): readonly HeadCalc[] =>
  useContext(GroupCalcsContext).get(fold) ?? NONE;

/** Every group's words, for `GroupCalcs`: none where the List is not grouped or draws no columns (a phone). */
export const useGroupCalcs = (
  groups: readonly CountedGroup[] | null,
  project: ProjectDetail,
  columns: readonly CalcColumnModel[],
): ReadonlyMap<string, readonly HeadCalc[]> => {
  const i18n = useI18n();
  return useMemo(() => {
    const summaries = groupSummariesOf(groups ?? [], project, columns);
    const { t } = i18n;
    return new Map(
      [...summaries].map(([fold, said]) => [
        fold,
        said.map(({ column, calc, value }): HeadCalc => {
          const name = calcColumnName(column, i18n);
          // A sum is the column's name and its number, as the approved screens draw it; any other says which it is.
          const word = calc === 'sum' ? '' : `${t(`projects.fields.calc.${calc}`)} `;
          const amount = value === null ? null : amountWords(column, calc, value, i18n);
          return {
            key: column.key,
            name,
            said: `${word}${amount ?? '–'}`,
            spoken: `${name} ${word}${amount ?? t('projects.fields.calc.noValue')}`,
          };
        }),
      ]),
    );
  }, [groups, project, columns, i18n]);
};
