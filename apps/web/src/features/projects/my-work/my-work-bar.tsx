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

/** The last change and how many it left undone: Retry sends it again for those, still chosen. */
interface Left {
  readonly count: number;
  readonly change: Change;
}

type Change = (chosen: readonly WorkItem[]) => Promise<readonly string[]>;

export const MyWorkBar = ({
  items,
  canEdit,
  bulk,
  onLeft,
  onClear,
}: {
  /** The chosen items, in the order drawn, as the list holds them now. */
  readonly items: readonly WorkItem[];
  readonly canEdit: boolean;
  readonly bulk: MyWorkBulk;
  /** The ids a change could not do: the bar keeps them, and only them, chosen. */
  readonly onLeft: (ids: readonly string[]) => void;
  readonly onClear: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [left, setLeft] = useState<Left | null>(null);

  /**
   * Runs a change of the chosen items; what it could not do stays chosen, with Retry for that change. Retry reads the items as
   * the list holds them then (read again after the run), so one refused for a change made meanwhile is sent as it is now.
   */
  const run = (change: Change): void => {
    setLeft(null);
    void change(items).then((failed) => {
      onLeft(failed);
      setLeft(failed.length === 0 ? null : { count: failed.length, change });
    });
  };

  return (
    <SelectionBar
      count={items.length}
      label={t('projects.list.bulk')}
      onClear={onClear}
      failure={
        left === null
          ? null
          : {
              count: left.count,
              onRetry: (): void => {
                run(left.change);
              },
            }
      }
    >
      {canEdit ? (
        <WorkButton
          tier="ghost"
          glyph="check"
          phone="touch"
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
          note={t('projects.mine.bulk.dueNote')}
          onDue={(day) => {
            run((chosen) => bulk.setDue(chosen, day));
          }}
        />
      ) : null}
      <MoveMany
        onMove={(to) => {
          run((chosen) => bulk.move(chosen, to));
        }}
      />
    </SelectionBar>
  );
};

/** The bar's Move to: the person's own sections, saying first that only they see where their items sit. */
const MoveMany = ({ onMove }: { readonly onMove: (to: SectionKey) => void }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <RadixMenu.Root>
      <RadixMenu.Trigger asChild>
        <WorkButton
          tier="ghost"
          glyph="move"
          phone="touch"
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
          className={cn(workMenuContentClasses, 'min-w-menu')}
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
