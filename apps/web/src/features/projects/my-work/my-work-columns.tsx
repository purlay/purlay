/** My work's column names over its rows (spec §2), and the box that chooses every row drawn. */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import type { RowChoice } from '../parts/row-choice';
import { TABLE_HEAD } from '../parts/table-frame';
import { WorkGlyph } from '../parts/work-glyph';
import { chooseBoxClasses } from '../views/row-look';
import { MINE_COL } from './my-work-row';

export interface ChooseAll {
  readonly chosen: 'all' | 'some' | 'none';
  readonly onToggle: () => void;
}

/** The box over every row drawn: empty, mixed while some are chosen, checked while all are. */
export const chooseAllOf = (
  chosen: ReadonlySet<string>,
  drawn: readonly string[],
  choice: Pick<RowChoice, 'chooseOnly' | 'clear'>,
): ChooseAll => {
  const all = chosen.size > 0 && chosen.size === drawn.length;
  return {
    chosen: all ? 'all' : chosen.size > 0 ? 'some' : 'none',
    onToggle: (): void => {
      if (all) choice.clear();
      else choice.chooseOnly(drawn);
    },
  };
};

export const ChooseAllBox = ({
  choose: { chosen, onToggle },
  label,
}: {
  readonly choose: ChooseAll;
  /** Which rows it chooses. */
  readonly label: string;
}): React.JSX.Element => (
  <button
    type="button"
    role="checkbox"
    aria-checked={chosen === 'some' ? 'mixed' : chosen === 'all'}
    aria-label={label}
    onClick={onToggle}
    className={chooseBoxClasses(chosen !== 'none')}
  >
    {chosen === 'all' ? (
      <WorkGlyph name="check" size="xs" />
    ) : chosen === 'some' ? (
      <span aria-hidden="true" className="block h-0-5 w-2 rounded-pill bg-current" />
    ) : null}
  </button>
);

export const MyWorkColumns = ({
  choose,
  assignee = false,
}: {
  /** None where no row is chosen: the box's place stays, so the names stand over their columns. */
  readonly choose: ChooseAll | null;
  /** Whether the rows say who has each item: not in the assigned work, where every one is the person's. */
  readonly assignee?: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      className={cn(
        'flex h-9 shrink-0 items-center text-fine-loose font-medium whitespace-nowrap text-ink-secondary max-phone:hidden',
        TABLE_HEAD,
      )}
    >
      <div className={cn(MINE_COL.check, 'flex h-full items-center pl-3')}>
        {choose === null ? null : (
          <ChooseAllBox choose={choose} label={t('projects.list.selectAll')} />
        )}
      </div>
      <div aria-hidden="true" className="min-w-0 flex-1 pl-1">
        {t('projects.list.column.item')}
      </div>
      <div aria-hidden="true" className={cn(MINE_COL.project, 'px-2')}>
        {t('projects.mine.column.project')}
      </div>
      {assignee ? (
        // Its rows hold a face alone: no room for the words over it, which are the glyph's tip.
        <div
          aria-hidden="true"
          title={t('projects.list.column.assignee')}
          className={cn(MINE_COL.assignee, 'px-2')}
        >
          <WorkGlyph name="user" size="sm" />
        </div>
      ) : null}
      <div aria-hidden="true" className={cn(MINE_COL.status, 'px-2')}>
        {t('projects.list.column.status')}
      </div>
      <div aria-hidden="true" className={cn(MINE_COL.due, 'px-2')}>
        {t('projects.list.column.due')}
      </div>
      <div aria-hidden="true" className={cn(MINE_COL.prio, 'px-2')}>
        {t('projects.list.column.priority')}
      </div>
    </div>
  );
};
