/**
 * A project's field in a List row (D-457, D-458): its value in the row's quieter voice, never a capsule (the row's one capsule
 * is its status), and its editor over the cell while it is edited.
 *
 * - **A choice** is its tone's dot and its name, as a label's mark; a multi-select's first two, then "+n".
 * - **A number** stands at the cell's end in tabular figures, as its field shows it; a day as the List says one.
 * - **A person** is their face and name; one who left the workspace is a former member, faded.
 * - **A tick** is the check and Yes; no tick is blank, as every empty cell is.
 * - **A link or an e-mail address** has its open action at the cell's end under the pointer and on the cell's focus, and by
 *   Ctrl/⌘+Enter from the cell: no tab stop of its own, as the grid has one.
 * - **An empty cell is one node**: blank at rest, its hint drawn by CSS from its own `data-hint` under the pointer and on the
 *   keyboard's focus where the person may fill it, and what it lacks its name to a screen reader. A List at 5 000 rows and eight
 *   fields draws a great many of them.
 */
import { useRef } from 'react';
import type { ProjectField, ProjectFieldOption, SnapshotFieldValue, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { shortDay } from '../health-words';
import { Face } from '../parts/face';
import { LabelDot } from '../parts/label-chip';
import { hueOfTone } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';
import {
  atEnd,
  hintOf,
  noneOf,
  numberShown,
  optionsOf,
  personOf,
  shortAddress,
} from './field-text';

/** The project's fields by their columns' keys, each with its place among them, which the rows' values are keyed by. */
export type FieldColumns = ReadonlyMap<
  string,
  { readonly field: ProjectField; readonly place: number }
>;

/** How many of a multi-select's choices a cell shows before "+n": the approved screens' two. */
const CHOICES_SHOWN = 2;

/** A choice's mark: its tone's dot and its name, as a label's (`LabelMark`). */
const OptionMark = ({ option }: { readonly option: ProjectFieldOption }): React.JSX.Element => (
  <span className="inline-flex min-w-0 items-center gap-1-5 whitespace-nowrap">
    <LabelDot hue={hueOfTone(option.tone)} />
    <span className="min-w-0 truncate">{option.name}</span>
  </span>
);

/** A person a value names: their face and name; one who left the workspace a former member, faded (the project has no name). */
const PersonMark = ({
  id,
  people,
}: {
  readonly id: string;
  readonly people: readonly User[];
}): React.JSX.Element => {
  const { t } = useI18n();
  const person = personOf(people, id);
  if (person === undefined)
    return <span className="truncate text-ink-tertiary">{t('projects.work.former')}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Face name={person.displayName} username={person.username} size="sm" />
      <span className="truncate">{person.displayName}</span>
    </span>
  );
};

/** A value as a row's cell and the panel draw it; nothing for a value the field no longer reads (an option taken away). */
export const FieldValueView = ({
  field,
  value,
  people,
  locale,
  fit = CHOICES_SHOWN,
}: {
  readonly field: ProjectField;
  readonly value: SnapshotFieldValue;
  readonly people: readonly User[];
  readonly locale: Locale;
  /** How many of a multi-select's choices are shown before "+n": a cell's two, the panel's five. */
  readonly fit?: number;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  switch (field.kind) {
    case 'select': {
      const [chosen] = optionsOf(field, value);
      return chosen === undefined ? null : <OptionMark option={chosen} />;
    }
    case 'multi_select': {
      const chosen = optionsOf(field, value);
      const shown = chosen.slice(0, fit);
      const more = chosen.length - shown.length;
      return (
        <span
          className={cn(
            'flex min-w-0 items-center gap-x-2',
            fit > CHOICES_SHOWN && 'flex-wrap gap-y-1',
          )}
        >
          {shown.map((option) => (
            <OptionMark key={option.id} option={option} />
          ))}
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
        <span className="truncate tabular-nums">{numberShown(value, field.number, locale)}</span>
      ) : null;
    case 'date':
      return typeof value === 'string' ? (
        <span className="tabular-nums whitespace-nowrap">{shortDay(locale, value)}</span>
      ) : null;
    case 'person':
      return typeof value === 'string' ? <PersonMark id={value} people={people} /> : null;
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

/** The open action of a link or an e-mail address: under the pointer and on the cell's focus, at its end. */
export const OpenAddress = ({
  field,
  href,
  anchor,
  tabbable = false,
}: {
  readonly field: ProjectField;
  readonly href: string;
  readonly anchor?: React.Ref<HTMLAnchorElement>;
  /** A tab stop of its own, where it is no grid's (the panel); in the List the cell's Ctrl/⌘+Enter opens it. */
  readonly tabbable?: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const words = t(
    field.kind === 'email' ? 'projects.fields.open.email' : 'projects.fields.open.url',
  );
  return (
    <a
      ref={anchor}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={words}
      title={words}
      {...(tabbable ? {} : { tabIndex: -1 })}
      onClick={(event) => {
        event.stopPropagation();
      }}
      className="press-icon inline-grid size-6 shrink-0 place-items-center rounded-sm text-ink-tertiary hover:bg-table-hover hover:text-ink"
    >
      <WorkGlyph name="export" size="xs" />
    </a>
  );
};

export interface FieldCellProps {
  readonly field: ProjectField;
  readonly value: SnapshotFieldValue | undefined;
  readonly colIndex: number | undefined;
  /** What the grid gives the cell: its column, its share of the tab stop, its edit marks (`walked`, `tree-row.tsx`). */
  readonly cell: Readonly<Record<string, unknown>>;
  /** Whether this person fills it here: its hint shows. */
  readonly edits: boolean;
  readonly people: readonly User[];
  /** The editor over the cell while it is edited (`FieldEditor`). */
  readonly editor: React.ReactNode;
}

/** A field's cell in a List row (drawn with its row, which is memoised): one node while empty. */
export const FieldCell = ({
  field,
  value,
  colIndex,
  cell,
  edits,
  people,
  editor,
}: FieldCellProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const anchor = useRef<HTMLAnchorElement>(null);
  const empty = value === undefined;
  const href = empty ? null : openAddressOf(field, value);
  return (
    <div
      role="gridcell"
      aria-colindex={colIndex}
      {...cell}
      {...(empty
        ? {
            'aria-label': t(noneOf(field.kind)),
            ...(edits ? { 'data-hint': t(hintOf(field)) } : {}),
          }
        : {})}
      {...(href === null ? {} : { 'aria-keyshortcuts': 'Control+Enter Meta+Enter' })}
      onKeyDown={(event) => {
        if (href === null || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        event.stopPropagation();
        anchor.current?.click();
      }}
      className={cn(
        'group/cell relative flex h-full min-w-0 items-center gap-1 text-control font-normal text-ink-secondary',
        atEnd(field) ? 'justify-end pr-4 pl-2' : 'px-2',
        // The hint of an empty cell, from its own attribute: no node of its own (D-458).
        empty && edits && 'field-hint',
      )}
    >
      {empty ? null : (
        <FieldValueView field={field} value={value} people={people} locale={locale} />
      )}
      {href === null ? null : (
        <span className="ml-auto opacity-0 transition-opacity duration-hover ease-standard group-hover/cell:opacity-100 group-focus-visible/cell:opacity-100 coarse:opacity-100">
          <OpenAddress field={field} href={href} anchor={anchor} />
        </span>
      )}
      {editor}
    </div>
  );
};
