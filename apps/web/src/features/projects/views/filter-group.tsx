/**
 * A group of the filter card (D-542): a line for each condition — what it is on, what it asks, its Remove — and Add condition, whose
 * menu offers what the group holds no condition on yet. A condition added, or turned to something else, opens on its values.
 */
import * as Popover from '@radix-ui/react-popover';
import { useId, useRef } from 'react';
import type { ItemClauses } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { fieldColumnOf } from '../fields/field-text';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  WorkMenu,
  WorkMenuGroup,
  WorkMenuItem,
  WorkMenuSeparator,
  workMenuContentClasses,
} from '../parts/work-menu';
import {
  askedWords,
  factsOffered,
  lookOf,
  questionOf,
  type FilterChoices,
  type Saying,
} from './filter-choices';
import type { ClauseKey, Condition, ConditionGroup } from './filter-draft';
import { FilterValues } from './filter-values';

/** What a condition is on, and what it asks: a control with a control's edge, as high as the rest of the card's (approved picture). */
const partClasses =
  'press inline-flex h-control min-w-0 cursor-pointer items-center gap-2 rounded-md border-hairline border-button-edge bg-table-surface px-3 text-left text-control text-ink hover:border-button-edge-hover hover:bg-button-secondary-hover active:bg-button-press aria-expanded:border-button-edge-hover aria-expanded:bg-button-press max-phone:h-touch';

/** How many of a condition's values are named before "+n". */
const NAMED = 2;

