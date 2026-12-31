/**
 * The List's Fields window (D-433, D-545): every column of the List, its own and the project's fields together, in the view's
 * order, the shown ones above, Item locked first, and the hidden ones below. A shown column moves by a drag, by Alt+↑/↓ on its
 * box (↑/↓ alone walk the boxes) or from its grip's menu, by the one rule of order the heads use (`list-columns.ts`); Rows sets
 * the rows' density; Show the default fields gives back the standard List's columns. Every change applies at once and is the
 * view's state, so Modified says it and a saved view keeps it; each is said in the window's own polite region.
 *
 * Below a desk's width the button shows its glyph and the count alone ("5/9"), and the toolbar's density moves in here, so New
 * item keeps its line (review visual S10). The density is the view's, as the toolbar's is (plan PR 5c).
 */
import { isFieldRef, type ProjectField, type SavedViewDensity } from '@purlay/types';
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { useClippedTitleTip } from '../../../ui/clipped-title-tip';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useFieldManagement } from '../fields/field-management';
import { glyphOf } from '../fields/field-kinds';
import { fieldColumnOf, fieldColumnWidth } from '../fields/field-text';
import { AddFieldLine, FieldRowMenu } from '../fields/project-fields-section';
import { ListDensitySwitch } from '../parts/density-switch';
import { DEFAULT_HIDDEN } from '../parts/view-fields';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  workMenuContentClasses,
  workMenuLabelClasses,
  workMenuSeparatorClasses,
} from '../parts/work-menu';
import { FieldsRow, MOVE_HINT_ID, fieldsLineClasses, type RowDrop } from './fields-row';
import {
  ITEM_COLUMN,
  LIST_COLUMNS,
  STANDARD_ORDER,
  columnOf,
  keptColumns,
  movedAmongShown,
  placedAtShown,
  shownOrder,
  shownPlace,
  standardWidthOf,
  widthOf,
  withFields,
  withWidth,
  type ListColumnsState,
  type OwnWidths,
} from './list-columns';

const NO_FIELDS: readonly ProjectField[] = [];
const SHOWN_ID = 'fields-shown';
const HIDDEN_ID = 'fields-hidden';
/** A change whose control is gone with it gives the focus to no box: to the window itself. */
const DEFAULTS_FOCUS = '';

/**
 * The window's last line, the hint and the way back to the default fields: on its bottom edge, over its padding, while the
 * rest scrolls above. Stuck over the padding (`-bottom-1 -mb-1`): a sticky box stops at the scroller's padding, and a row
 * scrolled under it would show half cut in that strip.
 */
const FieldsFoot = ({
  isDefault,
  onReset,
}: {
  readonly isDefault: boolean;
  readonly onReset: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      data-fields-foot
      className="sticky -bottom-1 -mb-1 mt-1 flex shrink-0 flex-wrap items-center justify-between gap-x-2 border-t-hairline border-table-divider bg-table-surface px-2 py-1"
    >
      <span className="text-fine-loose whitespace-nowrap text-ink-tertiary">
        {t('projects.toolbar.fieldsHint')}
      </span>
      <button
        type="button"
        disabled={isDefault}
        onClick={onReset}
        className="press-icon ml-auto inline-flex h-8 items-center rounded-md px-2 text-control whitespace-nowrap text-ink transition-colors duration-hover ease-standard hover:bg-table-hover focus-visible:-outline-offset-focus disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent"
      >
        {t('projects.toolbar.fieldsReset')}
      </button>
    </div>
  );
};

