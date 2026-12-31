/**
 * A project's field in a List row (D-457, D-458): its value in the row's quieter voice, never a capsule (the row's one capsule
 * is its status), and its editor over the cell while it is edited.
 *
 * - **A choice** is its tone's dot and its name, as a label's mark; a multi-select's first, a second only whole
 *   (`choicesInCell`), then "+n".
 * - **A number** stands at the cell's end in tabular figures, as its field shows it; a day as the List says one.
 * - **A person** is their face and name; one who left the workspace is a former member, faded.
 * - **A tick** is the check and Yes; no tick is blank, as every empty cell is.
 * - **A link or an e-mail address** has its open action at the cell's end under the pointer and on the cell's focus, and by
 *   Ctrl/⌘+Enter from the cell: no tab stop of its own, as the grid has one.
 * - **An empty cell is one node**: blank at rest, its hint drawn by CSS from its own `data-hint` under the pointer and on the
 *   keyboard's focus where the person may fill it, and what it lacks its name to a screen reader.
 *
 * A List of 5 000 rows and eight fields mounts a great many cells as it scrolls, so a cell and its value are drawn by plain
 * functions inside the row's own render: no component, hook or context read of their own per cell (measured, D-369).
 */
import type { ProjectField, ProjectFieldOption, SnapshotFieldValue, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { shortDay } from '../health-words';
import { Face } from '../parts/face';
import { DOT_TEXT, hueOfTone } from '../parts/pill';
import { Whole } from '../parts/whole';
import { WorkGlyph } from '../parts/work-glyph';
import { controlTextWidth } from './control-text-width';
import {
  atEnd,
  choicesInCell,
  hintOf,
  noneOf,
  numberShown,
  optionsOf,
  personOf,
  personWords,
  shortAddress,
  type FieldPerson,
} from './field-text';
import { nameOf } from '../../../lib/author';

/** The project's fields by their columns' keys, each with its place among them, which the rows' values are keyed by. */
export type FieldColumns = ReadonlyMap<
  string,
  { readonly field: ProjectField; readonly place: number }
>;

/**
 * A choice's mark: its tone's dot and its name, as a label's (`LabelMark`, `LabelDot`). A multi-select's first keeps its whole
 * name while the cell has room for it (`first`): a later one is drawn only where it was measured whole (`choicesInCell`), and
 * should the measure be short (the fonts still coming) it narrows a thousand times faster, so the first is never cut for it and the "+n" stays inside.
 */
const optionMark = (option: ProjectFieldOption, first = true): React.JSX.Element => (
  <span
    key={option.id}
    className={cn(
      'inline-flex min-w-0 items-center gap-1-5 whitespace-nowrap',
      !first && 'overflow-hidden',
    )}
    style={first ? undefined : { flexShrink: 1000 }}
  >
    <span
      aria-hidden="true"
      className={cn('size-1-5 shrink-0 rounded-pill bg-current', DOT_TEXT[hueOfTone(option.tone)])}
    />
    <span className="min-w-0 truncate">{option.name}</span>
  </span>
);

/**
 * A person a value names: their face and name; one who left the workspace faded, and said to be a former member. Where this
 * screen is told no name, "a former member", faded.
 */
const personMark = (t: Translate, people: readonly User[], id: string): React.JSX.Element => {
  const person: FieldPerson | undefined = personOf(people, id);
  if (person === undefined)
    return <span className="truncate text-ink-tertiary">{t('projects.work.former')}</span>;
  const name = nameOf(person, t('user.erased'));
  const words = personWords(t, person);
  return (
    <span
      className={cn('flex min-w-0 items-center gap-2', person.left === true && 'text-ink-tertiary')}
      {...(words === name ? {} : { title: words })}
    >
      <Face name={name} username={person.username} size="sm" />
      {words === name ? (
        <span className="truncate">{name}</span>
      ) : (
        <>
          <span aria-hidden="true" className="truncate">
            {name}
          </span>
          <VisuallyHidden>{words}</VisuallyHidden>
        </>
      )}
    </span>
  );
};

/** What a value draws, as a row's cell and the panel show it; nothing for a value the field no longer reads (an option gone). */
export const fieldValueOf = (
  t: Translate,
  locale: Locale,
  field: ProjectField,
  value: SnapshotFieldValue,
  people: readonly User[],
  /** How a multi-select's choices are shown: so many, wrapping (the panel's), or what a List column of a width fits. */
  room: { readonly choices: number } | { readonly columnWidth: number },
): React.JSX.Element | null => {
  switch (field.kind) {
    case 'select': {
      const [chosen] = optionsOf(field, value);
      return chosen === undefined ? null : optionMark(chosen);
    }
    case 'multi_select': {
      const chosen = optionsOf(field, value);
      if (chosen.length === 0) return null;
      const shown = chosen.slice(
        0,
        'choices' in room
          ? room.choices
          : choicesInCell(
              room.columnWidth,
              chosen.map((option) => option.name),
              controlTextWidth,
            ),
      );
      const more = chosen.length - shown.length;
      return (
        <span
          className={cn(
            'flex min-w-0 items-center gap-x-2',
            'choices' in room && 'flex-wrap gap-y-1',
          )}
        >
          {shown.map((option, at) => optionMark(option, at === 0))}
          {more > 0 ? (
            <span className="shrink-0 text-ink-tertiary tabular-nums">
              <span aria-hidden="true">{`+${String(more)}`}</span>
              <VisuallyHidden>{t('projects.fields.value.more', { count: more })}</VisuallyHidden>
            </span>
          ) : null}
        </span>
      );
    }
    case 'number':
      return typeof value === 'number' ? (
        // An amount cut in the middle of its digits reads as another one.
        <Whole className="tabular-nums">{numberShown(value, field.number, locale)}</Whole>
      ) : null;
    case 'date':
      return typeof value === 'string' ? (
        <span className="tabular-nums whitespace-nowrap">{shortDay(locale, value)}</span>
      ) : null;
    case 'person':
      return typeof value === 'string' ? personMark(t, people, value) : null;
    case 'checkbox':
      return value === true ? (
        <span className="inline-flex items-center gap-1-5">
          <WorkGlyph name="check" size="sm" className="text-pill-green-ink" />
          {t('projects.fields.value.yes')}
        </span>
      ) : null;
    case 'url':
      return typeof value === 'string' ? (
        <span className="min-w-0 truncate">{shortAddress(value)}</span>
      ) : null;
    case 'text':
    case 'email':
      return typeof value === 'string' ? <span className="min-w-0 truncate">{value}</span> : null;
  }
};

/** The schemes a link field opens on (`projects-fields.ts`'s own rule for the addresses it keeps). */
const WEB_ADDRESS = /^https?:\/\//iu;

/** Where a link or an e-mail address opens: the address, or a new message to it. */
export const openAddressOf = (field: ProjectField, value: SnapshotFieldValue): string | null => {
  if (typeof value !== 'string') return null;
  // The server keeps only an http or https address; a link is never opened on any other scheme (javascript:, data:) whatever
  // the value says.
  if (field.kind === 'url') return WEB_ADDRESS.test(value) ? value : null;
  if (field.kind === 'email') return `mailto:${value}`;
  return null;
};

/** The open action of a link or an e-mail address, at the end of its cell or its panel row. */
const openAction = (
  t: Translate,
  field: ProjectField,
  href: string,
  /** A tab stop of its own, where it is no grid's (the panel); in the List the cell's Ctrl/⌘+Enter opens it. */
  tabbable: boolean,
  className: string,
): React.JSX.Element => {
  const words = t(
    field.kind === 'email' ? 'projects.fields.open.email' : 'projects.fields.open.url',
  );
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={words}
      title={words}
      {...(tabbable ? {} : { tabIndex: -1 })}
      onClick={(event) => {
        event.stopPropagation();
      }}
      className={cn(
        'press-icon inline-grid size-6 shrink-0 place-items-center rounded-sm text-ink-tertiary hover:bg-table-hover hover:text-ink',
        className,
      )}
    >
      <WorkGlyph name="export" size="xs" />
    </a>
  );
};

