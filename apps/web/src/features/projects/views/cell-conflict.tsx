/**
 * A List cell's save another person's write beat to the same field (spec §7.4, shot 15): the cell shows their value, underlined,
 * and a dialog under it says who changed it to what, and that the person's value was not saved — Keep theirs (the focus, and
 * Escape) or Use mine, of equal weight. Its name and description are its only announcement. It takes the focus only from its own
 * cell: a person who moved on is told on the row's refusal line instead (`tree-view.tsx`), and nothing is taken from them.
 */
import * as Popover from '@radix-ui/react-popover';
import { useId, useRef } from 'react';
import { lengthPx } from '@purlay/tokens';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { timeWords } from '../estimate';
import { shortDay } from '../health-words';
import { WorkButton } from '../parts/work-button';
import { workMenuContentClasses } from '../parts/work-menu';
import { CELL_EDITOR, isChosenColumn, type EditableColumn } from './cell-edit';
import { EditorScope, isOnCell } from './cell-editor';
import type { ProjectWork } from './project-views';

/** What the dialog says: whose value stands, and that the person's was not saved. */
export interface ConflictWords {
  readonly theirs: string;
  readonly mine: string;
}

/** What a cell's value reads as in a sentence; null where the cell holds none (no date, nobody, no priority). */
const valueOf = (
  t: Translate,
  locale: Locale,
  work: Pick<ProjectWork, 'project' | 'members'>,
  column: EditableColumn,
  item: SnapshotItem,
): string | null => {
  switch (column) {
    case 'title':
      return `“${item.title}”`;
    case 'status':
      return work.project.statuses.find((status) => status.id === item.statusId)?.name ?? null;
    case 'assignee':
      return item.assigneeId === null
        ? null
        : (work.members.find((member) => member.user.id === item.assigneeId)?.user.displayName ??
            t('projects.work.former'));
    case 'start':
      return item.startsOn === null ? null : shortDay(locale, item.startsOn);
    case 'due':
      return item.dueOn === null ? null : shortDay(locale, item.dueOn);
    case 'priority':
      return item.priority === 'none' ? null : t(`projects.priority.${item.priority}`);
    case 'estimate':
      return item.estimateMinutes === null ? null : timeWords(t, item.estimateMinutes);
  }
};

/**
 * The dialog's two sentences (spec §12): "Jonas Berg changed the priority to Urgent while you were editing" and "Your change
 * to Low wasn't saved." `current` is the item with their value; `wanted`, with the person's.
 */
export const conflictWords = (
  t: Translate,
  locale: Locale,
  work: Pick<ProjectWork, 'project' | 'members'>,
  column: EditableColumn,
  by: { readonly displayName: string } | null,
  current: SnapshotItem,
  wanted: SnapshotItem,
): ConflictWords => {
  const name = by?.displayName ?? t('projects.list.conflict.someone');
  const field = t(`projects.list.conflict.field.${column}`);
  const theirs = valueOf(t, locale, work, column, current);
  const mine = valueOf(t, locale, work, column, wanted);
  return {
    theirs:
      theirs === null
        ? t('projects.list.conflict.cleared', { name, field })
        : t('projects.list.conflict.changed', { name, field, value: theirs }),
    mine:
      mine === null
        ? t('projects.list.conflict.mineCleared', {
            field: t(`projects.list.conflict.clearing.${column}`),
          })
        : t(
            isChosenColumn(column)
              ? 'projects.list.conflict.mineChosen'
              : 'projects.list.conflict.mineTyped',
            {
              value: mine,
            },
          ),
  };
};

/** How the dialog closed: by a key or a button (the focus goes back to the cell), or by a press or a focus elsewhere. */
export type ConflictEnd = 'key' | 'away';

/** The conflict the List asks under a cell, one at a time: which cell, what it says, and the person's two answers. */
export interface ShownConflict {
  readonly itemId: string;
  readonly column: EditableColumn;
  readonly words: ConflictWords;
  readonly keep: (how: ConflictEnd) => void;
  readonly useMine: () => void;
}

/** Where the dialog stands: a step under the cell, two steps in from the window's edge, as a cell's menu does. */
const CARD_GAP_PX = lengthPx['space-1'];
const CARD_EDGE_PX = lengthPx['space-2'];

export const CellConflict = ({
  column,
  words,
  onKeep,
  onUseMine,
}: {
  /** The cell's column: what counts as the person being on it (`isOnCell`). */
  readonly column: EditableColumn;
  readonly words: ConflictWords;
  /** Keep theirs: nothing is sent, their value stays. */
  readonly onKeep: (how: ConflictEnd) => void;
  /** Use mine: the person's value sent again, against the item as it now is. */
  readonly onUseMine: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const nameId = useId();
  const descriptionId = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const settled = useRef(false);
  const end = (then: () => void): void => {
    if (settled.current) return;
    settled.current = true;
    then();
  };
  return (
    <Popover.Root open>
      {/* Under the whole cell, at its end edge, where its value is read. */}
      <Popover.Anchor ref={anchor} className="pointer-events-none absolute inset-0" />
      <Popover.Portal>
        <EditorScope>
          <Popover.Content
            {...{ [CELL_EDITOR]: '' }}
            role="alertdialog"
            aria-labelledby={nameId}
            aria-describedby={descriptionId}
            side="bottom"
            align="end"
            sideOffset={CARD_GAP_PX}
            collisionPadding={CARD_EDGE_PX}
            // Keep theirs takes the focus only from the cell it is about: the person is still there (spec §7.4).
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              console.info(
                `[2035] open at ${performance.now().toFixed(1)} active=${document.activeElement?.tagName ?? 'null'}[${document.activeElement?.getAttribute('role') ?? ''}]{${document.activeElement?.getAttribute('data-cell') ?? ''}}`,
              );
              const cell = anchor.current?.parentElement;
              if (cell !== undefined && cell !== null && isOnCell(cell, column))
                keep.current?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              event.preventDefault();
              end(() => {
                onKeep('key');
              });
            }}
            onPointerDownOutside={() => {
              console.info(`[2035] pointer outside at ${performance.now().toFixed(1)}`);
              end(() => {
                onKeep('away');
              });
            }}
            onFocusOutside={(event) => {
              const to = event.detail.originalEvent.target;
              console.info(
                `[2035] focus outside at ${performance.now().toFixed(1)} to=${to instanceof Element ? `${to.tagName}[${to.getAttribute('role') ?? ''}]{${to.getAttribute('data-cell') ?? ''}}` : String(to)}`,
              );
              end(() => {
                onKeep('away');
              });
            }}
            // Its two buttons hold the focus while it is open, as an alert dialog's do: the popover's focus scope loops Tab
            // and Shift+Tab between them.
            className={cn(workMenuContentClasses, 'flex w-hovercard flex-col gap-3 p-3')}
          >
            <div className="flex flex-col gap-1 px-0-5">
              <p id={nameId} className="m-0 text-row text-ink">
                {words.theirs}
              </p>
              <p id={descriptionId} className="m-0 text-row text-ink-secondary">
                {words.mine}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <WorkButton
                ref={keep}
                onClick={() => {
                  end(() => {
                    onKeep('key');
                  });
                }}
              >
                {t('projects.list.conflict.keepTheirs')}
              </WorkButton>
              <WorkButton
                onClick={() => {
                  end(onUseMine);
                }}
              >
                {t('projects.panel.useMine')}
              </WorkButton>
            </div>
          </Popover.Content>
        </EditorScope>
      </Popover.Portal>
    </Popover.Root>
  );
};