export const FieldsPopover = ({
  hidden,
  order,
  widths,
  onColumns,
  density,
  onDensity,
  className,
}: ListColumnsState & {
  readonly onColumns: (next: ListColumnsState) => void;
  /** The view's row density, which the Rows line sets. */
  readonly density: SavedViewDensity;
  readonly onDensity: (density: SavedViewDensity) => void;
  readonly className?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const content = useRef<HTMLDivElement>(null);
  const management = useFieldManagement();
  const [said, setSaid] = useState('');
  const { rowEvents, tip } = useClippedTitleTip();
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<RowDrop | null>(null);
  // The box to give the focus back to once a change is drawn: its row moves in the list, or to the other list.
  const focusAfter = useRef<string | null>(null);
  // Opened by a pointer, the window takes the focus itself, so no box shows the keyboard's ring for a click (as Sort).
  const byPointer = useRef(false);
  const hiddenSet = new Set(hidden);
  // The project's own fields are columns of the List too (D-457, F6): where the view places them, else after its own.
  const fields = management?.fields ?? NO_FIELDS;
  const byKey = new Map<string, ProjectField>(fields.map((field) => [fieldColumnOf(field), field]));
  const fieldKeys = [...byKey.keys()];
  const all = withFields(order, fieldKeys);
  const shown = shownOrder(all, hiddenSet);
  const away = all.filter((key) => hiddenSet.has(key));
  const ownWidths: OwnWidths = new Map(
    fields.map((field) => [fieldColumnOf(field), fieldColumnWidth(field)]),
  );
  const nameOf = (key: string): string => {
    const column = columnOf(key);
    if (column !== undefined) return t(column.label);
    return byKey.get(key)?.name ?? key;
  };
  const change = (next: Partial<ListColumnsState>, words: string, focus?: string): void => {
    focusAfter.current = focus ?? null;
    setSaid(words);
    onColumns(keptColumns({ hidden, order: all, widths, ...next }, fieldKeys));
  };
  // After a change that moved the pressed control or took it away: never to the page.
  useEffect(() => {
    const key = focusAfter.current;
    if (key === null) return;
    focusAfter.current = null;
    const box = content.current?.querySelector<HTMLElement>(`[data-field-box="${key}"]`);
    (box ?? content.current)?.focus();
  }, [order, widths, hidden]);
  const toggle = (key: string): void => {
    const next = new Set(hidden);
    const showing = next.has(key);
    if (showing) next.delete(key);
    else next.add(key);
    change(
      { hidden: [...next].toSorted() },
      t(showing ? 'projects.toolbar.fieldsShown' : 'projects.toolbar.fieldsHidden', {
        name: nameOf(key),
      }),
      key,
    );
  };
  const move = (key: string, next: readonly string[], focus?: string): void => {
    if (next === all) return;
    change(
      { order: next },
      t('projects.toolbar.fieldsMoved', {
        name: nameOf(key),
        place: shownPlace(next, hiddenSet, key),
      }),
      focus,
    );
  };
  const onBoxKey = (key: string, event: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    // Taken before the page's own Alt+↑/↓ (the next unread channel) hears it.
    event.preventDefault();
    event.stopPropagation();
    const step = event.key === 'ArrowUp' ? -1 : 1;
    if (event.altKey) {
      // A hidden column has no place the address keeps (`cols=`): said, so the key is not met with silence.
      if (hiddenSet.has(key))
        setSaid(t('projects.toolbar.fieldsHiddenStays', { name: nameOf(key) }));
      else move(key, movedAmongShown(all, hiddenSet, key, step), key);
      return;
    }
    const boxes = [...(content.current?.querySelectorAll<HTMLElement>('[data-field-box]') ?? [])];
    boxes[boxes.indexOf(event.currentTarget) + step]?.focus();
  };
  /** Whether a pointer over a row is in its lower half, where a drop lands after it. */
  const below = (event: React.DragEvent<HTMLLIElement>): boolean => {
    const { top, height } = event.currentTarget.getBoundingClientRect();
    return event.clientY > top + height / 2;
  };
  const land = (key: string, after: boolean): void => {
    if (dragging === null || dragging === key) return;
    const rest = shown.filter((each) => each !== dragging);
    move(dragging, placedAtShown(all, hiddenSet, dragging, rest.indexOf(key) + (after ? 1 : 0)));
  };
  const isDefault =
    shown.join() ===
      shownOrder(withFields(STANDARD_ORDER, fieldKeys), new Set(DEFAULT_HIDDEN)).join() &&
    widths.length === 0 &&
    // Every one of the project's fields is shown by default (D-457, F6).
    !hidden.some(isFieldRef);
  const widthText = (key: string): React.JSX.Element => {
    const width = widthOf(widths, key, shown, ownWidths);
    const standard = ownWidths.get(key) ?? standardWidthOf(key, shown);
    if (width === standard)
      return (
        <span className="text-fine-loose text-ink-tertiary tabular-nums">
          {t('projects.toolbar.fieldsWidth', { width })}
        </span>
      );
    return (
      <button
        type="button"
        aria-label={t('projects.toolbar.fieldsWidthReset', {
          name: nameOf(key),
          width,
          standard,
        })}
        onClick={() => {
          change(
            { widths: withWidth(widths, key, null) },
            t('projects.toolbar.fieldsWidthBack', { name: nameOf(key), width: standard }),
            key,
          );
        }}
        // ↺ before the width and the padding pulled back, so every width ends on one edge (review: the number column); 32 px
        // tall, the target a desk's control holds to (spec §11).
        className="press-icon -mr-1-5 inline-flex h-8 items-center gap-1 rounded-md px-1-5 text-fine-loose text-ink-secondary tabular-nums transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-ink focus-visible:-outline-offset-focus"
      >
        <WorkGlyph name="reset" size="xs" />
        {t('projects.toolbar.fieldsWidth', { width })}
      </button>
    );
  };
  const rowOf = (key: string): React.JSX.Element => {
    const field = byKey.get(key);
    const on = !hiddenSet.has(key);
    const at = shown.indexOf(key);
    return (
      <FieldsRow
        key={key}
        columnKey={key}
        name={nameOf(key)}
        glyph={field === undefined ? undefined : glyphOf(field)}
        shown={on}
        moves={
          on
            ? {
                first: at === 0,
                last: at === shown.length - 1,
                // The grip's menu gives the focus back to the grip.
                move: (step): void => {
                  move(key, movedAmongShown(all, hiddenSet, key, step));
                },
              }
            : null
        }
        drag={{
          carried: dragging === key,
          drop: drop?.key === key ? drop : null,
          start: () => {
            setDragging(key);
          },
          over: (event) => {
            if (dragging === null || dragging === key || !on) return;
            event.preventDefault();
            const after = below(event);
            setDrop((was) => (was?.key === key && was.after === after ? was : { key, after }));
          },
          leave: () => {
            setDrop((was) => (was?.key === key ? null : was));
          },
          land: (event) => {
            event.preventDefault();
            land(key, below(event));
            setDragging(null);
            setDrop(null);
          },
          end: () => {
            setDragging(null);
            setDrop(null);
          },
        }}
        nameEvents={rowEvents(nameOf(key))}
        onToggle={() => {
          toggle(key);
        }}
        onBoxKey={(event) => {
          onBoxKey(key, event);
        }}
        width={on ? widthText(key) : null}
        menu={field === undefined ? null : <FieldRowMenu field={field} />}
      />
    );
  };
  const item = LIST_COLUMNS.get(ITEM_COLUMN);
  const total = all.length;
  return (
    // Held by the screen where the project's fields are managed, so "Manage fields…" of the kind menu opens it (D-457).
    <Popover.Root
      {...(management === null
        ? {}
        : { open: management.popoverOpen, onOpenChange: management.setPopoverOpen })}
    >
      <Popover.Trigger asChild>
        <WorkButton
          glyph="columns"
          onPointerDown={() => {
            byPointer.current = true;
          }}
          onKeyDown={() => {
            byPointer.current = false;
          }}
          {...(className === undefined ? {} : { className })}
        >
          {/* Its name is its words: "Fields" (out of sight narrower than a desk), then the count said in full (WCAG 2.5.3). */}
          <span className="max-desk:sr-only">{t('projects.toolbar.fields')}</span>
          <span aria-hidden="true" className="font-normal text-ink-tertiary tabular-nums">
            {`${String(shown.length)}/${String(total)}`}
          </span>
          <VisuallyHidden>
            {' '}
            {t('projects.toolbar.fieldsCount', { shown: shown.length, total })}
          </VisuallyHidden>
        </WorkButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={content}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          tabIndex={-1}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const box = content.current?.querySelector<HTMLElement>('[data-field-box]');
            (byPointer.current ? content.current : (box ?? content.current))?.focus();
          }}
          aria-label={t('projects.toolbar.fieldsLabel')}
          // As tall as the window lets it be, scrolling inside past that (a short window, 200 % zoom). The foot
          // stays in sight over what scrolls: a row brought into view stops above it (`scroll-pb-12`).
          className={cn(
            workMenuContentClasses,
            'flex max-h-popover-room w-filter-panel scroll-pb-12 flex-col overflow-y-auto overscroll-contain outline-none',
          )}
        >
          <VisuallyHidden id={MOVE_HINT_ID}>{t('projects.toolbar.fieldsMove')}</VisuallyHidden>
          <p id={SHOWN_ID} className={cn(workMenuLabelClasses, 'm-0')}>
            {t('projects.toolbar.fieldsShownColumns')}
          </p>
          <ul role="list" aria-labelledby={SHOWN_ID} className="m-0 flex list-none flex-col p-0">
            {item === undefined ? null : (
              <li className={cn(fieldsLineClasses, 'text-ink-tertiary')}>
                {/* Locked: its lock where the others' box is, under no grip (the approved Fields menu, D-457 F6). */}
                <span aria-hidden="true" className="size-icon-compact shrink-0" />
                <span
                  aria-hidden="true"
                  className="inline-grid size-check shrink-0 place-items-center"
                >
                  <WorkGlyph name="lock" size="sm" />
                </span>
                <span>{t(item.label)}</span>
                <VisuallyHidden>{t('projects.toolbar.fieldsLocked')}</VisuallyHidden>
                <span className="ml-auto">{widthText(ITEM_COLUMN)}</span>
              </li>
            )}
            {shown.map(rowOf)}
          </ul>
          {away.length === 0 ? null : (
            <>
              <p id={HIDDEN_ID} className={cn(workMenuLabelClasses, 'm-0')}>
                {t('projects.toolbar.fieldsHiddenColumns')}
              </p>
              <ul
                role="list"
                aria-labelledby={HIDDEN_ID}
                className="m-0 flex list-none flex-col p-0"
              >
                {away.map(rowOf)}
              </ul>
            </>
          )}
          <AddFieldLine />
          <div aria-hidden="true" className={workMenuSeparatorClasses} />
          <div className={cn(fieldsLineClasses, 'shrink-0 justify-between')}>
            <span className="text-ink-secondary">{t('projects.toolbar.fieldsRows')}</span>
            <ListDensitySwitch density={density} onChoose={onDensity} target="control" />
          </div>
          <FieldsFoot
            isDefault={isDefault}
            onReset={() => {
              change(
                {
                  hidden: [
                    ...new Set([
                      ...hidden.filter((key) => !LIST_COLUMNS.has(key) && !isFieldRef(key)),
                      ...DEFAULT_HIDDEN,
                    ]),
                  ].toSorted(),
                  order: STANDARD_ORDER,
                  widths: [],
                },
                t('projects.toolbar.fieldsDefault'),
                // The button is disabled now: the focus goes to the window, not to the page.
                DEFAULTS_FOCUS,
              );
            }}
          />
          <VisuallyHidden role="status">{said}</VisuallyHidden>
          {tip}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
