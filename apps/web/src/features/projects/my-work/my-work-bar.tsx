/**
 * My work's bar for chosen rows (G1.5b), in the frame the List's bar has (`selection-bar.tsx`): Mark done, Due date and Move
 * to for a member; Move to alone for a guest, whose placements are their own and change no item (D-386). Move to says first
 * that only the person sees where their items sit, as a row's does; Due date says first that it changes the date for everyone
 * on the items' projects.
 *
 * What could not be changed stays chosen, said on the bar with Retry, which sends the same change for those items again.
 */
import { useState } from 'react';
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { BulkDuePicker } from '../parts/bulk-due-picker';
import type { BarAction } from '../parts/selection-actions';
import { SelectionBar } from '../parts/selection-bar';
import { WorkMenuItem, WorkMenuLabel, WorkMenuSeparator } from '../parts/work-menu';
import { SECTION_KEYS } from './model';
import { SectionMark } from './move-menu';
import type { MyWorkBulk } from './my-work-bulk';

/** The last change and the items it left undone: Retry sends it again for those of them still chosen, and no other. */
interface Left {
  readonly ids: ReadonlySet<string>;
  readonly change: Change;
}

type Change = (chosen: readonly WorkItem[]) => Promise<readonly string[]>;

export const MyWorkBar = ({
  items,
  canEdit,
  bulk,
  onSettled,
  onClear,
}: {
  /** The chosen items, in the order drawn, as the list holds them now. */
  readonly items: readonly WorkItem[];
  readonly canEdit: boolean;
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
  const [left, setLeft] = useState<Left | null>(null);
  // While a change runs the bar's actions wait: a second press would send the same items again, as they were read before. They
  // say so (`aria-disabled`) and keep the focus, which a disabled button would drop to the page.
  const [busy, setBusy] = useState(false);
  // What the last change could not do, among the rows chosen now: a row chosen since is not sent the old change again.
  const undone = left === null ? [] : items.filter((each) => left.ids.has(each.id));

  /**
   * Runs a change of the chosen items; what it could not do stays chosen, with Retry for that change. Retry reads the items as
   * the list holds them then (read again after the run), so one refused for a change made meanwhile is sent as it is now.
   */
  const run = (change: Change, chosen: readonly WorkItem[] = items): void => {
    if (busy) return;
    const sent = chosen.map((each) => each.id);
    const hadFocus = (document.activeElement?.closest('[data-selection-bar]') ?? null) !== null;
    setLeft(null);
    setBusy(true);
    void change(chosen).then((failed) => {
      setBusy(false);
      onSettled(sent, failed, hadFocus);
      setLeft(failed.length === 0 ? null : { ids: new Set(failed), change });
    });
  };

  const markDone: BarAction = {
    kind: 'press',
    id: 'done',
    label: t('projects.mine.markDone'),
    glyph: 'check',
    keeps: true,
    onPhone: true,
    onPress: () => {
      run(bulk.markDone);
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
        waiting={busy}
        note={t('projects.mine.bulk.dueNote')}
        onDue={(day) => {
          run((chosen) => bulk.setDue(chosen, day));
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
              run((chosen) => bulk.move(chosen, section));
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
      failure={
        left === null || undone.length === 0
          ? null
          : {
              count: undone.length,
              onRetry: (): void => {
                run(left.change, undone);
              },
            }
      }
      waiting={busy}
      actions={canEdit ? [markDone, due, move] : [move]}
    />
  );
};
