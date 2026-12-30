/**
 * An add line in the List (`list-spanning-rows.tsx`): a stage's, or the one a row's quick add opens under an item.
 *
 * It is a draft the person settles by leaving it (D-383): Enter adds the title and keeps the line open for the
 * next; a click elsewhere adds what was typed and closes it, or just closes it when nothing was; Escape closes it and adds
 * nothing. Leaving with a title that cannot be sent keeps the line open with its reason, and a title the server refuses is
 * given back to the line, which stays open, so nothing typed is lost. While it is open the form is marked `data-draft-row`: a
 * click on empty canvas settles the draft and does not also close the item panel (`.tmp/ui-rules.md`, one click never does both).
 */
import { requestDetail } from '../parts/work-toast';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CreateWorkItemRequest, SnapshotItem, WorkItem } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { DRAFT_ROW } from '../../../ui/grid-focus';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useNewTitle, useCreateItem, type CreateFailure } from '../item-change';
import { TitleSaid } from '../title-said';
import { titleProblem } from '../work-item-text';
import { WorkGlyph } from '../parts/work-glyph';

/** How a line closed: cancelled from the keyboard (focus goes back to where it was opened), or left for somewhere else. */
export type AddLineEnd = 'cancel' | 'left';

/**
 * Where a line starts in the List: its title under the keys of the rows it joins, past the select column, the indent of its depth, the
 * chevron's room and its gap (`list-title-cell.tsx`), less the form's own 4 either side (`mx-1`, inside the table's frame), so a title
 * made does not jump sideways when it becomes a row.
 */
const insetOf = (depth: number): string =>
  `calc(var(--space-9) + var(--space-6) * ${String(depth - 1)} + var(--space-5) + var(--space-2))`;

/**
 * Where a line's item goes: under a stage or an item of a project (the List), or wherever the line's owner says, which then
 * also says what follows a made item (My work's section line: assigned to the person, then placed).
 */
export type AddTarget =
  | { readonly parent: SnapshotItem; readonly projectId: string }
  | {
      readonly requestOf: (title: string) => CreateWorkItemRequest;
      readonly made: (item: WorkItem) => Promise<void>;
      /** What follows the items of a pasted list. */
      readonly listMade: (items: readonly WorkItem[]) => Promise<void>;
    };

