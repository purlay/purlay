/**
 * The List's Fields popover (D-433, spec §4.2): "The List's columns", every column in its order, Item locked first; each
 * row a grip, a box that shows or hides the column, its name and its width, with a way back to the standard width where it was
 * changed. A column moves by a drag or by Alt+↑/↓ on its box (↑/↓ alone walk the boxes); Rows sets the rows' density; Show the
 * default fields gives back the standard List's columns. Every change applies at once and is the view's state, so Modified says
 * it and a saved view keeps it; each is said in the popover's own polite region.
 *
 * Below a desk's width the button shows its glyph and the count alone ("5/9"), and the toolbar's density moves in here, so New
 * item keeps its line (review visual S10). The density is the view's, as the toolbar's is (plan PR 5c).
 */
import { cssVar } from '@purlay/tokens';
import { isFieldRef, type ProjectField, type SavedViewDensity } from '@purlay/types';
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { DEFAULT_HIDDEN } from '../parts/view-fields';
import { ListDensitySwitch } from '../parts/density-switch';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  workMenuContentClasses,
  workMenuLabelClasses,
  workMenuSeparatorClasses,
} from '../parts/work-menu';
import {
  ITEM_COLUMN,
  LIST_COLUMNS,
  STANDARD_ORDER,
  columnOf,
  movedAmongShown,
  placedAmongShown,
  shownOrder,
  shownPlace,
  standardWidthOf,
  widthOf,
  withWidth,
  type ListColumnsState,
} from './list-columns';
import { chooseBoxClasses } from './row-look';
import { useFieldManagement } from '../fields/field-management';
import { ProjectFieldsSection } from '../fields/project-fields-section';
import { fieldColumnOf } from '../fields/field-text';

const NO_FIELDS: readonly ProjectField[] = [];

/** A line of the popover: 36 px, its grip, box, name and width in one row. */
const lineClasses =
  'flex h-9 items-center gap-2 rounded-md pr-1 pl-2 text-control font-normal text-ink';
