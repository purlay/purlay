/**
 * The people a new conversation is picked from (D-127): a listbox under the search field, which keeps the focus over it as
 * the app's other pickers do (`active-option.ts`): the arrows walk the people, Enter takes one. Typing makes the first match
 * the one Enter takes; with nothing typed no one is active until an arrow or the pointer says so.
 */
import { useId, useState } from 'react';
import type { Profile, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useActiveOption } from '../../../ui/active-option';
import { Avatar } from '../../../ui/avatar';
import { CheckMark } from '../../../ui/checkbox';
import { cn } from '../../../ui/cn';
import { pointerMoved } from '../../../ui/pointer-moved';
import { useMinute, useTimeAt } from '../profile/local-time';

interface PeopleWalk {
  readonly listId: string;
  /** The row the keys or the pointer stand on, if any. */
  readonly highlighted: number | null;
  readonly point: (at: number) => void;
  /** Lets go of the row walked to. */
  readonly restart: () => void;
  /** What makes the search field the list’s combobox. */
  readonly field: React.ComponentPropsWithRef<'input'>;
}

const optionId = (listId: string, at: number): string => `${listId}-${String(at)}`;

export const usePeopleWalk = ({
  people,
  listed,
  drawn,
  typed,
  take,
}: {
  readonly people: readonly User[];
  /** Whether the list is drawn: not while the people load, failed, or none match. */
  readonly listed: boolean;
  readonly drawn: boolean;
  /** Whether words are in the search field. */
  readonly typed: boolean;
  /** Enter on somebody, `walked` to or only found by the words; answers whether it emptied the search. */
  readonly take: (id: string, walked: boolean) => boolean;
}): PeopleWalk => {
  const listId = useId();
  // Whether the arrows or the pointer have chosen a row: until then an empty search has no active one.
  const [walked, setWalked] = useState(false);
  const { active, activeId, setActive, watchField, walk } = useActiveOption({
    count: people.length,
    idOf: (at) => optionId(listId, at),
    keyOf: (at) => people[at]?.id ?? '',
    drawn: drawn && listed,
  });
  const pointing = walked || typed;

  const restart = (): void => {
    setWalked(false);
    setActive(0);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (walk(event)) {
      // A composition's own keys are left to it.
      if (!event.defaultPrevented) return;
      // The first arrow down of an empty search stands on the first row, not past it.
      if (!pointing && event.key === 'ArrowDown') setActive(0);
      setWalked(true);
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const person = people[active];
    if (pointing && person !== undefined && take(person.id, walked)) setWalked(false);
  };

  return {
    listId,
    highlighted: pointing ? active : null,
    point: (at: number): void => {
      setWalked(true);
      if (at !== active) setActive(at);
    },
    restart,
    field: {
      ref: watchField,
      role: 'combobox',
      'aria-expanded': listed,
      'aria-controls': listed ? listId : undefined,
      'aria-autocomplete': 'list',
      'aria-activedescendant': pointing && listed ? activeId : undefined,
      onKeyDown,
    },
  };
};

/** What somebody does and the time it is where they are, under their name where people are picked (D-131). */
const PersonDetail = ({
  profile,
  now,
}: {
  readonly profile: Profile | undefined;
  readonly now: number;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const time = useTimeAt(profile, now);
  const parts = [
    profile?.title ?? null,
    time === null ? null : t('profile.localTime', { time }),
  ].filter((part) => part !== null);
  if (parts.length === 0) return null;
  return <span className="truncate text-caption text-ink-muted">{parts.join(' · ')}</span>;
};

export const PeopleChoices = ({
  id,
  people,
  profiles,
  picked,
  full,
  highlighted,
  onPoint,
  onToggle,
}: {
  readonly id: string;
  readonly people: readonly User[];
  readonly profiles: ReadonlyMap<string, Profile>;
  readonly picked: readonly string[];
  /** As many are picked as a conversation holds. */
  readonly full: boolean;
  readonly highlighted: number | null;
  readonly onPoint: (at: number) => void;
  readonly onToggle: (id: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  // One clock for every row's time, not a timer each.
  const now = useMinute();
  return (
    <ul
      id={id}
      role="listbox"
      aria-label={t('sidebar.people')}
      aria-multiselectable="true"
      className="max-h-palette-list overflow-y-auto rounded-row border-hairline border-border-subtle"
    >
      {people.map((person, at) => {
        const chosen = picked.includes(person.id);
        const off = !chosen && full;
        return (
          // The whole row is the choice, as a list of people is picked from (D-127).
          <li
            key={person.id}
            id={optionId(id, at)}
            role="option"
            aria-selected={chosen}
            aria-disabled={off || undefined}
            data-highlighted={at === highlighted ? '' : undefined}
            onPointerMove={(event) => {
              if (pointerMoved(event)) onPoint(at);
            }}
            // The field keeps the focus: a press chooses without taking it.
            onPointerDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              if (!off) onToggle(person.id);
            }}
            className={cn(
              'chosen-forced reached-forced group/person flex w-full items-center gap-3 border-border-subtle px-3 py-2 text-left transition-colors duration-hover ease-standard not-first:border-t-hairline data-highlighted:bg-surface-well',
              chosen && 'bg-accent-subtle',
              off ? 'cursor-not-allowed' : 'cursor-pointer',
            )}
          >
            <Avatar name={person.displayName} username={person.username} size="md" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-label text-ink group-aria-disabled/person:text-ink-muted">
                {person.displayName}
                <span className="font-normal text-ink-muted">{` @${person.username}`}</span>
              </span>
              <PersonDetail profile={profiles.get(person.id)} now={now} />
            </span>
            <CheckMark checked={chosen} disabled={full} />
          </li>
        );
      })}
    </ul>
  );
};
