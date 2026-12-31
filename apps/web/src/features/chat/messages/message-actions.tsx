/**
 * What can be done with a message, on the bar its row shows (`UX.md` §3, D-150): React, the slot for
 * Reply, Save, Pin and More — the same square controls, each with its tip and its key.
 *
 * **Where it sits.** On the row's own top edge, in its right corner, for every message (D-187: they all
 * hang from the left). So it never covers the name over a message, the words in it, or anything of the
 * row above — it does not reach above its own row at all.
 *
 * **More is on every message**, and what it lists is `message-acts.tsx`'s, which Shift+F10 opens under the row and ⌘K offers. Copy text, Mark unread from here for a member (D-212), Save and Pin
 * again for whoever looks there, then Edit and
 * Delete on one's own; an owner or an admin may delete anybody's (`API.md`, D-103 §7), and is told
 * that doing so is on the audit trail. **Copy link** is first: the message's own address (D-149),
 * where a screen can say where it is (`useCopyMessageLink` is null outside a workspace).
 */
import { useEffect, useRef, useState } from 'react';
import type { Message } from '@purlay/types';
import { useActions } from '../../../data/actions-provider';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { IconButton } from '../../../ui/icon-button';
import { Menu, boxOf } from '../../../ui/menu';
import { composerKey, focusComposer } from '../composer/quote';
import { authorOf } from '../../../lib/author';
import type { Selected } from '../../../lib/selection';
import { useDeferred } from '../../../app/deferred-door';
import { useToast } from '../../../ui/toast';
import { isTouchOnly } from '../../../ui/touch-only';
import { PinToggle } from '../pins/pin-toggle';
import { BlockPersonDialog, useBlocking } from '../profile/block-person';
import { SaveToggle } from '../saved/save-toggle';
import { ROW, holdRow, menuGivesBack } from './active-row';
import { ListedActs, useActsWanted } from './listed-acts';
import { MessageActs, BarActs, useMessageRights, type AskedAct } from './message-acts';
import { ReactMenu, ReactRow } from './reactions';
import { ConfirmDialog } from '../../../ui/confirm-dialog';
import type { MessageActionOf } from '../../../modules/registry';
import { RowMenu } from './row-menu';
import type { RowMenuAt } from './row-menu-at';
import { useMessageActions, usePreloadedMessageActions } from './module-actions';

/** The list a row is drawn in: a menu opened from the row stays inside it, above the composer. */
const LIST = '[data-message-list]';

interface MessageActionsProps {
  readonly message: Message;
  readonly meId: string;
  /** The author's own, sent and not deleted: theirs to edit and delete. */
  readonly mine: boolean;
  /** The row the bar is on, held while a menu from it is open (`active-row.ts`). */
  readonly rowKey: string;
  /** Whether this is the one row showing its bar (`active-row.ts`). */
  readonly shown: boolean;
  /** Reply, from the thread slice, after React. */
  readonly actions?: React.ReactNode;
  readonly menuAt: RowMenuAt | null;
  readonly onMenuAt: (at: RowMenuAt | null) => void;
}

/** How long a closed menu keeps its row the one when focus lands nowhere. */
const RELEASE_BOUND_MS = 1_000;