/** The locked Item's box, and a row while it is carried: as a carried List row is left behind. */
const DIMMED = cssVar('opacity-carried');
const MOVE_HINT_ID = 'fields-move-hint';
const BOX_ID = 'fields-box';
/** A change whose control is gone with it gives the focus to no box: to the popover itself. */
const DEFAULTS_FOCUS = '';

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
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  // The box to give the focus back to once a move is drawn: its row is moved in the list, which takes the focus off it.
  const focusAfter = useRef<string | null>(null);
  // Opened by a pointer, the popover takes the focus itself, so no box shows the keyboard's ring for a click (as Sort).
  const byPointer = useRef(false);
  const hiddenSet = new Set(hidden);
  // The project's own fields are columns of the List too (D-457, F6): counted with its own, each shown unless the view hides it.
  const fields = management?.fields ?? NO_FIELDS;
  const fieldsShown = fields.filter((field) => !hiddenSet.has(fieldColumnOf(field))).length;
  const shown = shownOrder(order, hiddenSet).filter((key) => !isFieldRef(key)).length + fieldsShown;
  const total = STANDARD_ORDER.length + fields.length;
  const nameOf = (key: string): string => {
    const column = columnOf(key);
    if (column !== undefined) return t(column.label);
    return fields.find((field) => fieldColumnOf(field) === key)?.name ?? key;
  };
  const change = (next: Partial<ListColumnsState>, words: string, focus?: string): void => {
    focusAfter.current = focus ?? null;
    setSaid(words);
    onColumns({ hidden, order, widths, ...next });
  };
  // After a move, or after the control that was pressed is gone (a width put back, the defaults shown): never to the page.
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
    );
  };
  const move = (key: string, next: readonly string[]): void => {
    if (next === order) return;
    change(
      { order: next },
      t('projects.toolbar.fieldsMoved', {
        name: nameOf(key),
        place: shownPlace(next, hiddenSet, key),
      }),
      key,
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
      else move(key, movedAmongShown(order, hiddenSet, key, step));
      return;
    }
    const boxes = [...(content.current?.querySelectorAll<HTMLElement>('[data-field-box]') ?? [])];
    boxes[boxes.indexOf(event.currentTarget) + step]?.focus();
  };
  const isDefault =
    shownOrder(order, hiddenSet).join() ===
      shownOrder(STANDARD_ORDER, new Set(DEFAULT_HIDDEN)).join() &&
    order.join() === STANDARD_ORDER.join() &&
    widths.length === 0 &&
    // Every one of the project's fields is shown by default (D-457, F6).
    !hidden.some(isFieldRef);
  const item = LIST_COLUMNS.get(ITEM_COLUMN);
  const widthText = (key: string): React.JSX.Element => {
    const column = columnOf(key);
    const shown = shownOrder(order, hiddenSet);
    const width = widthOf(widths, key, shown);
    const standard = standardWidthOf(key, shown);
    if (column === undefined || width === standard)
      return (
        <span className="ml-auto text-fine-loose text-ink-tertiary tabular-nums">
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
        className="press-icon -mr-1-5 ml-auto inline-flex h-8 items-center gap-1 rounded-md px-1-5 text-fine-loose text-ink-secondary tabular-nums transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-ink focus-visible:-outline-offset-focus"
      >
        <WorkGlyph name="reset" size="xs" />
        {t('projects.toolbar.fieldsWidth', { width })}
      </button>
    );
  };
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
            {`${String(shown)}/${String(total)}`}
          </span>
          <VisuallyHidden> {t('projects.toolbar.fieldsCount', { shown, total })}</VisuallyHidden>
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
            if (!byPointer.current) return;
            event.preventDefault();
            content.current?.focus();
          }}
          aria-label={t('projects.toolbar.fieldsLabel')}
          // As tall as the window lets it be, scrolling inside past that (a short window, 200 % zoom), as More filters.
          className={cn(
            workMenuContentClasses,
            'flex max-h-popover-room w-filter-panel flex-col overflow-y-auto overscroll-contain outline-none',
          )}
        >
          <p className={cn(workMenuLabelClasses, 'm-0')}>{t('projects.toolbar.fieldsLabel')}</p>
          <VisuallyHidden id={MOVE_HINT_ID}>{t('projects.toolbar.fieldsMove')}</VisuallyHidden>
          <ul role="list" className="m-0 flex list-none flex-col p-0">
            {item === undefined ? null : (
              <li className={cn(lineClasses, 'text-ink-tertiary')}>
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
                {widthText(ITEM_COLUMN)}
              </li>
            )}
            {order.map((key) => {
              const column = columnOf(key);
              if (column === undefined) return null;
              const on = !hiddenSet.has(key);
              return (
                <li
                  key={key}
                  // Only a shown column has a place the address keeps (`cols=`), so only a shown one is carried.
                  draggable={on}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', key);
                    setDragging(key);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setDropOn(null);
                  }}
                  onDragOver={(event) => {
                    if (dragging === null || dragging === key || hiddenSet.has(dragging)) return;
                    event.preventDefault();
                    setDropOn(key);
                  }}
                  onDragLeave={() => {
                    setDropOn((was) => (was === key ? null : was));
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragging !== null)
                      move(dragging, placedAmongShown(order, hiddenSet, dragging, key));
                    setDragging(null);
                    setDropOn(null);
                  }}
                  className={cn(
                    lineClasses,
                    on && 'cursor-grab',
                    'transition-colors duration-hover ease-standard hover:bg-table-hover',
                    'relative',
                  )}
                  style={dragging === key ? { opacity: DIMMED } : undefined}
                >
                  {dropOn === key ? (
                    // Where it lands: a 2 px line in the focus colour on the row's top edge, as a List row's drop.
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-1 top-0 h-0-5 -translate-y-1/2 rounded-pill bg-focus-ring mark-forced"
                    />
                  ) : null}
                  <WorkGlyph name="grip" size="sm" className="shrink-0 text-ink-faint" />
                  <button
                    type="button"
                    role="checkbox"
                    id={`${BOX_ID}-${key}`}
                    data-field-box={key}
                    aria-checked={on}
                    aria-label={t(column.label)}
                    aria-describedby={MOVE_HINT_ID}
                    onClick={() => {
                      toggle(key);
                    }}
                    onKeyDown={(event) => {
                      onBoxKey(key, event);
                    }}
                    className={chooseBoxClasses(on)}
                  >
                    {on ? <WorkGlyph name="check" size="xs" /> : null}
                  </button>
                  {/* The box's label: a click on the name shows or hides the column, as a checkbox's label does. */}
                  <label htmlFor={`${BOX_ID}-${key}`} className="min-w-0 cursor-pointer truncate">
                    {t(column.label)}
                  </label>
                  {widthText(key)}
                </li>
              );
            })}
          </ul>
          <ProjectFieldsSection
            boxOf={(field) => {
              const key = fieldColumnOf(field);
              const on = !hiddenSet.has(key);
              return (
                // A field's place is the project's, not the view's: no grip (its slot kept, so the boxes line up), and ↑/↓
                // alone walk the boxes.
                <>
                  <span aria-hidden="true" className="size-icon-compact shrink-0" />
                  <button
                    type="button"
                    role="checkbox"
                    data-field-box={key}
                    aria-checked={on}
                    aria-label={field.name}
                    onClick={() => {
                      toggle(key);
                    }}
                    onKeyDown={(event) => {
                      if (event.altKey) return;
                      onBoxKey(key, event);
                    }}
                    className={chooseBoxClasses(on)}
                  >
                    {on ? <WorkGlyph name="check" size="xs" /> : null}
                  </button>
                </>
              );
            }}
          />
          <div aria-hidden="true" className={workMenuSeparatorClasses} />
          <div className={cn(lineClasses, 'justify-between')}>
            <span className="text-ink-secondary">{t('projects.toolbar.fieldsRows')}</span>
            <ListDensitySwitch density={density} onChoose={onDensity} target="control" />
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 border-t-hairline border-table-divider px-2 pt-1">
            <span className="text-fine-loose whitespace-nowrap text-ink-tertiary">
              {t('projects.toolbar.fieldsHint')}
            </span>
            <button
              type="button"
              disabled={isDefault}
              onClick={() => {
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
                  // The button is disabled now: the focus goes to the popover, not to the page.
                  DEFAULTS_FOCUS,
                );
              }}
              className="press-icon inline-flex h-8 items-center rounded-md px-2 text-control text-ink transition-colors duration-hover ease-standard whitespace-nowrap hover:bg-table-hover focus-visible:-outline-offset-focus disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent"
            >
              {t('projects.toolbar.fieldsReset')}
            </button>
          </div>
          <VisuallyHidden role="status">{said}</VisuallyHidden>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
