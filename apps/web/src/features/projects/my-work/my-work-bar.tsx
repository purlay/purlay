/**
 * My work's bar for chosen rows (G1.5b), in the frame the List's bar has (`selection-bar.tsx`): Mark done, Due date and Move
 * to for a member; Move to alone for a guest, whose placements are their own and change no item (D-386). Move to says first
 * that only the person sees where their items sit, as a row's does; Due date says first that it changes the date for everyone
 * on the items' projects.
 *
 * What could not be changed stays chosen, said on the bar with Retry, which sends the same change for those items again.
 */
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { useState } from 'react';
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { BulkDuePicker } from '../parts/bulk-due-picker';
import { BAR_ACTION, OPEN_PRESSED, SelectionBar } from '../parts/selection-bar';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  WorkMenuLabel,
  WorkMenuSeparator,
  workMenuContentClasses,
  workMenuItemClasses,
} from '../parts/work-menu';
import { SECTION_KEYS, type SectionKey } from './model';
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
    >
      {canEdit ? (
        <WorkButton
          tier="ghost"
          glyph="check"
          phone="touch"
          aria-disabled={busy}
          className={BAR_ACTION}
          onClick={() => {
            run(bulk.markDone);
          }}
        >
          {t('projects.mine.markDone')}
        </WorkButton>
      ) : null}
      {canEdit ? (
        <BulkDuePicker
          waiting={busy}
          note={t('projects.mine.bulk.dueNote')}
          onDue={(day) => {
            run((chosen) => bulk.setDue(chosen, day));
          }}
        />
      ) : null}
      <MoveMany
        waiting={busy}
        onMove={(to) => {
          run((chosen) => bulk.move(chosen, to));
        }}
      />
    </SelectionBar>
  );
};

/** The bar's Move to: the person's own sections, saying first that only they see where their items sit. */
const MoveMany = ({
  waiting,
  onMove,
}: {
  /** While a change runs: it says so and does not open, keeping the focus. */
  readonly waiting: boolean;
  readonly onMove: (to: SectionKey) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <RadixMenu.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next && !waiting);
      }}
    >
      <RadixMenu.Trigger asChild>
        <WorkButton
          tier="ghost"
          glyph="move"
          phone="touch"
          aria-disabled={waiting}
          className={cn(OPEN_PRESSED, BAR_ACTION)}
        >
          {t('projects.mine.moveTo')}
        </WorkButton>
      </RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content
          side="top"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t('projects.mine.moveTo')}
          className={cn(workMenuContentClasses, 'min-w-menu-move')}
        >
          <WorkMenuLabel>
            <span className="flex items-center gap-2">
              <WorkGlyph name="eye" size="sm" className="shrink-0" />
              {t('projects.mine.moveNote')}
            </span>
          </WorkMenuLabel>
          <WorkMenuSeparator />
          {SECTION_KEYS.map((section) => (
            <RadixMenu.Item
              key={section}
              onSelect={() => {
                onMove(section);
              }}
              className={cn(workMenuItemClasses, 'text-ink')}
            >
              <SectionMark section={section} className="text-ink-tertiary" />
              <span className="min-w-0 flex-1 truncate">
                {t(`projects.mine.section.${section}`)}
              </span>
            </RadixMenu.Item>
          ))}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
};
