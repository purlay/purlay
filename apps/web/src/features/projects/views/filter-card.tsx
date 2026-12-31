/**
 * The filter card (D-542, #2285, #2387; the approved pictures of v0.22.0): opened under Filter by More filters…, a line for each
 * condition in groups with "or" between them (`filter-group.tsx`). The conditions of a group all hold; an item passes one group
 * whole. Every change applies at once and is kept in the address (`more-filters.ts`); the foot clears the conditions and says
 * how many items are shown.
 *
 * A group is made with its first condition and goes with its last, so none stands empty but the only one. A view that has "or"
 * groups and conditions beside them (a link's, or a column's Filter by) shows those first, as the group that holds in every one.
 */
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useRef, useState } from 'react';
import { SAVED_VIEW_SETS_MAX, type ItemFilter } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { WorkButton } from '../parts/work-button';
import { CheckMark, workMenuContentClasses } from '../parts/work-menu';
import { useToday } from '../today';
import type { FilterChoices, Saying } from './filter-choices';
import {
  focusAfterRemoving,
  mayAddGroup,
  withAsked,
  withBlocked,
  withCondition,
  withNewGroup,
  withoutConditions,
  withoutCondition,
  type ClauseKey,
  type ConditionGroup,
  type FilterDraft,
  type FocusAfter,
} from './filter-draft';
import { GroupBox, OnMenu, type GroupActs } from './filter-group';
import { useFilterDraft } from './use-filter-draft';

/** What joins two groups, on a line between them. */
const Joint = ({ children }: { readonly children: string }): React.JSX.Element => (
  <div className="flex items-center gap-3 px-2">
    <span aria-hidden="true" className="h-hair flex-1 bg-table-divider" />
    <span className="text-pill-small font-medium text-ink-secondary">{children}</span>
    <span aria-hidden="true" className="h-hair flex-1 bg-table-divider" />
  </div>
);

/** What holds whatever the groups say: the finished hidden, Blocked only. */
const Standing = ({
  checked,
  onToggle,
  note,
  children,
}: {
  readonly checked: boolean;
  readonly onToggle: () => void;
  readonly note: string | null;
  readonly children: string;
}): React.JSX.Element => (
  <button
    type="button"
    role="checkbox"
    data-filter-standing=""
    aria-checked={checked}
    onClick={onToggle}
    className="flex h-small cursor-pointer items-center gap-2 self-start rounded-md pr-2 text-control text-ink-secondary hover:text-ink max-phone:-mt-2 max-phone:h-touch"
  >
    <CheckMark checked={checked} />
    {children}
    {note === null ? null : <span className="text-fine-loose text-ink-tertiary">{note}</span>}
  </button>
);

const selectorOf = (after: FocusAfter): string =>
  after.kind === 'remove'
    ? `[data-filter-remove="${String(after.condition)}"]`
    : `[data-filter-add="${String(after.group)}"]`;

/** What the card's lines and buttons do to the draft, which condition's values are open, and where the focus goes after each. */
const useCardActs = (
  { draft, change }: Pick<ReturnType<typeof useFilterDraft>, 'draft' | 'change'>,
  opened: number | null,
  filter: ItemFilter,
): {
  readonly card: React.RefObject<HTMLDivElement | null>;
  readonly actsIn: (group: ConditionGroup) => GroupActs;
  readonly addGroup: (on: ClauseKey) => void;
  readonly clear: () => void;
} => {
  const [open, setOpen] = useState(opened);
  const card = useRef<HTMLDivElement>(null);
  const focusNext = useRef<FocusAfter | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    card.current?.querySelector<HTMLElement>(selectorOf(focusNext.current))?.focus();
    focusNext.current = null;
  });
  const add = (next: FilterDraft): void => {
    // The condition added takes the draft's next id, and its values open at once.
    setOpen(draft.nextId);
    change(next);
  };
  return {
    card,
    actsIn: (group) => ({
      open,
      onOpen: setOpen,
      onAsk: (condition, asks): void => {
        change(withAsked(draft, group.id, condition, { asks }));
      },
      onTurn: (condition, on): void => {
        setOpen(condition);
        change(withAsked(draft, group.id, condition, { on, asks: {} }));
      },
      onRemove: (condition): void => {
        focusNext.current = focusAfterRemoving(draft, group.id, condition);
        change(withoutCondition(draft, group.id, condition));
      },
      onAdd: (on): void => {
        add(withCondition(draft, group.id, on));
      },
    }),
    addGroup: (on): void => {
      add(withNewGroup(draft, on));
    },
    clear: (): void => {
      const cleared = withoutConditions(draft);
      const [left] = cleared.groups;
      if (left !== undefined) focusNext.current = { kind: 'add', group: left.id };
      change(cleared, withBlocked(filter, false));
    },
  };
};

const NONE_TAKEN: ReadonlySet<ClauseKey> = new Set();

