/**
 * Where an item goes (G0c, after UX-H4, PM-6, PM-7, CO-P7): the menu's card with a field to type in, over the places in the
 * plan's order (`placesInPlanOrder`): first the way out of every stage (No stage, or the top of a project without stages), then
 * what is in no stage, then each stage with what is under it. Typing finds a place by its words or its key, Turkish i's and
 * marks alike, so a project of three hundred items is a few letters away as one of ten is.
 *
 * The keys are the assignee picker's (`person-picker.tsx`): the field holds the focus, the arrows walk the choices, Enter takes
 * one, Escape closes. It opens from its own trigger (the panel's Stage), or, held open from outside, beside an anchor (More's
 * Move under…, whose menu has closed by then).
 */
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { itemKeyOf } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import type { Place } from '../project-work';
import { WorkGlyph } from './work-glyph';
import { useWorkMenuContentClasses, workMenuItemClasses } from './work-menu';

/** How far a place is set in, by its level: a top place's 10, then 24 and 36. */
const INDENT: Readonly<Record<Place['level'], string>> = { 1: '', 2: 'pl-6', 3: 'pl-9' };

/** Words as a search compares them: no case, no marks, Turkish dotless and dotted i alike. */
const fold = (words: string): string =>
  words.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');

type Choice = { readonly kind: 'out' } | { readonly kind: 'place'; readonly place: Place };

export const PlacePicker = ({
  label,
  projectKey,
  places,
  outLabel,
  value,
  onChange,
  trigger,
  open: held,
  onOpenChange,
  onClosed,
}: {
  /** What is chosen: the card's name and the field's. */
  readonly label: string;
  readonly projectKey: string;
  readonly places: readonly Place[];
  /** The choice that takes the item out of every place: No stage, or the top of the project. */
  readonly outLabel: string;
  /** Where the item is now; null at the top. */
  readonly value: string | null;
  readonly onChange: (parentId: string | null) => void;
  /** The button that opens it, or, with `open` given, the element it opens beside. */
  readonly trigger: React.ReactElement;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** Where the focus goes once it has closed, held open beside an anchor with no button of its own (a context menu's). */
  readonly onClosed?: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const menuCard = useWorkMenuContentClasses();
  const listId = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const [own, setOwn] = useState(false);
  const open = held ?? own;
  const [typed, setTyped] = useState('');
  const [active, setActive] = useState(0);

  const choices = useMemo((): readonly Choice[] => {
    const query = fold(typed.trim());
    const all: Choice[] = places.map((place) => ({ kind: 'place', place }));
    if (query === '') return [{ kind: 'out' }, ...all];
    return [
      ...(fold(outLabel).includes(query) ? [{ kind: 'out' } as const] : []),
      ...all.filter(
        (choice) =>
          choice.kind === 'place' &&
          (fold(choice.place.item.title).includes(query) ||
            fold(itemKeyOf(projectKey, choice.place.item.number)).startsWith(query)),
      ),
    ];
  }, [places, typed, outLabel, projectKey]);

  const setOpen = (next: boolean): void => {
    setOwn(next);
    onOpenChange?.(next);
    setTyped('');
    setActive(0);
  };
  const take = (choice: Choice): void => {
    onChange(choice.kind === 'out' ? null : choice.place.item.id);
    setOpen(false);
  };
  const optionId = (at: number): string => `${listId}-${String(at)}`;
  const shown = Math.min(active, Math.max(choices.length - 1, 0));

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const last = choices.length - 1;
    if (event.key === 'ArrowDown') setActive(shown >= last ? 0 : shown + 1);
    else if (event.key === 'ArrowUp') setActive(shown <= 0 ? last : shown - 1);
    else if (event.key === 'Home') setActive(0);
    else if (event.key === 'End') setActive(last);
    else if (event.key === 'Enter') {
      const choice = choices[shown];
      if (choice !== undefined) take(choice);
    } else return;
    event.preventDefault();
  };
  // The active choice stays in sight as the arrows walk a long list (jsdom draws no layout, so it may lack the call).
  useEffect(() => {
    if (!open) return;
    const option = document.getElementById(optionId(shown));
    if (typeof option?.scrollIntoView === 'function') option.scrollIntoView({ block: 'nearest' });
  }, [open, shown]);

  const checkedOf = (choice: Choice): boolean =>
    choice.kind === 'out' ? value === null : choice.place.item.id === value;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {held === undefined ? (
        <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      ) : (
        // Held open from outside, it has no trigger to give the focus back to: the anchor's own button takes it.
        <Popover.Anchor asChild>
          <span ref={anchor} className="inline-flex">
            {trigger}
          </span>
        </Popover.Anchor>
      )}
      <Popover.Portal>
        <Popover.Content
          align={held === undefined ? 'start' : 'end'}
          side="bottom"
          sideOffset={4}
          collisionPadding={8}
          aria-label={label}
          className={cn(menuCard, 'flex flex-col')}
          onCloseAutoFocus={(event) => {
            if (held === undefined) return;
            event.preventDefault();
            const button = anchor.current?.querySelector<HTMLElement>('button');
            if (button == null) onClosed?.();
            else button.focus();
          }}
        >
          <input
            type="text"
            role="combobox"
            aria-label={label}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={choices.length === 0 ? undefined : optionId(shown)}
            placeholder={t('projects.place.find')}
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
            {choices.map((choice, at) => {
              const checked = checkedOf(choice);
              return (
                <li
                  key={choice.kind === 'out' ? 'out' : choice.place.item.id}
                  id={optionId(at)}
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
                    take(choice);
                  }}
                  className={cn(
                    workMenuItemClasses,
                    choice.kind === 'place' && INDENT[choice.place.level],
                    choice.kind === 'place' && choice.place.stage
                      ? 'font-medium text-ink'
                      : 'text-ink',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {choice.kind === 'out' ? outLabel : choice.place.item.title}
                  </span>
                  {checked ? <WorkGlyph name="check" className="text-accent-text" /> : null}
                </li>
              );
            })}
          </ul>
          {choices.length === 0 ? (
            <p role="status" className="m-0 px-3 py-2 text-control text-ink-tertiary">
              {t('projects.place.none')}
            </p>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
