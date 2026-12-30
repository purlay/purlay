/**
 * Reactions on a message: the chips under it, and the small picker that adds one.
 *
 * **The server's set is the truth.** Toggling asks the API and the cache is taught the
 * answer (`data/actions.ts`), so a chip is never a guess that has to be rolled back — and
 * two people reacting at once both see both. A chip is a button whose pressed state says
 * whether *this* person is among those who used it (`aria-pressed`): the count alone would
 * not tell a screen reader, and colour alone would not tell anyone.
 *
 * **A chip says who** (D-150): pointed at or focused, its tip names the people — "Alice, Bob and
 * 3 others reacted with 👍" — from the workspace's members as the feed already holds them.
 *
 * **A quick set, not a picker.** `UX.md` §10 leaves an emoji picker beyond a recent/frequent
 * row out of Phase 1; seven are offered, as one row of tiles in a menu — which gives them the
 * keyboard model of one (arrows, Escape back to the trigger) — each named in words, the name
 * of the one reached written under the row, and one already yours marked as chosen.
 */
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  REACTIONS_PER_PERSON_MAX,
  type Message,
  type Reaction,
  type WorkspaceMember,
} from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useActions } from '../../../data/actions-provider';
import { useI18n } from '../../../i18n/i18n-provider';
import type { MessageKey } from '../../../i18n/types';
import { useSheet } from '../../../ui/action-sheet';
import { useArrivals, type ArrivalProps } from '../../../ui/arrival';
import { IconButton } from '../../../ui/icon-button';
import { Menu, MenuItem, MenuSub, MenuTile, MenuTiles } from '../../../ui/menu';
import { useToast } from '../../../ui/toast';
import { cn } from '../../../ui/cn';
import { Tooltip } from '../../../ui/tooltip';
import { useWorkspaceIfAny } from '../../shell/workspace';
import { useFeedSettle } from '../channel/feed-motion';

/** The emoji offered, and the words that name each one. */
export const QUICK_REACTIONS = [
  { emoji: '👍', name: 'reaction.thumbsUp' },
  { emoji: '❤️', name: 'reaction.heart' },
  { emoji: '🎉', name: 'reaction.celebrate' },
  { emoji: '👀', name: 'reaction.eyes' },
  { emoji: '🚀', name: 'reaction.rocket' },
  { emoji: '✅', name: 'reaction.done' },
  { emoji: '😄', name: 'reaction.smile' },
] as const satisfies readonly { readonly emoji: string; readonly name: MessageKey }[];

/** How many people a chip's tip names before it counts the rest. */
const NAMED = 3;

/**
 * Adds the person's reaction, or takes it back when it is already there; says so if it fails.
 * One past the person's limit on the message (D-249) is not sent: the toast says why and how to
 * make room, where the server's refusal would only say that it was not saved.
 */
const useToggle = (message: Message, meId: string): ((emoji: string) => void) => {
  const { react, unreact } = useActions();
  const { show } = useToast();
  const { t } = useI18n();
  const describe = useDescribeFailure();
  return (emoji): void => {
    const mine = message.reactions.some((r) => r.emoji === emoji && r.userIds.includes(meId));
    const given = message.reactions.filter((r) => r.userIds.includes(meId)).length;
    if (!mine && given >= REACTIONS_PER_PERSON_MAX) {
      show({ message: t('message.reactionLimit', { count: REACTIONS_PER_PERSON_MAX }) });
      return;
    }
    (mine ? unreact(message, emoji) : react(message, emoji)).catch((failure: unknown) => {
      show({ message: `${t('message.reactionFailed')} ${describe(failure)}` });
    });
  };
};

/**
 * Who reacted, in words: the person themself first as "You", then the others in the order they
 * reacted; past three, two names and a count. A name comes from the workspace's members as the
 * screen already read them — the row is drawn again whenever that list changes, since its
 * usernames come from the same read — then from the usernames the row was given.
 */
const useWho = (
  meId: string,
  usernames: ReadonlyMap<string, string>,
): ((reaction: Reaction) => string) => {
  const { t, format } = useI18n();
  const scope = useWorkspaceIfAny();
  const client = useQueryClient();
  const people =
    scope === null
      ? undefined
      : client.getQueryData<WorkspaceMember[]>(keys.members(scope.workspace.id));
  const nameOf = (id: string): string =>
    people?.find((member) => member.user.id === id)?.user.displayName ??
    usernames.get(id) ??
    t('user.erased');
  return (reaction): string => {
    const ids = [
      ...reaction.userIds.filter((id) => id === meId),
      ...reaction.userIds.filter((id) => id !== meId),
    ];
    const names = ids.map((id) => (id === meId ? t('reaction.you') : nameOf(id)));
    const shown =
      names.length <= NAMED
        ? names
        : [
            ...names.slice(0, NAMED - 1),
            t('reaction.others', { count: names.length - (NAMED - 1) }),
          ];
    return t('reaction.by', { names: format.list(shown), emoji: reaction.emoji });
  };
};

