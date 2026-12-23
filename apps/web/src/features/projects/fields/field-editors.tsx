/**
 * A project's field edited in place (D-457, D-448's editors): a select by the cell's menu, a multi-select by the labels' picker,
 * a day by the day picker, a person by the person picker, a number, words, a link or an e-mail address by a card under the cell
 * as the Estimate's. A tick has no editor: its cell is ticked and let go where it is.
 *
 * Each holds the value as it was when it opened and gives the List (or the panel) only a value that differs from it, as the API
 * takes it; how it ended goes back too, so the focus returns to the cell or walks on.
 */
import * as Popover from '@radix-ui/react-popover';
import { startTransition, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  FIELD_OPTIONS_MAX,
  FIELD_TEXT_MAX,
  savedViewNameKey,
  type FieldValueInput,
  type ProjectField,
  type SnapshotFieldValue,
  type User,
  type WorkspaceMember,
} from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { CELL_EDITOR } from '../../../ui/grid-focus';
import { DayPicker } from '../parts/day-picker';
import { LabelDot } from '../parts/label-chip';
import { LabelPicker } from '../parts/label-picker';
import { PersonPicker } from '../parts/person-picker';
import { hueOfTone } from '../parts/pill';
import { popoverFieldClasses } from '../parts/work-field';
import {
  MENU_EDGE_PX,
  MENU_GAP_PX,
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuSeparator,
  useWorkMenuContentClasses,
  workMenuContentClasses,
  workMenuItemClasses,
} from '../parts/work-menu';
import { WorkGlyph } from '../parts/work-glyph';
import { sameValue } from '../same-value';
import type { EditEnd } from '../views/cell-edit';
import {
  CARD_EDGE_PX,
  CARD_GAP_PX,
  EditorScope,
  KeyHint,
  Reason,
  endOf,
  keepPress,
  leftToPage,
  useExitOnUnmount,
} from '../views/cell-editor';
import { characters } from '../work-item-text';
import { useFieldManagement } from './field-management';
import { inputOf } from './field-values';
import { atEnd, optionsOf, problemWords, readTyped, typedNumber } from './field-text';

export interface FieldEditorProps {
  readonly field: ProjectField;
  /** The value the item holds, as the snapshot keeps it. */
  readonly value: SnapshotFieldValue | undefined;
  /** What the editor is named: "Segment of OM-12". */
  readonly label: string;
  /** Who a person's field may name, and who the picker puts first. */
  readonly members: readonly WorkspaceMember[];
  readonly people: readonly User[];
  readonly me: string;
  readonly leadId: string | null;
  /** The workspace's day: what a day picker's Today picks. */
  readonly today: string;
  /** A value that differs from the one held, as the API takes it; `null` clears the field. */
  readonly onChoose: (value: FieldValueInput) => void;
  readonly onEnd: (how: EditEnd) => void;
  /** Taken away with typed words the server would refuse: said, as nothing was saved. */
  readonly onDropped?: () => void;
}

/** What an editor opens at: the whole cell (positioned), under nothing a pointer reaches, and nothing a screen reader reads. */
const cellAnchor = (): React.JSX.Element => (
  <span aria-hidden="true" className="pointer-events-none absolute inset-0" />
);

/** The most choices a menu numbers: 1 to 9, as the priority's do. */
const NUMBERED = 9;