export const MessageActions = ({
  message,
  meId,
  mine,
  rowKey,
  shown,
  actions,
  menuAt,
  onMenuAt,
}: MessageActionsProps): React.JSX.Element => {
  const { t } = useI18n();
  const bar = useRef<HTMLDivElement>(null);
  const [boundary, setBoundary] = useState<Element | null>(null);
  const moduleActions = useMessageActions(message.channelId);
  usePreloadedMessageActions(moduleActions, shown);
  // While a menu from the bar is open, the bar stays: focus and the pointer are in the menu.
  const opened = (open: boolean): void => {
    if (open) {
      setBoundary(bar.current?.closest(LIST) ?? null);
      holdRow(rowKey, true);
      return;
    }
    // Let go once focus has landed — back on the trigger, after the menu's closing motion, or
    // wherever the person went. Let go at once, the bar went inert before focus could return to its
    // trigger, and a keyboard's Escape left focus nowhere. A second is the bound if nothing is focused.
    const release = (): void => {
      document.removeEventListener('focusin', release);
      clearTimeout(bound);
      holdRow(rowKey, false);
    };
    const bound = setTimeout(release, RELEASE_BOUND_MS);
    document.addEventListener('focusin', release);
  };
  // Edit takes the bar away with its menu open, so the menu never says it closed: the bar lets go of its row as it goes.
  useEffect(
    () => (): void => {
      holdRow(rowKey, false);
    },
    [rowKey],
  );
  return (
    <div
      ref={bar}
      data-hover-controls=""
      role="group"
      aria-label={t('message.actions')}
      // Not the one row: out of the Tab order and the accessibility tree, as it is out of reach of a
      // click. Tab then reaches the feed's one row (its roving stop) instead of five buttons on every
      // message above it; focusing a row, or the pointer on it, brings its bar back.
      inert={!shown}
      className={cn(
        'absolute top-0 z-popover flex items-center rounded-row border-hairline border-border-subtle bg-surface-100 p-1 shadow-float transition-opacity duration-hover ease-standard',
        'right-2',
        // Hidden, it must not take a click meant for what is under it.
        !shown && 'pointer-events-none opacity-0',
      )}
    >
      {/* Menus mount only on the shown bar: each Radix menu listens to every key on the page (`Menu`'s `dormant`). */}
      <ReactMenu
        message={message}
        meId={meId}
        boundary={boundary}
        onOpenChange={opened}
        dormant={!shown}
      />
      {actions}
      {/* Five buttons covered a phone's whole author line; there both are in More, by name (D-500). */}
      <span className="contents touch-only:hidden">
        <SaveToggle message={message} />
        <PinToggle message={message} />
      </span>
      {/* Against the window, not the feed (D-466): a dozen items do not fit the feed's room above a message mid-way down. */}
      <MoreMenu
        message={message}
        meId={meId}
        mine={mine}
        moduleActions={moduleActions}
        rowKey={rowKey}
        onOpenChange={opened}
        dormant={!shown}
        menuAt={menuAt}
        onMenuAt={onMenuAt}
      />
    </div>
  );
};

/**
 * Whether an overlay is to be drawn: from the first time it is asked to be open, and from then on
 * open or closed, so its closing motion and its own state stay (as `app/deferred-door.ts` keeps the
 * overlays it opens). Set while drawing, so the first open is drawn open at once.
 */
const useDrawnOnceOpened = (open: boolean): boolean => {
  const [drawn, setDrawn] = useState(open);
  if (open && !drawn) setDrawn(true);
  return drawn || open;
};

/** Asks before a message is deleted, and says it when that failed. */
const DeleteDialog = ({
  message,
  moderating,
  open,
  onOpenChange,
}: {
  readonly message: Message;
  /** Somebody else's: the words say that it goes on the audit trail. */
  readonly moderating: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { remove } = useActions();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const confirm = (): void => {
    onOpenChange(false);
    remove(message).catch((failure: unknown) => {
      show({ message: `${t('message.deleteFailed')} ${describe(failure)}` });
    });
  };
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('message.deleteTitle')}
      description={t(moderating ? 'message.deleteBodyModerated' : 'message.deleteBody')}
      confirmLabel={t('message.delete')}
      confirmGlyph="delete"
      onConfirm={confirm}
    />
  );
};

/** More on a touch screen: it opens the row's own list, a sheet, and so has no menu of its own. */
const MoreOfRow = ({ onMenuAt }: Pick<MessageActionsProps, 'onMenuAt'>): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <IconButton
      size="bar"
      glyph="more"
      label={t('message.more')}
      aria-haspopup="dialog"
      onClick={(event) => {
        const row = event.currentTarget.closest<HTMLElement>(ROW);
        if (row !== null) onMenuAt({ anchor: boxOf(row), row });
      }}
    />
  );
};