/** What a condition may be on, as a menu under `trigger`: the item's facts, then the project's fields. */
export const OnMenu = ({
  trigger,
  label,
  taken,
  choices,
  onPick,
}: {
  readonly trigger: React.ReactElement;
  readonly label: string;
  /** What the group's conditions are on already: a group holds one on each. */
  readonly taken: ReadonlySet<ClauseKey>;
  readonly choices: FilterChoices;
  readonly onPick: (on: ClauseKey) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  // Done once the menu has gone, so the focus goes into the values that open then.
  const picked = useRef<ClauseKey | null>(null);
  const item = (on: ClauseKey): React.JSX.Element | null => {
    const look = lookOf(on, choices, t);
    return look === null || taken.has(on) ? null : (
      <WorkMenuItem
        key={on}
        glyph={look.glyph}
        onSelect={() => {
          picked.current = on;
        }}
      >
        {look.name}
      </WorkMenuItem>
    );
  };
  const fields = choices.fields.map(fieldColumnOf).filter((on) => !taken.has(on));
  return (
    <WorkMenu
      label={label}
      trigger={trigger}
      onCloseAutoFocus={(event) => {
        const on = picked.current;
        if (on === null) return;
        picked.current = null;
        event.preventDefault();
        onPick(on);
      }}
    >
      {factsOffered(choices).map(item)}
      {fields.length === 0 ? null : (
        <>
          <WorkMenuSeparator />
          <WorkMenuGroup label={t('projects.fieldViews.heading')}>{fields.map(item)}</WorkMenuGroup>
        </>
      )}
    </WorkMenu>
  );
};

/** A condition's values in its button: the first two by name, then how many more; or that one is to be chosen. */
const ValueButton = ({
  condition,
  field,
  words,
  ...trigger
}: React.ComponentProps<'button'> & {
  readonly condition: number;
  readonly field: string;
  readonly words: readonly string[];
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const allId = useId();
  const named = words.length === 0 ? t('projects.filter.choose') : words.slice(0, NAMED).join(', ');
  // Its name holds what it shows, the count too, so that who speaks to it says what they read (WCAG 2.5.3).
  const more = words.length > NAMED ? ` +${format.number(words.length - NAMED)}` : '';
  return (
    <button
      type="button"
      {...trigger}
      data-filter-value={condition}
      aria-label={t('projects.filter.asks', { field, value: named + more })}
      {...(more === '' ? {} : { 'aria-describedby': allId })}
      className={cn(partClasses, 'flex-1 max-phone:flex-3')}
    >
      <span className={cn('min-w-0 flex-1 truncate', words.length === 0 && 'text-ink-tertiary')}>
        {named}
      </span>
      {more === '' ? null : (
        <>
          <span className="shrink-0 text-ink-tertiary tabular-nums">{more}</span>
          {/* The count says how many are left out here: who listens hears them all after the name. */}
          <span id={allId} hidden>
            {format.list(words)}
          </span>
        </>
      )}
      <WorkGlyph name="chevron" className="text-ink-tertiary" />
    </button>
  );
};

/** What a group's lines do; `open` is the condition whose values are open. */
export interface GroupActs {
  readonly open: number | null;
  readonly onOpen: (condition: number | null) => void;
  readonly onAsk: (condition: number, asks: ItemClauses) => void;
  readonly onTurn: (condition: number, on: ClauseKey) => void;
  readonly onRemove: (condition: number) => void;
  readonly onAdd: (on: ClauseKey) => void;
}

const ConditionLine = ({
  condition: { id, on, asks },
  first,
  taken,
  choices,
  saying,
  acts,
}: {
  readonly condition: Condition;
  readonly first: boolean;
  readonly taken: ReadonlySet<ClauseKey>;
  readonly choices: FilterChoices;
  readonly saying: Saying;
  readonly acts: GroupActs;
}): React.JSX.Element | null => {
  const { t } = saying;
  const look = lookOf(on, choices, t);
  const question = questionOf(on, asks, choices, saying);
  if (look === null || question === null) return null;
  const words = askedWords(question, saying);
  return (
    <div className="flex items-center gap-2">
      <span className="w-6 shrink-0 text-fine-loose text-ink-tertiary max-phone:hidden">
        {first ? '' : t('projects.filter.and')}
      </span>
      <OnMenu
        label={t('projects.filter.conditions')}
        taken={taken}
        choices={choices}
        onPick={(next) => {
          acts.onTurn(id, next);
        }}
        trigger={
          <button
            type="button"
            aria-label={t('projects.filter.conditionOn', { field: look.name })}
            className={cn(partClasses, 'phone:w-list-who phone:shrink-0 max-phone:flex-2')}
          >
            <WorkGlyph name={look.glyph} className="text-ink-tertiary" />
            <span className="min-w-0 flex-1 truncate">{look.name}</span>
          </button>
        }
      />
      <Popover.Root
        open={acts.open === id}
        onOpenChange={(open) => {
          acts.onOpen(open ? id : null);
        }}
      >
        <Popover.Trigger asChild>
          <ValueButton condition={id} field={look.name} words={words} />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={4}
            collisionPadding={8}
            aria-label={look.name}
            onKeyDown={walkRows}
            className={cn(
              workMenuContentClasses,
              'flex max-h-popover-room w-filter-panel flex-col',
            )}
          >
            <FilterValues
              question={question}
              onAsk={(next) => {
                acts.onAsk(id, next);
              }}
              onDone={() => {
                acts.onOpen(null);
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <WorkIconButton
        glyph="close"
        size="sm"
        press="centred"
        glyphSize="sm"
        data-filter-remove={id}
        label={t('projects.filter.removeCondition', { field: look.name })}
        onClick={() => {
          acts.onRemove(id);
        }}
      />
    </div>
  );
};

/** ↑ and ↓ walk a list's rows and wrap, as a menu's do; ↓ in its field goes to the first of them. */
const walkRows = (event: React.KeyboardEvent<HTMLElement>): void => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-filter-choice]')];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const down = event.key === 'ArrowDown';
  if (at === -1 && !(down && document.activeElement?.matches('[data-filter-find]') === true))
    return;
  event.preventDefault();
  rows[(at + (down ? 1 : rows.length - 1)) % rows.length]?.focus();
};

/** A group of conditions that hold together, and Add condition while there is one it does not hold yet. */
export const GroupBox = ({
  group,
  name,
  named = false,
  choices,
  saying,
  acts,
}: {
  readonly group: ConditionGroup;
  readonly name: string;
  /** Whether the name is drawn over the conditions: the group that holds in every one, which nothing else tells apart. */
  readonly named?: boolean;
  readonly choices: FilterChoices;
  readonly saying: Saying;
  readonly acts: GroupActs;
}): React.JSX.Element => {
  const { t } = saying;
  const taken = new Set(group.conditions.map(({ on }) => on));
  const left = factsOffered(choices).length + choices.fields.length > taken.size;
  return (
    <div
      role="group"
      aria-label={name}
      data-filter-group=""
      className="flex flex-col gap-2 rounded-popover border-hairline border-table-divider bg-surface-well p-2 max-phone:pr-0 max-phone:pb-0"
    >
      {named ? (
        <span aria-hidden="true" className="text-pill-small text-ink-secondary phone:pl-8">
          {name}
        </span>
      ) : null}
      {group.conditions.map((condition, at) => (
        <ConditionLine
          key={condition.id}
          condition={condition}
          first={at === 0}
          taken={taken}
          choices={choices}
          saying={saying}
          acts={acts}
        />
      ))}
      {left ? (
        <div className={cn('flex', group.conditions.length > 0 && 'max-phone:-mt-2 phone:pl-6')}>
          <OnMenu
            label={t('projects.filter.addCondition')}
            taken={taken}
            choices={choices}
            onPick={acts.onAdd}
            trigger={
              <WorkButton
                tier="ghost"
                height="small"
                phone="touch"
                press="grown"
                glyph="plus"
                data-filter-add={group.id}
              >
                {t('projects.filter.addCondition')}
              </WorkButton>
            }
          />
        </div>
      ) : null}
    </div>
  );
};
