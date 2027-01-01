/**
 * Whom an item is given to (G0 M6): the menu's card with a field to type in, so a team of fifty is found by a few letters as
 * a team of five is. Everything the comment's `@` finds it finds (`person-match.ts`: `ış`, `IŞ` and `is` are all Işıl).
 *
 * - **In order**: the person themself first, then everyone by name in the reader's language; the project's lead is marked.
 * - **Only who can be given work**: a guest only reads projects (design §6.7) and a former member is gone, so neither is a
 *   choice. One already holding the item is still shown, checked, so the field says who it is and No one clears it.
 * - **Keys**: the field holds the focus; the arrows walk the choices (`active-option.ts`), Enter takes one, Escape closes back
 *   to the trigger. A combobox over a listbox, the active choice named by `aria-activedescendant`.
 */
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { User, WorkspaceMember } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { compareText } from '../../../lib/collation';
import { cn } from '../../../ui/cn';
import { pointerMoved } from '../../../ui/pointer-moved';
import { peopleMatching } from '../person-match';
import { CELL_EDITOR } from '../../../ui/grid-focus';
import type { EditEnd } from '../views/cell-edit';
import { useActiveOption } from '../../../ui/active-option';
import { Face } from './face';
import { useAsked } from './use-asked';
import { WorkGlyph } from './work-glyph';
import { useWorkMenuContentClasses, workMenuItemClasses, workMenuSearchClasses } from './work-menu';

/** The people an item may be given to: current members who are not guests, the person themself first, then by name. */
export const assignableMembers = (
  members: readonly WorkspaceMember[],
  meId: string,
): readonly WorkspaceMember[] =>
  members
    .filter((member) => member.accessKind !== 'guest')
    .sort((a, b) =>
      a.user.id === meId
        ? -1
        : b.user.id === meId
          ? 1
          : compareText(a.user.displayName, b.user.displayName),
    );

/** One row of the list: No one, the person holding it who is not a choice, a member, or Assign to me (a List cell's first). */
type Choice =
  | { readonly kind: 'nobody' }
  | { readonly kind: 'holder'; readonly user: User; readonly guest: boolean }
  | { readonly kind: 'member'; readonly user: User }
  | { readonly kind: 'me'; readonly user: User };

/**
 * The list as a List cell's picker orders it (spec §7): Assign to me first, everyone else by name, the one holding it who is no
 * longer a choice (a former member), and Nobody last. A search lists only who it finds, the person themself among them.
 */
const cellChoicesOf = (
  assignable: readonly WorkspaceMember[],
  meId: string,
  holder: Choice | null,
): readonly Choice[] => {
  const me = assignable.find((member) => member.user.id === meId);
  return [
    ...(me === undefined ? [] : [{ kind: 'me', user: me.user } as const]),
    ...assignable
      .filter((member) => member.user.id !== meId)
      .map((member) => ({ kind: 'member', user: member.user }) as const),
    ...(holder === null ? [] : [holder]),
    { kind: 'nobody' } as const,
  ];
};

/** Whether a choice is who holds the item now; `null` is no one. */
const holds = (choice: Choice, value: string | null): boolean =>
  choice.kind === 'nobody' ? value === null : choice.user.id === value;

interface PersonPickerProps {
  /** What is chosen: the menu's name and the field's. */
  readonly label: string;
  readonly trigger: React.ReactElement;
  readonly members: readonly WorkspaceMember[];
  readonly meId: string;
  readonly leadId: string | null;
  /** Who holds it now; null is no one. */
  readonly value: string | null;
  /** Everyone the screen can name, so one holding it who is no longer a choice is still named. */
  readonly people: readonly User[];
  /** When the picker was asked for from elsewhere (the assignee's key, D-531): it opens then, once each time. */
  readonly asked?: number | undefined;
  /** The list opened: who holds it then is what a choice is made against. */
  readonly onOpen?: () => void;
  /** The list is closed, after any choice. */
  readonly onClose?: () => void;
  readonly onChange: (userId: string | null) => void;
  /**
   * Opened as a List cell's editor (D-448, spec §7): open as it is drawn, at `trigger` (an anchor over the cell), its list in
   * the cell's order (`cellChoicesOf`); Tab ends it as Escape does, and how it ended is told: the List puts the focus back on
   * the cell, not on `trigger`.
   */
  readonly inCell?: { readonly onEnd: (how: EditEnd) => void };
}

