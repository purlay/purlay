/**
 * Where an item goes (G0c, after UX-H4, PM-6, PM-7, CO-P7): the menu's card with a field to type in, over the places in the
 * plan's order (`placesInPlanOrder`): first the way out of every stage (No stage, or the top of a project without stages), then
 * what is in no stage, then each stage with what is under it. Typing finds a place by its words or its key, Turkish i's and
 * marks alike, so a project of three hundred items is a few letters away as one of ten is.
 *
 * The keys are the assignee picker's (`active-option.ts`): the field holds the focus, the arrows walk the choices, Enter takes
 * one, Escape closes. It opens from its own trigger (the panel's Stage), or, held open from outside, beside an anchor (More's
 * Move under…, whose menu has closed by then).
 */
import * as Popover from '@radix-ui/react-popover';
import { useId, useMemo, useRef, useState } from 'react';
import { itemKeyOf } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { pointerMoved } from '../../../ui/pointer-moved';
import type { Place } from '../project-work';
import { useActiveOption } from './active-option';
import { WorkGlyph } from './work-glyph';
import { useWorkMenuContentClasses, workMenuItemClasses, workMenuSearchClasses } from './work-menu';

/** How far a place is set in, by its level: a top place's 10, then 24 and 36. */
const INDENT: Readonly<Record<Place['level'], string>> = { 1: '', 2: 'pl-6', 3: 'pl-9' };

/** Words as a search compares them: no case, no marks, Turkish dotless and dotted i alike. */
const fold = (words: string): string =>
  words.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');

type Choice = { readonly kind: 'out' } | { readonly kind: 'place'; readonly place: Place };

interface PlaceChoicesProps {
  /** What is chosen: the card's name and the field's. */
  readonly label: string;
  readonly projectKey: string;
  readonly places: readonly Place[];
  /** The choice that takes the item out of every place: No stage, or the top of the project; `null` where an item must be chosen. */
  readonly outLabel: string | null;
  /** Where the item is now; null at the top. */
  readonly value: string | null;
}

/** What stands in the card. Its own component, drawn while the card is: a closed picker works nothing out, and a list holds many. */
const PlaceChoices = ({
  label,
  projectKey,
  places,
  outLabel,
  value,
  onTake,
}: PlaceChoicesProps & {
  readonly onTake: (parentId: string | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const listId = useId();
  const [typed, setTyped] = useState('');

  const choices = useMemo((): readonly Choice[] => {
    const query = fold(typed.trim());
    const all: Choice[] = places.map((place) => ({ kind: 'place', place }));
    if (query === '') return outLabel === null ? all : [{ kind: 'out' }, ...all];
    return [
      ...(outLabel !== null && fold(outLabel).includes(query) ? [{ kind: 'out' } as const] : []),
      ...all.filter(
        (choice) =>
          choice.kind === 'place' &&
          (fold(choice.place.item.title).includes(query) ||
            fold(itemKeyOf(projectKey, choice.place.item.number)).startsWith(query)),
      ),
    ];
  }, [places, typed, outLabel, projectKey]);
  const optionId = (at: number): string => `${listId}-${String(at)}`;
  const { active, activeId, setActive, watchField, walk } = useActiveOption({
    count: choices.length,
    idOf: optionId,
    keyOf: (at) => {
      const choice = choices[at];
      return choice?.kind === 'place' ? choice.place.item.id : 'out';
    },
  });

  const take = (choice: Choice): void => {
    onTake(choice.kind === 'out' ? null : choice.place.item.id);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (walk(event) || event.key !== 'Enter') return;
    event.preventDefault();
    const choice = choices[active];
    if (choice !== undefined) take(choice);
  };

  const checkedOf = (choice: Choice): boolean =>
    choice.kind === 'out' ? value === null : choice.place.item.id === value;

  return (
    <>
      <input
        ref={watchField}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded="true"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        placeholder={t(outLabel === null ? 'projects.place.findItem' : 'projects.place.find')}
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
          const checked = checkedOf(choice);
          return (
            <li
              key={choice.kind === 'out' ? 'out' : choice.place.item.id}
              id={optionId(at)}
              role="option"
              aria-selected={checked}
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
                choice.kind === 'place' && INDENT[choice.place.level],
                choice.kind === 'place' && choice.place.stage ? 'font-medium text-ink' : 'text-ink',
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
    </>
  );
};

export const PlacePicker = ({
  onChange,
  trigger,
  open: held,
  onOpenChange,
  onClosed,
  ...choosing
}: PlaceChoicesProps & {
  readonly onChange: (parentId: string | null) => void;
  /** The button that opens it, or, with `open` given, the element it opens beside. */
  readonly trigger: React.ReactElement;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** Where the focus goes once it has closed, held open beside an anchor with no button of its own (a context menu's). */
  readonly onClosed?: () => void;
}): React.JSX.Element => {
  const menuCard = useWorkMenuContentClasses();
  const anchor = useRef<HTMLSpanElement>(null);
  const [own, setOwn] = useState(false);
  const open = held ?? own;

  const setOpen = (next: boolean): void => {
    setOwn(next);
    onOpenChange?.(next);
  };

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
          aria-label={choosing.label}
          // No wider than the menu beside it: a long title is cut with its mark, not carried off a phone's screen.
          className={cn(menuCard, 'flex max-w-tip flex-col')}
          onCloseAutoFocus={(event) => {
            if (held === undefined) return;
            event.preventDefault();
            const button = anchor.current?.querySelector<HTMLElement>('button');
            if (button == null) onClosed?.();
            else button.focus();
          }}
        >
          <PlaceChoices
            {...choosing}
            onTake={(parentId) => {
              onChange(parentId);
              setOpen(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