/** The panel's open action: a tab stop of its own. */
export const OpenAddress = ({
  field,
  href,
}: {
  readonly field: ProjectField;
  readonly href: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  return openAction(t, field, href, true, '');
};

/** Ctrl/⌘+Enter on a link's or an address's cell opens it, as a press on its action would. */
const openFromCell = (event: React.KeyboardEvent<HTMLElement>): void => {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
  if (event.target !== event.currentTarget) return;
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.querySelector<HTMLAnchorElement>('a[href]')?.click();
};

export interface FieldCellOptions {
  readonly t: Translate;
  readonly locale: Locale;
  readonly field: ProjectField;
  readonly value: SnapshotFieldValue | undefined;
  readonly colIndex: number | undefined;
  /** What the grid gives the cell: its column, its share of the tab stop, its edit marks (`walked`, `row-cell.ts`). */
  readonly cell: Readonly<Record<string, unknown>>;
  /** Whether this person fills it here: its hint shows. */
  readonly edits: boolean;
  readonly people: readonly User[];
  /** How wide the column is drawn, which says how many of a multi-select's choices it shows. */
  readonly columnWidth: number;
  /** The editor over the cell while it is edited (`FieldEditor`). */
  readonly editor: React.ReactNode;
}

/** A field's cell in a List row, keyed by its column (drawn with its row, which is memoised): one node while empty. */
export const fieldCellOf = (key: string, options: FieldCellOptions): React.JSX.Element => {
  const { t, locale, field, value, colIndex, cell, edits, people, columnWidth, editor } = options;
  // A value the field no longer reads (its options gone since) is drawn, named and hinted as an empty cell.
  const shown =
    value === undefined ? null : fieldValueOf(t, locale, field, value, people, { columnWidth });
  const empty = shown === null;
  const href = value === undefined ? null : openAddressOf(field, value);
  return (
    <div
      key={key}
      role="gridcell"
      aria-colindex={colIndex}
      {...cell}
      {...(empty
        ? {
            'aria-label': t(noneOf(field.kind)),
            ...(edits ? { 'data-hint': t(hintOf(field)) } : {}),
          }
        : {})}
      {...(href === null
        ? {}
        : { 'aria-keyshortcuts': 'Control+Enter Meta+Enter', onKeyDown: openFromCell })}
      className={cn(
        'group/cell relative flex h-full min-w-0 items-center gap-1 text-control font-normal text-ink-secondary',
        atEnd(field) ? 'justify-end pr-4 pl-2' : 'px-2',
        // The hint of an empty cell, from its own attribute: no node of its own (D-458).
        empty && edits && 'field-hint',
      )}
    >
      {shown}
      {href === null
        ? null
        : openAction(
            t,
            field,
            href,
            false,
            'ml-auto opacity-0 transition-opacity duration-hover ease-standard group-hover/cell:opacity-100 group-focus-visible/cell:opacity-100 coarse:opacity-100',
          )}
      {editor}
    </div>
  );
};