export const AddItem = ({
  target,
  depth,
  onClose,
  onSaid,
  extra,
  insetStart,
  placeholder,
  glyph = true,
}: {
  readonly target: AddTarget;
  /** The depth the new item is drawn at: 1 under a stage, its parent's and one under an item. */
  readonly depth: number;
  readonly onClose: (how: AddLineEnd) => void;
  /** How tall the reason said under the line is, in pixels, 0 for none: the List draws the line that much taller (G0a B2). */
  readonly onSaid: (height: number) => void;
  /**
   * A control of the line's own after the title (My work's project chip): focus moving to it does not leave the line, and the
   * line is left when the focus leaves it and the title alike.
   */
  readonly extra?: React.ReactNode;
  /** Where the line starts, where the rows it joins are not the List's tree. */
  readonly insetStart?: string;
  readonly placeholder?: string;
  /**
   * The task glyph before the title, where the rows it joins wear one (My work, the calendar); the List's rows do not (D-458),
   * so its line's title starts where their key does.
   */
  readonly glyph?: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const title = useNewTitle(t);
  const { saving, create } = useCreateItem(title);
  const said = title.reason !== null;
  const asks = title.list !== null;
  const reasonBox = useRef<HTMLDivElement>(null);
  // Set by Escape: the blur of a line that is closing is not a leave that adds.
  const cancelled = useRef(false);
  // Left with a title on its way: the line closes once it is made, and stays (the title given back) if it is refused.
  const [leaving, setLeaving] = useState(false);
  // Whether the field holds the focus: the line is a draft (`data-draft-row`, its focus edge) while it does or while its title
  // is on its way. A refused line the focus has left keeps its title, but is no draft: a click on the canvas may close the panel.
  const [focused, setFocused] = useState(true);
  // Set by Tab: an empty line left from the keyboard gives the focus to its row, never to the page (WCAG 2.4.3).
  const tabbing = useRef(false);
  const draft = focused || saving > 0 || leaving;
  // The reason wraps as the window narrows: its height is read as drawn, and again whenever it changes.
  useLayoutEffect(() => {
    const box = reasonBox.current;
    onSaid(box?.offsetHeight ?? 0);
    if (box === null) return;
    const watch =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            onSaid(box.offsetHeight);
          });
    watch?.observe(box);
    return (): void => {
      watch?.disconnect();
      // The line closes with its reason: it is drawn its own height again.
      onSaid(0);
    };
  }, [title.reason, asks, onSaid]);
  useEffect(() => {
    if (!leaving || saving > 0) return;
    // Made: the field was emptied when it was sent. Refused: the title came back, and the line stays to show it.
    if (title.title === '') onClose('left');
    else setLeaving(false);
  }, [leaving, saving, title.title, onClose]);

  const add = (): void => {
    const failed = (failure: unknown): CreateFailure => ({
      message: `${t('projects.items.new.failed')} ${describe(failure)}`,
      ...requestDetail(t, failure),
    });
    if ('requestOf' in target) {
      const { requestOf, made, listMade } = target;
      create(requestOf, { failed, made, listMade });
    } else
      create(
        (asked) => ({ title: asked, projectId: target.projectId, parentId: target.parent.id }),
        { failed },
      );
  };

  return (
    <div className="flex h-full flex-col">
      <form
        {...(draft ? { [DRAFT_ROW]: '' } : {})}
        className={cn(
          'mx-1 flex min-h-0 flex-1 items-center gap-2 rounded-md bg-table-surface',
          said ? 'shadow-title-error-inset' : focused && 'shadow-title-focus-inset',
        )}
        style={{ paddingInlineStart: insetStart ?? insetOf(depth) }}
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
        onBlur={(event) => {
          // Focus moving to the line's own control (its chip) stays in the line.
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return;
          const byTab = tabbing.current;
          tabbing.current = false;
          // Whatever follows, the field no longer holds the focus: no draft edge, no draft mark once nothing is on its way.
          setFocused(false);
          // Escape closed it; or the window was left, not the line (the focus goes nowhere in the page and comes back to
          // the field when the window does). A focus that moved to another control of the page is a leave.
          const leftWindow = event.relatedTarget === null && !document.hasFocus();
          if (cancelled.current || leftWindow) return;
          // A pasted list is made by a yes alone: left without one, the line stays and goes on asking.
          if (asks) return;
          if (title.title.trim() === '') {
            // A title sent with Enter is still on its way: the line closes once it is made, and stays to give it back if
            // it is refused. An empty line left by Tab hands the focus to its row, as Escape does.
            if (saving > 0) setLeaving(true);
            else onClose(byTab ? 'cancel' : 'left');
            return;
          }
          // A title that cannot be sent is not sent: the line stays, its reason said (`take` marks it tried).
          const sendable = titleProblem(title.title) === null;
          add();
          if (sendable) setLeaving(true);
        }}
      >
        {glyph ? <WorkGlyph name="task" className="text-ink-tertiary" /> : null}
        <label className="min-w-0 flex-1">
          <VisuallyHidden>{t('projects.items.new.title')}</VisuallyHidden>
          <input
            {...title.field}
            // The line opens to be typed in: the person asked for it.
            autoFocus
            placeholder={placeholder ?? t('projects.list.newTitle')}
            onFocus={() => {
              // Back in the line before its title was made: it is a draft again, not one that closes.
              setLeaving(false);
              setFocused(true);
            }}
            onKeyDown={(event) => {
              tabbing.current = event.key === 'Tab';
              if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
              if (title.dropList()) return;
              cancelled.current = true;
              onClose('cancel');
            }}
            className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
          />
        </label>
        {extra}
        {saving > 0 && (
          <span className="pr-3 text-fine-loose text-ink-tertiary">
            {t('projects.list.saving')}
          </span>
        )}
      </form>
      {title.reason === null && !asks ? null : (
        <div
          ref={reasonBox}
          className="mx-1 flex shrink-0 flex-col pb-2"
          style={{ paddingInlineStart: insetStart ?? insetOf(depth) }}
        >
          <TitleSaid title={title} />
        </div>
      )}
    </div>
  );
};