const MoreMenu = ({
  message,
  meId,
  mine,
  moduleActions,
  rowKey,
  onOpenChange,
  dormant,
  menuAt,
  onMenuAt,
}: {
  readonly message: Message;
  readonly meId: string;
  readonly mine: boolean;
  readonly moduleActions: readonly MessageActionOf[];
  readonly rowKey: string;
  readonly onOpenChange: (open: boolean) => void;
  readonly dormant: boolean;
  readonly menuAt: RowMenuAt | null;
  readonly onMenuAt: (at: RowMenuAt | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { member, moderating, author, reportable } = useMessageRights(message, meId, mine);
  const listed = useActsWanted(rowKey);
  // A quote puts focus in its composer; the menu must not take it back to its button as it closes.
  const focusMoved = useRef(false);
  const [asking, setAsking] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const { block } = useBlocking();
  const [reporting, setReporting] = useState(false);
  const deferred = useDeferred(
    [forwarding, setForwarding],
    [reminding, setReminding],
    [reporting, setReporting],
  );
  // A dialog that was never asked for is not drawn: every row carries three, and a closed one draws
  // nothing but still re-renders with its row (Forward reads the channel list on every message).
  const forwardDrawn = useDrawnOnceOpened(forwarding);
  const reminderDrawn = useDrawnOnceOpened(reminding);
  const reportDrawn = useDrawnOnceOpened(reporting);
  const confirmDrawn = useDrawnOnceOpened(asking);
  const blockDrawn = useDrawnOnceOpened(blocking);

  const doors: Readonly<Record<AskedAct, (open: boolean) => void>> = {
    forward: setForwarding,
    remind: setReminding,
    report: setReporting,
    block: setBlocking,
    delete: setAsking,
  };
  const acts = (onQuoted: () => void, selection?: Selected | null): React.JSX.Element => (
    <MessageActs
      message={message}
      meId={meId}
      mine={mine}
      moduleActions={moduleActions}
      ask={(act) => {
        doors[act](true);
      }}
      selection={selection}
      onQuoted={onQuoted}
    />
  );
  const quoted = (): void => {
    focusMoved.current = true;
  };
  const toComposer = (): void => {
    focusComposer(composerKey(message.channelId, message.parentId));
  };
  const subject = t('message.actsOf', { name: authorOf(message, t('user.erased')).displayName });
  // A finger has no menu beside a button: the same list is a sheet under the thumb (D-539).
  const touch = isTouchOnly();
  const more = useRef<HTMLButtonElement>(null);
  /** Once a menu has closed: whether focus goes back where it opened from, or to the composer a quote went to (D-213). */
  const goesBack = (): boolean => {
    const back = !focusMoved.current;
    focusMoved.current = false;
    if (!back) toComposer();
    return back && menuGivesBack(more.current);
  };

  return (
    <>
      {touch ? (
        <MoreOfRow onMenuAt={onMenuAt} />
      ) : (
        <Menu
          align="end"
          side="top"
          dormant={dormant}
          onOpenChange={onOpenChange}
          returnFocus={goesBack}
          // Edit needs nothing to put focus in its editor: the bar is not drawn while a message is
          // edited, so the menu has no button to give focus back to, and the editor takes it.
          trigger={<IconButton ref={more} size="bar" glyph="more" label={t('message.more')} />}
        >
          {acts(quoted)}
        </Menu>
      )}
      {menuAt !== null && (
        <RowMenu
          at={menuAt}
          onAt={onMenuAt}
          touch={touch}
          subject={subject}
          head={<ReactRow message={message} meId={meId} />}
          acts={acts}
          toComposer={toComposer}
        />
      )}
      {listed !== null && (
        <ListedActs rowKey={rowKey} subject={subject}>
          <BarActs message={message} meId={meId} />
          {acts(toComposer, listed.selected)}
        </ListedActs>
      )}
      {member && deferred !== null && forwardDrawn && (
        <deferred.ForwardDialog message={message} open={forwarding} onOpenChange={setForwarding} />
      )}
      {deferred !== null && reminderDrawn && (
        <deferred.ReminderDialog message={message} open={reminding} onOpenChange={setReminding} />
      )}
      {author !== null && blockDrawn && (
        <BlockPersonDialog
          person={author}
          open={blocking}
          onOpenChange={setBlocking}
          onConfirm={() => {
            block(author);
          }}
        />
      )}
      {reportable !== null && deferred !== null && reportDrawn && (
        <deferred.ReportDialog
          subject={{ person: reportable, message }}
          open={reporting}
          onOpenChange={setReporting}
        />
      )}
      {confirmDrawn && (
        <DeleteDialog
          message={message}
          moderating={moderating}
          open={asking}
          onOpenChange={setAsking}
        />
      )}
    </>
  );
};