export const PersonPicker = ({
  label,
  trigger,
  members,
  meId,
  leadId,
  value,
  people,
  asked,
  onOpen,
  onClose,
  onChange,
  inCell,
}: PersonPickerProps): React.JSX.Element => {
  const { t } = useI18n();
  const menuCard = useWorkMenuContentClasses();
  const listId = useId();
  const [open, setOpen] = useState(inCell !== undefined);
  const [typed, setTyped] = useState('');
  // How a cell's picker ended, told once it has closed: a press outside unless a key or a choice said otherwise.
  const ended = useRef<EditEnd>('away');
  const inCellNow = useRef(inCell);
  inCellNow.current = inCell;

  // Worked out only while the list is open: sorting every member by name is the costliest part of drawing a closed picker,
  // which a panel and the New item dialog draw on every opening.
  const choices = useMemo((): readonly Choice[] => {
    if (!open) return [];
    const assignable = assignableMembers(members, meId);
    const query = typed.trim();
    const found = query === '' ? assignable : peopleMatching(assignable, query, (m) => m.user);
    const listed: Choice[] = found.map((member) => ({ kind: 'member', user: member.user }));
    const holderIsChoice = value === null || assignable.some((m) => m.user.id === value);
    if (query !== '') return listed;
    const holderPerson = holderIsChoice ? undefined : people.find((person) => person.id === value);
    const holder: Choice | null =
      holderPerson === undefined
        ? null
        : {
            kind: 'holder',
            user: holderPerson,
            guest: members.some((m) => m.user.id === value && m.accessKind === 'guest'),
          };
    if (inCellNow.current !== undefined) return cellChoicesOf(assignable, meId, holder);
    return [{ kind: 'nobody' }, ...(holder === null ? [] : [holder]), ...listed];
  }, [open, members, meId, typed, value, people]);
  const optionId = (at: number): string => `${listId}-${String(at)}`;
  const { active, activeId, setActive, watchField, walk } = useActiveOption({
    count: choices.length,
    idOf: optionId,
    keyOf: (at) => {
      const choice = choices[at];
      return choice === undefined || choice.kind === 'nobody' ? 'nobody' : choice.user.id;
    },
    drawn: open,
  });

  const close = (): void => {
    setOpen(false);
  };
  const take = (choice: Choice): void => {
    ended.current = 'enter';
    if (choice.kind !== 'holder') onChange(choice.kind === 'nobody' ? null : choice.user.id);
    close();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (walk(event)) return;
    if (event.key === 'Enter') {
      const choice = choices[active];
      if (choice !== undefined) take(choice);
    } else if (event.key === 'Tab' && inCell !== undefined) {
      // A cell's picker has one place for the focus: Tab leaves it, to the cell the List walks to next (spec §5).
      ended.current = event.shiftKey ? 'shift-tab' : 'tab';
      close();
    } else return;
    event.preventDefault();
  };
  const change = (next: boolean): void => {
    if (next) onOpen?.();
    setOpen(next);
    setTyped('');
    setActive(0);
  };
  useAsked(asked, true, () => {
    change(true);
  });
  // A choice closes the list after it makes its change: told once that is done.
  useEffect(() => {
    if (open) return;
    onClose?.();
    inCellNow.current?.onEnd(ended.current);
  }, [open]);

  return (
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          side="bottom"
          sideOffset={4}
          collisionPadding={8}
          aria-label={label}
          className={cn(menuCard, 'flex flex-col')}
          {...(inCell === undefined
            ? {}
            : {
                [CELL_EDITOR]: '',
                onEscapeKeyDown: (): void => {
                  ended.current = 'escape';
                },
                // The List puts the focus back on the cell (or where the person pressed), never on the anchor.
                onCloseAutoFocus: (event: Event): void => {
                  event.preventDefault();
                },
              })}
        >
          <input
            ref={watchField}
            type="text"
            role="combobox"
            aria-label={label}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder={t('projects.picker.find')}
            value={typed}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setTyped(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            className={workMenuSearchClasses}
          />
          <div className="mx-2 mb-1 h-hair bg-table-divider" />
          <ul
            id={listId}
            role="listbox"
            aria-label={label}
            className="m-0 max-h-palette-list list-none overflow-y-auto p-0"
          >
            {choices.map((choice, at) => {
              const checked = holds(choice, value);
              return (
                <li
                  key={choice.kind === 'nobody' ? 'nobody' : `${choice.kind}-${choice.user.id}`}
                  id={optionId(at)}
                  role="option"
                  aria-selected={checked}
                  aria-disabled={choice.kind === 'holder' ? true : undefined}
                  data-highlighted={at === active ? '' : undefined}
                  onPointerMove={(event) => {
                    if (at !== active && pointerMoved(event)) setActive(at);
                  }}
                  // The field keeps the focus: a press chooses without taking it.
                  onPointerDown={(event) => {
                    event.preventDefault();
                  }}
                  onClick={() => {
                    take(choice);
                  }}
                  className={cn(
                    workMenuItemClasses,
                    'text-ink',
                    choice.kind === 'holder' && 'cursor-default',
                  )}
                >
                  {choice.kind === 'me' ? (
                    <WorkGlyph name="user" className="text-ink-tertiary" />
                  ) : choice.kind === 'nobody' ? (
                    // Last in a cell's list, under Assign to me's glyph: its words in the names' column, no second glyph.
                    inCell === undefined ? (
                      <WorkGlyph name="user" className="text-ink-tertiary" />
                    ) : (
                      <WorkGlyph name="user" className="invisible" />
                    )
                  ) : (
                    <Face
                      name={choice.user.displayName}
                      username={choice.user.username}
                      size="sm"
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {choice.kind === 'nobody'
                      ? t('projects.items.nobody')
                      : choice.kind === 'me'
                        ? t('projects.list.assignMe')
                        : choice.user.displayName}
                    {(choice.kind === 'member' || choice.kind === 'holder') &&
                    choice.user.id === meId ? (
                      <span className="text-ink-tertiary"> {t('sidebar.you')}</span>
                    ) : null}
                  </span>
                  {choice.kind === 'holder' ? (
                    <span className="shrink-0 text-pill-small text-ink-tertiary">
                      {t(choice.guest ? 'projects.picker.guest' : 'projects.picker.former')}
                    </span>
                  ) : choice.kind === 'member' && choice.user.id === leadId ? (
                    <span className="shrink-0 text-pill-small text-ink-tertiary">
                      {t('projects.picker.lead')}
                    </span>
                  ) : null}
                  {checked ? <WorkGlyph name="check" className="text-accent-text" /> : null}
                </li>
              );
            })}
          </ul>
          {choices.length === 0 ? (
            <p role="status" className="m-0 px-3 py-2 text-control text-ink-tertiary">
              {t('projects.picker.none')}
            </p>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
