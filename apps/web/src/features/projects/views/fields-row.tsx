/**
 * One column's row of the Fields window (D-545): its grip, the box that shows or hides it, a field's glyph, its name, its width
 * and a field's own menu. A shown row is carried by a drag, or moved a place at a time from its grip's menu, so no drag and no
 * key is needed (WCAG 2.5.7); a hidden column has no place a view keeps, so it has no grip.
 */
import { cssVar } from '@purlay/tokens';
import { useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { ClippedTitleRow } from '../../../ui/clipped-title-tip';
import { cn } from '../../../ui/cn';
import { ContextAnchor, contextTrigger, useItemContextMenu } from '../parts/item-context-menu';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { WorkMenu, WorkMenuItem } from '../parts/work-menu';
import { chooseBoxClasses } from './row-look';

/** A line of the window: 36 px, its grip, box, name and width in one row. */
export const fieldsLineClasses =
  'flex h-9 items-center gap-2 rounded-md pr-1 pl-2 text-control font-normal text-ink';

export const MOVE_HINT_ID = 'fields-move-hint';
const BOX_ID = 'fields-box';
/** A row while it is carried, as a carried List row is left behind. */
const DIMMED = cssVar('opacity-carried');

/** Where a carried row would land: before the row it is over, or after it. */
export interface RowDrop {
  readonly key: string;
  readonly after: boolean;
}

export interface RowDrag {
  readonly carried: boolean;
  readonly drop: RowDrop | null;
  readonly start: () => void;
  readonly over: (event: React.DragEvent<HTMLLIElement>) => void;
  readonly leave: () => void;
  readonly land: (event: React.DragEvent<HTMLLIElement>) => void;
  readonly end: () => void;
}

export interface RowMoves {
  /** Whether the column stands first or last among the shown ones, where it goes no further. */
  readonly first: boolean;
  readonly last: boolean;
  readonly move: (step: -1 | 1) => void;
}

/** The grip: what a drag takes hold of, and the button whose menu moves the row by a single press. */
const Grip = ({
  columnKey,
  name,
  moves,
}: {
  readonly columnKey: string;
  readonly name: string;
  readonly moves: RowMoves;
}): React.JSX.Element => {
  const { t } = useI18n();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useItemContextMenu<string>();
  const label = t('projects.toolbar.fieldsGrip', { name });
  const { target } = menu;
  const item = (step: -1 | 1): React.JSX.Element => {
    const stuck = step < 0 ? moves.first : moves.last;
    return (
      <WorkMenuItem
        glyph={step < 0 ? 'arrow-up' : 'arrow-down'}
        {...(stuck
          ? {
              disabled: true,
              description: t(
                step < 0 ? 'projects.toolbar.fieldsAtTop' : 'projects.toolbar.fieldsAtBottom',
              ),
            }
          : {})}
        onSelect={() => {
          moves.move(step);
        }}
      >
        {t(step < 0 ? 'projects.toolbar.fieldsUp' : 'projects.toolbar.fieldsDown')}
      </WorkMenuItem>
    );
  };
  return (
    <>
      <WorkIconButton
        ref={button}
        glyph="grip"
        glyphSize="sm"
        size="xs"
        press="centred"
        label={label}
        aria-haspopup="menu"
        aria-expanded={target?.open === true}
        // 24 px drawn in the 16 px the grip holds, its press area a control's 32.
        className="-mx-1 cursor-grab text-ink-tertiary"
        onClick={(event) => {
          menu.openBelow(event.currentTarget, columnKey);
        }}
      />
      {target === null ? null : (
        <ContextAnchor box={target.box}>
          <WorkMenu
            key={target.n}
            trigger={contextTrigger(label)}
            label={label}
            open={target.open}
            onOpenChange={(open) => {
              if (!open) menu.close(target.n);
            }}
            onCloseAutoFocus={(event) => {
              // The person has gone elsewhere (`useClosing`): the button does not take them back.
              if (event.defaultPrevented) return;
              event.preventDefault();
              menu.closed(target.n, () => {
                button.current?.focus();
              });
            }}
          >
            {item(-1)}
            {item(1)}
          </WorkMenu>
        </ContextAnchor>
      )}
    </>
  );
};

export const FieldsRow = ({
  columnKey,
  name,
  glyph,
  shown,
  moves,
  drag,
  nameEvents,
  onToggle,
  onBoxKey,
  width,
  menu,
}: {
  readonly columnKey: string;
  readonly name: string;
  /** Says a cut name whole, over the box and the name (`clipped-title-tip.tsx`). */
  readonly nameEvents: ClippedTitleRow;
  /** A field's kind; none for a column of the List's own. */
  readonly glyph?: WorkGlyphName | undefined;
  readonly shown: boolean;
  /** How the row moves; none for a hidden column. */
  readonly moves: RowMoves | null;
  readonly drag: RowDrag;
  readonly onToggle: () => void;
  readonly onBoxKey: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  readonly width: React.ReactNode;
  readonly menu: React.ReactNode;
}): React.JSX.Element => (
  <li
    // Only a shown column has a place a view keeps, so only a shown one is carried.
    draggable={shown}
    onDragStart={(event) => {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', columnKey);
      drag.start();
    }}
    onDragEnd={drag.end}
    onDragOver={drag.over}
    onDragLeave={drag.leave}
    onDrop={drag.land}
    className={cn(
      fieldsLineClasses,
      shown && 'cursor-grab',
      'relative transition-colors duration-hover ease-standard hover:bg-table-hover',
    )}
    style={drag.carried ? { opacity: DIMMED } : undefined}
  >
    {drag.drop === null ? null : (
      // Where it lands: a 2 px line in the focus colour on that edge of the row, as a List row's drop.
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-x-1 h-0-5 rounded-pill bg-focus-ring mark-forced',
          drag.drop.after ? 'bottom-0 translate-y-1/2' : 'top-0 -translate-y-1/2',
        )}
      />
    )}
    {moves === null ? (
      <span aria-hidden="true" className="size-icon-compact shrink-0" />
    ) : (
      <Grip columnKey={columnKey} name={name} moves={moves} />
    )}
    <span className="flex min-w-0 items-center gap-2" {...nameEvents}>
      <button
        type="button"
        role="checkbox"
        id={`${BOX_ID}-${columnKey}`}
        data-field-box={columnKey}
        aria-checked={shown}
        aria-label={name}
        {...(moves === null ? {} : { 'aria-describedby': MOVE_HINT_ID })}
        onClick={onToggle}
        onKeyDown={onBoxKey}
        className={cn(chooseBoxClasses(shown), 'shrink-0')}
      >
        {shown ? <WorkGlyph name="check" size="xs" /> : null}
      </button>
      {glyph === undefined ? null : (
        <WorkGlyph name={glyph} size="sm" className="shrink-0 text-ink-tertiary" />
      )}
      {/* The box's label: a click on the name shows or hides the column, as a checkbox's label does. */}
      <label htmlFor={`${BOX_ID}-${columnKey}`} className="min-w-0 cursor-pointer truncate">
        {name}
      </label>
    </span>
    <span className="ml-auto flex shrink-0 items-center gap-1">
      {width}
      {menu}
    </span>
  </li>
);
