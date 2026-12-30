/**
 * What can be done with a message, as one list of items (`UX.md` §3, D-150): its More menu draws it, the menu Shift+F10 opens
 * under a focused message, and ⌘K offers it for the message in focus (`listed-acts.tsx`). A new act is written here once.
 *
 * What asks a person first (Forward, a reminder's own time, Report, Block, Delete) is asked in the row's dialogs, which outlive
 * the menu: the list says which (`ask`).
 */
import { useState } from 'react';
import type { Message, User } from '@purlay/types';
import { useActions } from '../../../data/actions-provider';
import { useDescribeFailure } from '../../../data/failure';
import { useJoinedChannel } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { authorOf, nameOf } from '../../../lib/author';
import type { Selected } from '../../../lib/selection';
import type { MessageActionOf } from '../../../modules/registry';
import { MenuItem, MenuSeparator } from '../../../ui/menu';
import { useToast } from '../../../ui/toast';
import { holdUnread, releaseUnread } from '../channel/use-mark-read';
import { composerKey, quoteMarkdown, sendToComposer } from '../composer/quote';
import { useCopier } from '../../content/content-ports';
import { PinMenuItem } from '../pins/pin-toggle';
import { ReminderMenuItem } from '../reminders/reminder-menu';
import { SaveMenuItem } from '../saved/save-toggle';
import { useWorkspaceIfAny } from '../../shell/workspace';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { knowledgeInput } from '../threads/knowledge-input';
import { useThreadsIfAny } from '../threads/thread-context';
import { useStartEditing } from './editing';
import { messageUrl, useCopyMessageLink } from './message-link';
import { ModuleMessageItems } from './module-actions';
import { ReactItems } from './reactions';
import { selectedIn } from './selected-words';

/** The acts that ask first, each with a dialog of its row's. */
export type AskedAct = 'forward' | 'remind' | 'report' | 'block' | 'delete';

interface MessageRights {
  readonly member: boolean;
  /** Not one's own, and theirs to delete as who runs the workspace (D-103 §7). */
  readonly moderating: boolean;
  /** Somebody else with an account: not the reader, and not a hook or an event, which nobody can block (D-478). */
  readonly author: User | null;
  /** Somebody else with an account: a hook's or an event's words are answered for by nobody (D-479). */
  readonly reportable: User | null;
}

/** What this person may do with the message: read by the list, and by the dialogs its acts open. */
export const useMessageRights = (message: Message, meId: string, mine: boolean): MessageRights => {
  const scope = useWorkspaceIfAny();
  const member = useJoinedChannel(scope?.workspace.id ?? '', message.channelId, scope !== null);
  const anothers = mine || message.incomingWebhook !== undefined ? null : message.sender;
  return {
    member,
    moderating: !mine && (scope?.role === 'owner' || scope?.role === 'admin'),
    author: anothers?.id === meId ? null : anothers,
    reportable: scope === null || message.deletedAt !== null ? null : anothers,
  };
};

/**
 * Quote reply (D-213): the part of the message the person selected, or all of it, into the composer it
 * answers in — the thread's for a reply, the channel's for a root.
 */
const useQuoteReply = (): ((message: Message, selected: string | null) => boolean) => {
  const { t } = useI18n();
  const { show } = useToast();
  const slug = useWorkspaceIfAny()?.workspace.slug ?? null;
  return (message, selected) => {
    const author = authorOf(message, t('user.erased')).displayName;
    const link = slug === null ? null : messageUrl(window.location.origin, slug, message);
    const sent = sendToComposer(
      composerKey(message.channelId, message.parentId),
      quoteMarkdown(selected ?? message.content, author, link),
    );
    // A reply quoted while its thread is closed has no composer to go to: say where to open it.
    if (!sent) show({ message: t('message.quoteNowhere') });
    return sent;
  };
};

interface MessageActsProps {
  readonly message: Message;
  readonly meId: string;
  /** The author's own, sent and not deleted: theirs to edit and delete. */
  readonly mine: boolean;
  readonly moduleActions: readonly MessageActionOf[];
  readonly ask: (act: AskedAct) => void;
  /** What was selected, where that was read before the list is drawn (the palette's); else it is read as the list opens. */
  readonly selection?: Selected | null | undefined;
  /** The words are in the composer they are answered in, which is where focus goes. */
  readonly onQuoted: () => void;
}