const SelectEditor = ({
  field,
  value,
  label,
  onChoose,
  onEnd,
}: FieldEditorProps & {
  readonly field: Extract<ProjectField, { readonly options: unknown }>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const management = useFieldManagement();
  const ended = useRef<EditEnd>('away');
  // "Edit options…" opens the field's dialog once the menu has gone, as the List's "+" opens the Fields popover: opened while
  // the menu hands the focus back, the dialog would lose it.
  const manage = useRef(false);
  const over = useRef(false);
  // The List's end of it in a transition: the value chosen is drawn first, and the menu's close after it, as the status's and
  // the priority's menus do (D-369, `cell-choice-editors.tsx`).
  const end = (): void => {
    if (over.current) return;
    over.current = true;
    const how = ended.current;
    startTransition(() => {
      onEnd(how);
    });
  };
  const choose = (place: number | null): void => {
    ended.current = 'enter';
    if (place !== value) onChoose(place === null ? null : (field.options[place]?.id ?? null));
  };
  return (
    <WorkMenu
      open
      modal={false}
      cellEditor
      inCell
      label={label}
      trigger={cellAnchor()}
      onOpenChange={(next) => {
        if (!next) end();
      }}
      onEscapeKeyDown={() => {
        ended.current = 'escape';
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (!manage.current) return;
        manage.current = false;
        management?.editField(field);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Tab') ended.current = event.shiftKey ? 'shift-tab' : 'tab';
        const digit = Number(event.key);
        if (!Number.isInteger(digit) || digit < 1 || digit > NUMBERED) return;
        if (field.options[digit - 1] === undefined) return;
        event.preventDefault();
        choose(digit - 1);
        end();
      }}
    >
      {field.options.map((option, place) => (
        <WorkMenuChoice
          key={option.id}
          checked={place === value}
          mark={<LabelDot hue={hueOfTone(option.tone)} />}
          {...(place < NUMBERED ? { shortcut: String(place + 1) } : {})}
          onSelect={() => {
            choose(place);
          }}
        >
          {option.name}
        </WorkMenuChoice>
      ))}
      {field.options.length === 0 ? null : <WorkMenuSeparator />}
      <WorkMenuItem
        glyph="close"
        disabled={value === undefined}
        onSelect={() => {
          choose(null);
        }}
      >
        {t('projects.fields.editor.clear')}
      </WorkMenuItem>
      {management?.canManage === true ? (
        <WorkMenuItem
          glyph="edit"
          onSelect={() => {
            // The dialog takes the focus: the List leaves it where it goes.
            ended.current = 'away';
            manage.current = true;
          }}
        >
          {t('projects.fields.editor.options')}
        </WorkMenuItem>
      ) : null}
    </WorkMenu>
  );
};

/** Past this many options a select's editor is found by typing (the approved plan), as a person or a label is. */
const SEARCHED_PAST = 10;

/** One row of a searched select: an option by its place, the choice that clears the field, or its options' dialog. */
type OptionRow =
  | { readonly kind: 'option'; readonly place: number }
  | { readonly kind: 'clear' }
  | { readonly kind: 'manage' };

/**
 * A select of many options (more than `SEARCHED_PAST`): a field to type in over the options, as the person picker's, which
 * finds an option by the one folding of a project's names (`savedViewNameKey`: `ist` finds "İstanbul"). The arrows walk the
 * rows, Enter takes one, Escape and Tab end it as the menu's do; Clear choice is last while nothing is typed.
 */
const SearchedSelectEditor = ({
  field,
  value,
  label,
  onChoose,
  onEnd,
}: FieldEditorProps & {
  readonly field: Extract<ProjectField, { readonly options: unknown }>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const menuCard = useWorkMenuContentClasses();
  const listId = useId();
  const [typed, setTyped] = useState('');
  const [active, setActive] = useState(0);
  const management = useFieldManagement();
  const manages = management?.canManage === true;
  const ended = useRef<EditEnd>('away');
  const over = useRef(false);
  const rows = useMemo((): readonly OptionRow[] => {
    const key = savedViewNameKey(typed.trim());
    const found = field.options.flatMap((option, place): OptionRow[] =>
      key === '' || savedViewNameKey(option.name).includes(key) ? [{ kind: 'option', place }] : [],
    );
    if (key !== '') return found;
    return [
      ...found,
      ...(value === undefined ? [] : [{ kind: 'clear' } as const]),
      ...(manages ? [{ kind: 'manage' } as const] : []),
    ];
  }, [field.options, typed, value, manages]);
  const shown = Math.min(active, Math.max(rows.length - 1, 0));
  const rowId = (at: number): string => `${listId}-${String(at)}`;
  // The List's end of it in a transition, as the menu's (D-369): the value chosen is drawn first.
  const end = (): void => {
    if (over.current) return;
    over.current = true;
    const how = ended.current;
    startTransition(() => {
      onEnd(how);
    });
  };
  const take = (row: OptionRow): void => {
    if (row.kind === 'manage') {
      // The dialog takes the focus: the List leaves it where it goes.
      ended.current = 'away';
      end();
      management?.editField(field);
      return;
    }
    ended.current = 'enter';
    const place = row.kind === 'clear' ? null : row.place;
    if (place !== (value ?? null))
      onChoose(place === null ? null : (field.options[place]?.id ?? null));
    end();
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const last = rows.length - 1;
    if (event.key === 'ArrowDown') setActive(shown >= last ? 0 : shown + 1);
    else if (event.key === 'ArrowUp') setActive(shown <= 0 ? last : shown - 1);
    else if (event.key === 'Enter') {
      const row = rows[shown];
      if (row !== undefined) take(row);
    } else if (event.key === 'Tab') {
      ended.current = event.shiftKey ? 'shift-tab' : 'tab';
      end();
    } else return;
    event.preventDefault();
  };
  useEffect(() => {
    const row = document.getElementById(rowId(shown));
    if (typeof row?.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
  }, [shown]);
  return (
    <Popover.Root
      open
      onOpenChange={(next) => {
        if (!next) end();
      }}
    >
      <Popover.Anchor asChild>{cellAnchor()}</Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          {...{ [CELL_EDITOR]: '' }}
          align="start"
          side="bottom"
          sideOffset={MENU_GAP_PX}
          collisionPadding={MENU_EDGE_PX}
          aria-label={label}
          className={cn(menuCard, 'flex flex-col')}
          onEscapeKeyDown={() => {
            ended.current = 'escape';
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
        >
          <input
            type="text"
            role="combobox"
            aria-label={label}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={rows.length === 0 ? undefined : rowId(shown)}
            placeholder={t('projects.fields.editor.find')}
            value={typed}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setTyped(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            className="mb-1 h-control w-full rounded-md bg-transparent px-3 text-control text-ink outline-none placeholder:text-ink-tertiary"
          />
          <div className="mx-2 mb-1 h-hair bg-table-divider" />
          <ul
            id={listId}
            role="listbox"
            aria-label={label}
            className="m-0 max-h-palette-list list-none overflow-y-auto p-0"
          >
            {rows.map((row, at) => {
              const option = row.kind === 'option' ? field.options[row.place] : undefined;
              const checked = row.kind === 'option' && row.place === value;
              return (
                <li
                  key={option?.id ?? row.kind}
                  id={rowId(at)}
                  role="option"
                  aria-selected={checked}
                  data-highlighted={at === shown ? '' : undefined}
                  onPointerMove={() => {
                    if (at !== shown) setActive(at);
                  }}
                  // The field keeps the focus: a press chooses without taking it.
                  onPointerDown={(event) => {
                    event.preventDefault();
                  }}
                  onClick={() => {
                    take(row);
                  }}
                  className={cn(workMenuItemClasses, 'text-ink')}
                >
                  {option === undefined ? (
                    <WorkGlyph
                      name={row.kind === 'manage' ? 'edit' : 'close'}
                      className="text-ink-tertiary"
                    />
                  ) : (
                    <LabelDot hue={hueOfTone(option.tone)} />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {option?.name ??
                      t(
                        row.kind === 'manage'
                          ? 'projects.fields.editor.options'
                          : 'projects.fields.editor.clear',
                      )}
                  </span>
                  {checked ? <WorkGlyph name="check" className="text-accent-text" /> : null}
                </li>
              );
            })}
          </ul>
          {rows.length === 0 ? (
            <p role="status" className="m-0 px-3 py-2 text-control text-ink-tertiary">
              {t('projects.picker.none')}
            </p>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

/** The card under a typed field's cell (the Estimate's, D-448): its name, the field, its keys or why it cannot be saved. */
const TypedEditor = ({
  field,
  value,
  label,
  onChoose,
  onEnd,
  onDropped,
}: FieldEditorProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const fieldId = useId();
  const labelId = useId();
  const hintId = useId();
  const countId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [original] = useState(() =>
    value === undefined
      ? ''
      : typeof value === 'number'
        ? typedNumber(value, locale)
        : typeof value === 'string'
          ? value
          : '',
  );
  const [typed, setTyped] = useState(original);
  const [tried, setTried] = useState(false);
  const settled = useRef(false);
  const read = readTyped(field, typed, locale);
  const reason = tried && read.kind === 'invalid' ? problemWords(t, read.why) : null;
  const held = inputOf(field, value);

  const save = (): void => {
    if (read.kind === 'value' && read.value !== held) onChoose(read.value);
  };
  const finish = (how: EditEnd): void => {
    if (settled.current) return;
    if (how === 'escape' || how === 'away' || typed === original) {
      settled.current = true;
      onEnd(how);
      return;
    }
    if (read.kind === 'invalid') {
      setTried(true);
      return;
    }
    settled.current = true;
    save();
    onEnd(how);
  };
  /** Left without a key (the focus taken by the palette or another screen): saved where it may be, else said. */
  const leave = (): void => {
    if (settled.current || typed === original) return;
    settled.current = true;
    if (read.kind === 'invalid') onDropped?.();
    else save();
  };
  useExitOnUnmount(leave);

  const suffix =
    field.kind !== 'number'
      ? null
      : field.number.style === 'percent'
        ? '%'
        : field.number.style === 'currency'
          ? field.number.currency
          : null;
  const end = atEnd(field);
  const counted = field.kind === 'text' && reason === null;
  return (
    <Popover.Root open>
      <Popover.Anchor className="pointer-events-none absolute inset-0" />
      <Popover.Portal>
        <Popover.Content
          {...{ [CELL_EDITOR]: '' }}
          {...keepPress}
          aria-labelledby={labelId}
          side="bottom"
          align={end ? 'end' : 'start'}
          sideOffset={CARD_GAP_PX}
          collisionPadding={CARD_EDGE_PX}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus({ preventScroll: true });
            input.current?.select();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          // Escape is the field's key below; a press outside cancels, as a menu's does (D-448).
          onEscapeKeyDown={(event) => {
            event.preventDefault();
          }}
          onPointerDownOutside={() => {
            finish('away');
          }}
          onFocusOutside={() => {
            if (settled.current) return;
            leave();
            settled.current = true;
            onEnd('away');
          }}
          onKeyDown={(event) => {
            const how = endOf(event);
            if (how !== null) {
              event.preventDefault();
              event.stopPropagation();
              finish(how);
              return;
            }
            if (!leftToPage(event)) event.stopPropagation();
          }}
          className={cn(workMenuContentClasses, 'flex w-tip flex-col gap-1-5 p-2')}
        >
          {/* The count stands beside the name, not among the key hints: in Turkish they leave it no room (#2245). */}
          <span className="flex items-end gap-3 px-0-5 text-meta text-ink-tertiary">
            <label id={labelId} htmlFor={fieldId} className="min-w-0 wrap-break-word">
              {label}
            </label>
            {counted ? (
              <span
                id={countId}
                className="ml-auto tabular-nums"
              >{`${String(characters(typed.trim()))}/${String(FIELD_TEXT_MAX)}`}</span>
            ) : null}
          </span>
          <span className="relative flex items-center">
            <input
              ref={input}
              id={fieldId}
              value={typed}
              autoComplete="off"
              spellCheck={field.kind === 'text'}
              inputMode={
                field.kind === 'number'
                  ? 'decimal'
                  : field.kind === 'email'
                    ? 'email'
                    : field.kind === 'url'
                      ? 'url'
                      : 'text'
              }
              placeholder={
                field.kind === 'url' ? 'https://' : field.kind === 'number' ? '0' : undefined
              }
              aria-describedby={counted ? `${hintId} ${countId}` : hintId}
              aria-invalid={reason === null ? undefined : true}
              onChange={(event) => {
                setTyped(event.target.value);
                setTried(false);
              }}
              className={cn(
                popoverFieldClasses,
                'w-full',
                end && 'text-right tabular-nums',
                suffix !== null && 'pr-12',
              )}
            />
            {suffix === null ? null : (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-2 text-meta text-ink-tertiary"
              >
                {suffix}
              </span>
            )}
          </span>
          {reason === null ? (
            <span
              id={hintId}
              className="flex items-center gap-3 px-0-5 text-meta text-ink-tertiary"
            >
              <KeyHint shortcut="Enter" words={t('projects.fields.editor.save')} />
              <KeyHint shortcut="Esc" words={t('projects.fields.editor.cancel')} />
            </span>
          ) : (
            <Reason id={hintId}>{reason}</Reason>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

/** The editor a field's kind opens over its cell; none for a tick, which is ticked where it is. */
export const FieldEditor = (props: FieldEditorProps): React.JSX.Element | null => {
  const { t } = useI18n();
  const { field, value, label, onChoose, onEnd } = props;
  const editor = ((): React.JSX.Element | null => {
    switch (field.kind) {
      case 'select':
        return field.options.length > SEARCHED_PAST ? (
          <SearchedSelectEditor {...props} field={field} />
        ) : (
          <SelectEditor {...props} field={field} />
        );
      case 'multi_select': {
        const worn = optionsOf(field, value).map((option) => option.id);
        return (
          <LabelPicker
            label={label}
            labels={field.options}
            worn={worn}
            choices={{
              find: t('projects.fields.editor.find'),
              none: t('projects.fields.editor.none'),
              most: FIELD_OPTIONS_MAX,
            }}
            onEnd={(chosen, how) => {
              if (how !== 'escape' && !sameValue(chosen, worn))
                onChoose(chosen.length === 0 ? null : [...chosen]);
              onEnd(how);
            }}
            trigger={cellAnchor()}
          />
        );
      }
      case 'date':
        return (
          <DayPicker
            label={label}
            value={typeof value === 'string' ? value : null}
            today={props.today}
            onChange={(day) => {
              if (day !== (value ?? null)) onChoose(day);
            }}
            trigger={cellAnchor()}
            inCell={{ onEnd }}
          />
        );
      case 'person':
        return (
          <PersonPicker
            label={label}
            members={props.members}
            meId={props.me}
            leadId={props.leadId}
            value={typeof value === 'string' ? value : null}
            people={props.people}
            onChange={(id) => {
              if (id !== (value ?? null)) onChoose(id);
            }}
            trigger={cellAnchor()}
            inCell={{ onEnd }}
          />
        );
      case 'checkbox':
        return null;
      case 'number':
      case 'text':
      case 'url':
      case 'email':
        return <TypedEditor {...props} />;
    }
  })();
  return editor === null ? null : <EditorScope>{editor}</EditorScope>;
};
