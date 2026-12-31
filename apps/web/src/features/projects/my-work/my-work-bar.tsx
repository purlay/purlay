/**
 * My work's bar for chosen rows (G1.5b), in the frame the List's bar has (`selection-bar.tsx`): Mark done, Due date and Move
 * to for a member; Move to alone for a guest, whose placements are their own and change no item (D-386). Move to says first
 * that only the person sees where their items sit, as a row's does; Due date says first that it changes the date for everyone
 * on the items' projects.
 *
 * One change runs at a time, and what it could not do stays chosen with Retry (`parts/chosen-run.ts`).
 */
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { BulkDuePicker } from '../parts/bulk-due-picker';
import { useChosenRun } from '../parts/chosen-run';
import type { BarAction } from '../parts/selection-actions';
import { SelectionBar } from '../parts/selection-bar';
import { WorkMenuItem, WorkMenuLabel, WorkMenuSeparator } from '../parts/work-menu';
import { SECTION_KEYS } from './model';
import { SectionMark } from './move-menu';
import type { MyWorkBulk } from './my-work-bulk';

/**
 * What a change made from the bar leaves to do: the rows it changed, to let go, and whether the focus is to be put on a row. It
 * is when every chosen row went and the focus was on the bar, about to go with it, or the bar is gone already (its rows left
 * the list as each was done). A focus the person moved elsewhere meanwhile is left where it is.
 */
export const settledOf = (
  chosen: ReadonlySet<string>,
  sent: readonly string[],
  failed: readonly string[],
  hadFocus: boolean,
): { readonly changed: readonly string[]; readonly refocus: boolean } => {
  const changed = sent.filter((itemId) => !failed.includes(itemId));
  const left = [...chosen].filter((itemId) => !changed.includes(itemId));
  const focused = document.activeElement;
  const lost =
    focused === null ||
    focused === document.body ||
    focused.closest('[data-selection-bar]') !== null;
  return { changed, refocus: hadFocus && left.length === 0 && lost };
};

export const MyWorkBar = ({
  items,
  canEdit,
  sections = true,
  bulk,
  onSettled,
  onClear,
}: {
  /** The chosen items, in the order drawn, as the list holds them now. */
  readonly items: readonly WorkItem[];
  readonly canEdit: boolean;
  /** Whether the list has the person's sections to move to: the items made and followed (D-532) have none. */
  readonly sections?: boolean;
  readonly bulk: MyWorkBulk;
  /**
   * A change ended: the rows it changed are let go, those it could not change stay chosen, and so does a row chosen while it
   * ran.
   */
  readonly onSettled: (
    sent: readonly string[],
    failed: readonly string[],
    /** Whether the focus was on the bar when the change began: the rows it changed may leave, and the bar with them. */
    hadFocus: boolean,
  ) => void;
  readonly onClear: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { run, waiting, failure } = useChosenRun({ items, onSettled });

  const markDone: BarAction = {
    kind: 'press',
    id: 'done',
    label: t('projects.mine.markDone'),
    glyph: 'check',
    keeps: true,
    onPhone: true,
    onPress: () => {
      void run(bulk.markDone);
    },
  };
  const due: BarAction = {
    kind: 'picker',
    id: 'due',
    label: t('projects.bulk.due'),
    glyph: 'calendar',
    onPhone: true,
    picker: (trigger, from) => (
      <BulkDuePicker
        note={t('projects.mine.bulk.dueNote')}
        onDue={(day) => {
          void run((chosen) => bulk.setDue(chosen, day));
        }}
        trigger={trigger}
        from={from}
      />
    ),
  };
  // The person's own sections, saying first that only they see where their items sit.
  const move: BarAction = {
    kind: 'menu',
    id: 'move',
    label: t('projects.mine.moveTo'),
    glyph: 'move',
    onPhone: true,
    className: 'min-w-menu-move',
    entries: (
      <>
        <WorkMenuLabel glyph="eye">{t('projects.mine.moveNote')}</WorkMenuLabel>
        <WorkMenuSeparator />
        {SECTION_KEYS.map((section) => (
          <WorkMenuItem
            key={section}
            mark={<SectionMark section={section} className="text-ink-tertiary" />}
            onSelect={() => {
              void run((chosen) => bulk.move(chosen, section));
            }}
          >
            {t(`projects.mine.section.${section}`)}
          </WorkMenuItem>
        ))}
      </>
    ),
  };

  return (
    <SelectionBar
      count={items.length}
      label={t('projects.list.bulk')}
      onClear={onClear}
      failure={failure}
      waiting={waiting}
      actions={[...(canEdit ? [markDone, due] : []), ...(sections ? [move] : [])]}
    />
  );
};