/** The list's last part, after a line: what answers for a message, and what changes or takes away one's own. */
const LastActs = ({
  message,
  meId,
  mine,
  ask,
}: Pick<MessageActsProps, 'message' | 'meId' | 'mine' | 'ask'>): React.JSX.Element => {
  const { t } = useI18n();
  const { shown } = useSingleKeys();
  const start = useStartEditing();
  const { moderating, author, reportable } = useMessageRights(message, meId, mine);
  return (
    <>
      {(mine || moderating || author !== null || reportable !== null) && <MenuSeparator />}
      {reportable !== null && (
        <MenuItem
          glyph="warning"
          onSelect={() => {
            ask('report');
          }}
        >
          {t('report.menu')}
        </MenuItem>
      )}
      {author !== null && (
        <MenuItem
          glyph="unavailable"
          onSelect={() => {
            ask('block');
          }}
        >
          {t('block.menu', { name: nameOf(author, t('user.erased')) })}
        </MenuItem>
      )}
      {mine && (
        <MenuItem
          glyph="edit"
          withinPress
          shortcut={shown('E')}
          onSelect={() => {
            start(message.id);
          }}
        >
          {t('message.edit')}
        </MenuItem>
      )}
      {(mine || moderating) && (
        <MenuItem
          glyph="delete"
          tone="danger"
          onSelect={() => {
            ask('delete');
          }}
        >
          {t('message.delete')}
        </MenuItem>
      )}
    </>
  );
};

export const MessageActs = ({
  message,
  meId,
  mine,
  moduleActions,
  ask,
  selection,
  onQuoted,
}: MessageActsProps): React.JSX.Element => {
  const { t } = useI18n();
  const actions = useActions();
  const { setKnowledge } = actions;
  const { show } = useToast();
  const copyText = useCopier();
  const describe = useDescribeFailure();
  const copyLink = useCopyMessageLink();
  const quote = useQuoteReply();
  const { member } = useMessageRights(message, meId, mine);
  // As the list opened: what is selected then is what a quote is of.
  const [selected] = useState(() => selectedIn(message.id, selection));
  return (
    <>
      {copyLink !== null && (
        <MenuItem
          glyph="invite"
          withinPress
          onSelect={() => {
            copyLink(message);
          }}
        >
          {t('message.copyLink')}
        </MenuItem>
      )}
      <MenuItem
        glyph="copy"
        withinPress
        onSelect={() => {
          copyText(message.content);
        }}
      >
        {t('message.copyText')}
      </MenuItem>
      {member && message.parentId === null && message.deletedAt === null && (
        <MenuItem
          glyph="open-question"
          onSelect={() => {
            const input = knowledgeInput(message);
            void setKnowledge(message, {
              ...input,
              isQuestion: !input.isQuestion,
              assigneeId: null,
            }).catch((failure: unknown) => show({ message: describe(failure) }));
          }}
        >
          {t(
            message.thread?.knowledge?.isQuestion === true ? 'knowledge.unmark' : 'knowledge.mark',
          )}
        </MenuItem>
      )}
      {member && message.deletedAt === null && (
        <MenuItem
          glyph="forward"
          onSelect={() => {
            ask('forward');
          }}
        >
          {t('message.forward')}
        </MenuItem>
      )}
      {member && message.deletedAt === null && (
        <MenuItem
          glyph="quote"
          onSelect={() => {
            if (quote(message, selected)) onQuoted();
          }}
        >
          {t('message.quoteReply')}
        </MenuItem>
      )}
      {member && message.deletedAt === null && (
        <MenuItem
          glyph="notifications"
          onSelect={() => {
            // Held first, so a read already waiting for its pause cannot undo it (D-212).
            holdUnread(actions, message.channelId);
            actions.markUnread(message.channelId, message.id).catch((failure: unknown) => {
              releaseUnread(actions, message.channelId);
              show({ message: `${t('message.unreadFailed')} ${describe(failure)}` });
            });
          }}
        >
          {t('message.markUnread')}
        </MenuItem>
      )}
      <SaveMenuItem message={message} />
      <PinMenuItem message={message} />
      <ReminderMenuItem
        message={message}
        onPick={() => {
          ask('remind');
        }}
      />
      {message.deletedAt === null && (
        <ModuleMessageItems actions={moduleActions} message={message} />
      )}
      <LastActs message={message} meId={meId} mine={mine} ask={ask} />
    </>
  );
};

/** What the bar has a button for, as items, where there is no bar beside the list: Reply, from the thread slice, and React. */
export const BarActs = ({
  message,
  meId,
}: {
  readonly message: Message;
  readonly meId: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const threads = useThreadsIfAny();
  const { shown } = useSingleKeys();
  return (
    <>
      {threads !== null && message.replyAllowed !== false && (
        <MenuItem
          glyph="reply"
          shortcut={shown('R')}
          onSelect={() => {
            // A reply has no thread of its own (I-1): its root is answered.
            threads.open(message.parentId ?? message.id, 'reply');
          }}
        >
          {t('thread.reply')}
        </MenuItem>
      )}
      <ReactItems message={message} meId={meId} />
    </>
  );
};
