/**
 * The line under a root that says where its thread stands, and opens it in the panel (`UX.md`
 * §4.1, D-122): "Open · 4 replies · last 12m ago" or "Resolved by alice · 4 replies", and
 * **Show thread** with its key.
 *
 * **A root nobody has replied to has no line at all** — an empty control on every message is
 * clutter that teaches people to ignore that region — and a reply never has one: depth is two
 * levels (I-1), so the limit is not something a person can bump into.
 *
 * **Resolving lives here**, on the row, not in the panel: ⌘⇧R works on a focused root whether or
 * not its thread is open, so what resolves a thread is the one thing every root with replies has.
 * The panel's Resolve button asks this. Resolved from here while the thread is open, the panel
 * folds away with the product's one animation (`collapse.ts`) and closes; resolved somewhere
 * else, it stays where the reader is and only its status changes. Nothing is posted: the
 * resolution is metadata on the root.
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { Message } from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useActions } from '../../../data/actions-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Kbd } from '../../../ui/kbd';
import { ariaKeyShortcuts } from '../../../ui/keys';
import { useToast } from '../../../ui/toast';
import { PRESS_AREA } from '../../../ui/press-area';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { useThreads } from './thread-context';
import { nameOf } from '../../../lib/author';

/** The id of the panel, which the line it opens from controls. */
export const THREAD_PANEL_ID = 'thread-panel';

/** One line however narrow the column: the words are cut, the pill never grows a second line. */
const PILL =
  'inline-flex h-6 min-w-0 items-center gap-1 whitespace-nowrap rounded-pill px-2 text-caption font-medium';

/** The thread's state as a pill: the same words in the feed and in the panel. */
export const ThreadStatus = ({
  root,
  nowMinute,
}: {
  readonly root: Message;
  readonly nowMinute: number;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const summary = root.thread;
  const counted = t('thread.replies', { count: summary?.replyCount ?? 0 });
  if (root.historyHidden === true) {
    return (
      <span className="text-caption text-ink-muted">
        {t('thread.readableReplies', { count: summary?.replyCount ?? 0 })}
      </span>
    );
  }
  if (summary?.resolvedAt != null) {
    return (
      <span className={cn(PILL, 'bg-success-subtle text-success-text')}>
        <Icon name="resolved" size="sm" />
        <span className="truncate">
          {t('thread.resolved', {
            name: summary.resolvedBy === null ? '' : nameOf(summary.resolvedBy, t('user.erased')),
            replies: counted,
          })}
        </span>
      </span>
    );
  }
  if (summary?.knowledge?.isQuestion === true && summary.replyCount === 0)
    return (
      <span className={cn(PILL, 'bg-warning-subtle text-warning-text')}>
        <Icon name="open-question" size="sm" />
        {t('knowledge.unanswered')}
      </span>
    );
  const whenLast =
    summary?.lastReplyAt == null ? '' : format.time(summary.lastReplyAt, new Date(nowMinute));
  // Replies are news, not a warning: that colour is kept for the question nobody has answered (above).
  return (
    <span className={cn(PILL, 'bg-surface-200 text-ink-muted')}>
      <Icon name="open-question" size="sm" />
      <span className="truncate">{t('thread.open', { replies: counted, when: whenLast })}</span>
    </span>
  );
};

export interface ThreadSummaryProps {
  readonly root: Message;
  readonly nowMinute: number;
  /** This root's thread is the one open in the panel. */
  readonly open: boolean;
}

const ThreadSummaryView = ({ root, nowMinute, open }: ThreadSummaryProps): React.JSX.Element => {
  const { t } = useI18n();
  const threadKey = useSingleKeys().shown('T');
  const describe = useDescribeFailure();
  const threads = useThreads();
  const actions = useActions();
  const toast = useToast();
  const replyCount = root.thread?.replyCount ?? 0;
  const resolved = root.thread?.resolvedAt != null;
  const [said, setSaid] = useState('');
  // Held across renders so a keypress and a click that race are one resolution.
  const working = useRef(false);

  const toggleResolution = useCallback((): void => {
    if (working.current || replyCount === 0 || root.historyHidden === true) return;
    working.current = true;
    void (async (): Promise<void> => {
      try {
        if (resolved) {
          await actions.reopen(root);
          setSaid(t('thread.announce.reopened'));
        } else {
          await actions.resolve(root);
          setSaid(t('thread.announce.resolved'));
          await threads.settle(root.id);
        }
      } catch (error) {
        toast.show({
          message:
            isApiError(error) && error.code === 'THREAD_NOT_RESOLVABLE'
              ? t('thread.resolveFailed')
              : `${t('thread.actionFailed')} ${describe(error)}`,
        });
      } finally {
        working.current = false;
      }
    })();
  }, [replyCount, resolved, actions, root, t, threads, toast, describe]);

  // What the keyboard and the panel may do to this thread, read fresh each time they ask.
  const latest = useRef({ replyCount, toggle: toggleResolution });
  latest.current = { replyCount, toggle: toggleResolution };
  const { register } = threads;
  useEffect(
    () =>
      register(root.id, {
        hasReplies: () => latest.current.replyCount > 0,
        toggleResolution: () => {
          latest.current.toggle();
        },
      }),
    [register, root.id],
  );

  const live = (
    <VisuallyHidden>
      <span role="status" aria-live="polite">
        {said}
      </span>
    </VisuallyHidden>
  );

  // Nobody has replied: nothing to show, and nothing to click.
  if (replyCount === 0 && root.thread?.knowledge?.isQuestion !== true) return live;

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? THREAD_PANEL_ID : undefined}
        data-thread-summary=""
        aria-keyshortcuts={threadKey === undefined ? undefined : ariaKeyShortcuts(threadKey)}
        onClick={() => {
          threads.open(root.id);
        }}
        className={cn(
          // As wide as what it says, under the message it belongs to: a full-width row put the status and
          // Show thread at the feed's two edges, a window's width apart (D-177). Its padding hangs in the
          // gutter (`-ml-2`), so it is the pill that starts under the words, not the button round it.
          // On a phone the words go under the status where both do not fit: the last reply's time is never cut.
          'group/thread -ml-2 mt-2 flex h-control w-fit max-w-full items-center gap-3 rounded-md px-2 text-label font-medium text-accent-text transition-colors duration-hover ease-standard hover:bg-accent-subtle max-phone:h-auto max-phone:min-h-control max-phone:flex-wrap max-phone:gap-y-0 max-phone:py-1',
          // The one open in the panel is marked as such, so the eye finds where it came from.
          open && 'bg-accent-subtle',
          PRESS_AREA,
        )}
      >
        <ThreadStatus root={root} nowMinute={nowMinute} />
        <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap">
          {t(open ? 'thread.shown' : 'thread.show')}
          {/* The key is said while the line is in use, not under every message at once; its room is kept. */}
          {threadKey === undefined ? null : (
            <span className="inline-flex opacity-0 transition-opacity duration-hover ease-standard group-hover/thread:opacity-100 group-focus-visible/thread:opacity-100">
              <Kbd inControl>{threadKey}</Kbd>
            </span>
          )}
        </span>
      </button>
      {live}
    </>
  );
};

export const ThreadSummary = memo(ThreadSummaryView);