const Chip = ({
  reaction,
  mine,
  who,
  onToggle,
  arrival,
}: {
  readonly reaction: Reaction;
  readonly mine: boolean;
  readonly who: string;
  readonly onToggle: () => void;
  /** Drawn arriving once when the emoji was just added; the reactions there when the row was drawn do not arrive. */
  readonly arrival: ArrivalProps;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const self = useRef<HTMLButtonElement>(null);
  // A count that changes while the feed is live settles the chip (`feed-motion.ts`); a new emoji arrives instead.
  useFeedSettle(self, String(reaction.userIds.length));
  return (
    <Tooltip content={who}>
      <button
        ref={self}
        type="button"
        {...arrival}
        aria-pressed={mine}
        aria-label={t('message.reactionOf', {
          emoji: reaction.emoji,
          count: reaction.userIds.length,
        })}
        onClick={onToggle}
        // A soft pill, as Slack's, Discord's and Linear's are (D-209): no frame at rest, the accent's
        // tint under the pointer — what a click would make it — and yours in it, and in the heavier weight.
        className={cn(
          'chosen-forced relative inline-flex h-6 touch-only:h-control items-center gap-1 rounded-pill px-2 text-caption font-medium transition-colors duration-hover ease-standard data-arrived:animate-arrive',
          // A finger's press is 44 high and wide, in the room between the chips and never over a neighbour's (D-500).
          // Raised, as the next message's row is drawn later and would take the press's foot; its bar stays over it.
          'touch-only:z-raised touch-only:after:absolute touch-only:after:-inset-x-1 touch-only:after:-inset-y-1-5',
          mine
            ? // Yours answers the pointer too, in the accent's ink, so a click to take it back is invited.
              'bg-accent-subtle font-semibold text-ink hover:text-accent-text'
            : 'bg-surface-200 text-ink-muted hover:bg-accent-subtle hover:text-accent-text',
        )}
      >
        <span aria-hidden="true">{reaction.emoji}</span>
        <span aria-hidden="true" className="tabular-nums">
          {format.number(reaction.userIds.length)}
        </span>
      </button>
    </Tooltip>
  );
};

/** The chips under a message; nothing at all when nobody has reacted. */
export const ReactionBar = ({
  message,
  meId,
  members,
}: {
  readonly message: Message;
  readonly meId: string;
  /** User id to username, as the row has them: the last place a name is found. */
  readonly members: ReadonlyMap<string, string>;
}): React.JSX.Element | null => {
  const toggle = useToggle(message, meId);
  const who = useWho(meId, members);
  const arrival = useArrivals(message.reactions.map((reaction) => reaction.emoji));
  if (message.reactions.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 touch-only:gap-y-3">
      {message.reactions.map((reaction) => (
        <Chip
          key={reaction.emoji}
          arrival={arrival(reaction.emoji)}
          reaction={reaction}
          mine={reaction.userIds.includes(meId)}
          who={who(reaction)}
          onToggle={() => {
            toggle(reaction.emoji);
          }}
        />
      ))}
    </div>
  );
};

/** The quick set as items by name, for a list of a message's acts with no room for tiles. */
export const ReactItems = ({
  message,
  meId,
}: {
  readonly message: Message;
  readonly meId: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const toggle = useToggle(message, meId);
  return (
    <MenuSub glyph="react" label={t('message.addReaction')}>
      {QUICK_REACTIONS.map(({ emoji, name }) => (
        <MenuItem
          key={emoji}
          glyph="react"
          current={message.reactions.some((r) => r.emoji === emoji && r.userIds.includes(meId))}
          onSelect={() => {
            toggle(emoji);
          }}
        >
          {`${emoji} ${t(name)}`}
        </MenuItem>
      ))}
    </MenuSub>
  );
};

/** The quick set as one row at the head of a message's sheet, each a finger's target; one already yours is pressed. */
export const ReactRow = ({
  message,
  meId,
}: {
  readonly message: Message;
  readonly meId: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const toggle = useToggle(message, meId);
  const { choose } = useSheet();
  return (
    <div
      role="group"
      aria-label={t('message.addReaction')}
      className="mb-1 flex shrink-0 justify-between border-b-hairline border-border-subtle pb-2"
    >
      {QUICK_REACTIONS.map(({ emoji, name }) => (
        <button
          key={emoji}
          type="button"
          aria-label={t(name)}
          aria-pressed={message.reactions.some(
            (r) => r.emoji === emoji && r.userIds.includes(meId),
          )}
          onClick={() => {
            choose(() => {
              toggle(emoji);
            });
          }}
          className="chosen-forced inline-flex size-touch items-center justify-center rounded-row text-title active:bg-surface-200 aria-pressed:bg-accent-subtle"
        >
          <span aria-hidden="true">{emoji}</span>
        </button>
      ))}
    </div>
  );
};

/** The control that adds a reaction: a button on the bar opening the quick set as one row. */
export const ReactMenu = ({
  message,
  meId,
  boundary,
  onOpenChange,
  dormant,
}: {
  readonly message: Message;
  readonly meId: string;
  /** The list the row is in: the picker stays inside it, so it never covers the composer. */
  readonly boundary: Element | null;
  readonly onOpenChange: (open: boolean) => void;
  /** Its bar is not the shown one: the button only (`Menu`'s `dormant`). */
  readonly dormant: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const toggle = useToggle(message, meId);
  const [reached, setReached] = useState<(typeof QUICK_REACTIONS)[number]['name'] | null>(null);
  return (
    <Menu
      align="start"
      side="top"
      boundary={boundary}
      dormant={dormant}
      onOpenChange={(open) => {
        if (!open) setReached(null);
        onOpenChange(open);
      }}
      trigger={<IconButton size="bar" glyph="react" label={t('message.addReaction')} />}
    >
      <MenuTiles>
        {QUICK_REACTIONS.map(({ emoji, name }) => (
          <MenuTile
            key={emoji}
            label={t(name)}
            checked={message.reactions.some((r) => r.emoji === emoji && r.userIds.includes(meId))}
            onHighlight={() => {
              setReached(name);
            }}
            onSelect={() => {
              toggle(emoji);
            }}
          >
            {emoji}
          </MenuTile>
        ))}
      </MenuTiles>
      {/* The words for the one reached; the tiles carry their own names for a screen reader. */}
      <p aria-hidden="true" className="truncate px-2 pt-1 text-caption text-ink-muted">
        {reached === null ? t('message.quickReactions') : t(reached)}
      </p>
    </Menu>
  );
};