const AddGroup = ({
  draft,
  choices,
  onAdd,
}: {
  readonly draft: FilterDraft;
  readonly choices: FilterChoices;
  readonly onAdd: (on: ClauseKey) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (!mayAddGroup(draft))
    return (
      <p className="m-0 px-2 py-1 text-fine-loose text-ink-tertiary">
        {t('projects.filter.mostGroups', { count: SAVED_VIEW_SETS_MAX })}
      </p>
    );
  return (
    <div className="flex max-phone:-mt-2">
      <OnMenu
        label={t('projects.filter.addGroup')}
        taken={NONE_TAKEN}
        choices={choices}
        onPick={onAdd}
        trigger={
          <WorkButton tier="ghost" height="small" phone="touch" press="grown" glyph="plus">
            {t('projects.filter.addGroup')}
          </WorkButton>
        }
      />
    </div>
  );
};

/** What holds in every group, whatever they say: Hide finished, and Blocked only where the card opened on it. */
const StandingChecks = ({
  filter,
  several,
  onFilter,
}: {
  readonly filter: ItemFilter;
  readonly several: boolean;
  readonly onFilter: (filter: ItemFilter) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  // Kept while the card is open once it held at its opening: letting it go must not take its own box away.
  const [saysBlocked] = useState(filter.blocked === true);
  const note = several ? t('projects.filter.everyGroup') : null;
  return (
    <div className="flex flex-col gap-1">
      <Standing
        checked={filter.hideFinished === true}
        note={note}
        onToggle={() => {
          onFilter({ ...filter, hideFinished: filter.hideFinished !== true });
        }}
      >
        {t('projects.toolbar.hideFinished')}
      </Standing>
      {saysBlocked ? (
        <Standing
          checked={filter.blocked === true}
          note={note}
          onToggle={() => {
            onFilter(withBlocked(filter, filter.blocked !== true));
          }}
        >
          {t('projects.filter.blockedOnly')}
        </Standing>
      ) : null}
    </div>
  );
};

export const FilterCard = ({
  on,
  choices,
  filter,
  onFilter,
  shown,
  total,
  onCloseAutoFocus,
  standing = false,
}: {
  /** What to open on a condition of, added where there is none; `null` opens the card alone. */
  readonly on: ClauseKey | null;
  /** Opened on the first check under the groups (the finished hidden), which is no condition. */
  readonly standing?: boolean;
  readonly choices: FilterChoices;
  readonly filter: ItemFilter;
  readonly onFilter: (filter: ItemFilter) => void;
  /** How many items are shown of all; left out where nothing knows them (a list read a page at a time): then it says none. */
  readonly shown?: number;
  readonly total?: number;
  readonly onCloseAutoFocus: (event: Event) => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const saying: Saying = { t, locale, today: useToday() };
  const { draft, asked, change } = useFilterDraft(filter, onFilter, on);
  const { card, actsIn, addGroup, clear } = useCardActs({ draft, change }, asked, filter);
  const { every, groups } = draft;
  const joined = every.conditions.length > 0;
  const several = groups.length > 1 || joined;
  const empty = !several && groups[0]?.conditions.length === 0;
  const box = (group: ConditionGroup, name: string, named = false): React.JSX.Element => (
    <GroupBox
      group={group}
      name={name}
      named={named}
      choices={choices}
      saying={saying}
      acts={actsIn(group)}
    />
  );
  return (
    <Popover.Portal>
      <Popover.Content
        ref={card}
        align="start"
        sideOffset={4}
        collisionPadding={8}
        aria-label={t('projects.toolbar.filter')}
        onOpenAutoFocus={(event) => {
          // Asked for on a condition, its values have the focus.
          if (asked !== null) event.preventDefault();
          else if (standing) {
            event.preventDefault();
            card.current?.querySelector<HTMLElement>('[data-filter-standing]')?.focus();
          }
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        className={cn(
          workMenuContentClasses,
          'flex max-h-popover-room w-dialog flex-col max-phone:w-(--radix-popover-content-available-width)',
        )}
      >
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain p-2 max-phone:gap-2 max-phone:pb-0">
          <div className="flex items-center justify-between gap-3">
            <span className="text-control font-medium text-ink">
              {t('projects.toolbar.filter')}
            </span>
            {empty ? null : (
              <span className="min-w-0 truncate text-fine-loose text-ink-tertiary">
                {t(groups.length > 1 ? 'projects.filter.matchAny' : 'projects.filter.matchAll')}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-2">
            {joined ? (
              <>
                {box(every, t('projects.filter.everyGroup'), true)}
                <Joint>{t('projects.filter.and')}</Joint>
              </>
            ) : null}
            {groups.map((group, at) => (
              <div key={group.id} className="flex flex-col gap-2">
                {at === 0 ? null : <Joint>{t('projects.filter.or')}</Joint>}
                {box(
                  group,
                  groups.length === 1
                    ? t('projects.filter.conditions')
                    : t('projects.filter.group', { at: at + 1, count: groups.length }),
                )}
              </div>
            ))}
            {empty ? null : <AddGroup draft={draft} choices={choices} onAdd={addGroup} />}
          </div>
          <StandingChecks filter={filter} several={several} onFilter={onFilter} />
        </div>
        <div className="mx-2 flex shrink-0 items-center justify-between gap-3 border-t-hairline border-table-divider py-2 max-phone:py-0 text-fine-loose text-ink-tertiary tabular-nums">
          <WorkButton
            tier="ghost"
            height="small"
            phone="touch"
            press="grown"
            glyph="reset"
            onClick={clear}
          >
            {t('projects.filter.clear')}
          </WorkButton>
          {shown === undefined || total === undefined ? null : (
            <span role="status">
              {shown === total
                ? t('projects.filter.allShown', { count: total })
                : t('projects.filter.shown', { shown, count: total })}
            </span>
          )}
        </div>
      </Popover.Content>
    </Popover.Portal>
  );
};
