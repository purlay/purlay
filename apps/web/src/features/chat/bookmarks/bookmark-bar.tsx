/**
 * A channel's bookmarks, in a row under its header (D-218): the runbook, the dashboard, the repository —
 * one click away for everyone who can see the channel.
 *
 * - **What the server says** (`GET …/bookmarks`), kept current by `BOOKMARKS_UPDATED`. An add is shown
 *   when the server has it; a removal is taken off at once and put back if refused. A list that could
 *   not be read says so, with Retry, rather than passing for an empty one.
 * - **Members change it**: Add a bookmark, and × on a chip, are a member's; anyone else who can see the
 *   channel reads the row, and sees nothing at all when it is empty.
 * - **Under a finger no × is drawn** over the chip's glyph: a chip held still opens a sheet (D-539) that
 *   copies its link or removes it, by name. The button stays for a screen reader.
 * - **Undo** for a removal: the toast adds the same address and name back.
 * - A chip opens its address in a new tab, without telling the site where it came from.
 */
import { useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BookmarkList, Channel, ChannelBookmark } from '@purlay/types';
import { BOOKMARK_TITLE_MAX, BOOKMARKS_MAX } from '@purlay/types';
import { Icon } from '../../../components/icon';
import { useApi } from '../../../data/api-provider';
import { useContentPorts } from '../../content/content-ports';
import { withoutPassword } from '../../../data/address-with-password';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { captureAccess } from '../../../data/access-revision';
import { begunDraft, useBegunDraft } from '../../../data/use-begun-draft';
import { useI18n } from '../../../i18n/i18n-provider';
import { ActionSheet } from '../../../ui/action-sheet';
import { useArrivals, type ArrivalProps } from '../../../ui/arrival';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { CancelBegun } from '../../../ui/cancel-begun';
import { cn } from '../../../ui/cn';
import { Dialog } from '../../../ui/dialog';
import { perOpening, useStillHere } from '../../../ui/per-opening';
import { TextField } from '../../../ui/text-field';
import { useToast } from '../../../ui/toast';
import { MenuItem } from '../../../ui/menu';
import { PRESS_AREA } from '../../../ui/press-area';
import { useSession } from '../../session/session';
import { bookmarkTitle, bookmarkUrl } from './bookmark-input';
import { EXTERNAL_LINK } from '../../../ui/external-link';
import { useHeld } from './use-held';

interface Added {
  readonly url: string;
  readonly title: string;
}

/** A bookmark begun and not added, by channel (D-520); an address with a password in it is asked for again. */
const NEW_BOOKMARK = begunDraft<{ readonly address: string; readonly title: string }>({
  keeps: ['address', 'title'],
  mayKeep: withoutPassword,
});
const LABELS = { address: 'bookmarks.url', title: 'bookmarks.name' } as const;
const EMPTY = { address: '', title: '' };

const AddBookmarkForm = ({
  channel,
  open,
  onOpenChange,
  onAdd,
}: {
  readonly channel: Channel;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onAdd: (input: Added) => Promise<void>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const formId = useId();
  const begun = useBegunDraft(NEW_BOOKMARK, {
    userId: useSession().user.id,
    about: channel.id,
    empty: EMPTY,
  });
  const { address, title } = begun.draft;
  const field = useRef<HTMLInputElement>(null);
  const stillHere = useStillHere();
  const [problem, setProblem] = useState<{ field: 'url' | 'form'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    const url = bookmarkUrl(address);
    if (url === null) {
      setProblem({ field: 'url', message: t('bookmarks.invalidUrl') });
      return;
    }
    setBusy(true);
    setProblem(null);
    const making = begun.press();
    try {
      await onAdd({ url, title: bookmarkTitle(title, url) });
      making.made();
      if (stillHere()) onOpenChange(false);
    } catch (failure) {
      setBusy(false);
      if (isApiError(failure) && failure.code === 'VALIDATION_FAILED') {
        setProblem({ field: 'url', message: t('bookmarks.invalidUrl') });
      } else if (isApiError(failure) && failure.code === 'BOOKMARKS_LIMIT') {
        setProblem({ field: 'form', message: t('bookmarks.full', { max: BOOKMARKS_MAX }) });
      } else {
        setProblem({ field: 'form', message: `${t('bookmarks.addFailed')} ${describe(failure)}` });
      }
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('bookmarks.add')}
      description={t('bookmarks.addBody', { channel: channel.name ?? '' })}
      closeLabel={t('common.close')}
      footer={
        <>
          <CancelBegun
            begun={begun}
            onClose={() => {
              onOpenChange(false);
            }}
          />
          <Button type="submit" form={formId} variant="primary" busy={busy}>
            {t('bookmarks.add')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          void submit(event);
        }}
        className="flex flex-col gap-4"
      >
        <TextField
          ref={field}
          label={t('bookmarks.url')}
          type="url"
          inputMode="url"
          placeholder="https://"
          value={address}
          required
          autoComplete="off"
          spellCheck={false}
          {...(problem?.field === 'url' ? { error: problem.message } : {})}
          onChange={(event) => {
            begun.change({ address: event.target.value });
          }}
        />
        <BegunNotice
          back={begun.back}
          notKept={begun.notKept.map((name) => t(LABELS[name]))}
          onClear={() => {
            begun.clear();
            setProblem(null);
            field.current?.focus();
          }}
        />
        <TextField
          label={t('bookmarks.name')}
          hint={t('bookmarks.nameHint')}
          value={title}
          maxLength={BOOKMARK_TITLE_MAX}
          autoComplete="off"
          onChange={(event) => {
            begun.change({ title: event.target.value });
          }}
        />
        {problem?.field === 'form' && (
          <p role="alert" className="text-label text-danger-text">
            {problem.message}
          </p>
        )}
      </form>
    </Dialog>
  );
};

const AddBookmarkDialog = perOpening(AddBookmarkForm);

const Chip = ({
  bookmark,
  onRemove,
  arrival,
}: {
  readonly bookmark: ChannelBookmark;
  readonly onRemove: (() => void) | null;
  /** Drawn arriving once when it was just added; the channel's bookmarks there on opening do not arrive. */
  readonly arrival: ArrivalProps;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { show } = useToast();
  const { copy } = useContentPorts();
  const link = useRef<HTMLAnchorElement>(null);
  const held = useHeld(onRemove !== null);
  return (
    <li
      {...arrival}
      className="group/chip relative flex shrink-0 items-center rounded-pill border-hairline border-border-subtle bg-surface-050 transition-colors duration-hover ease-standard hover:bg-surface-200 data-arrived:animate-arrive"
    >
      <a
        ref={link}
        href={bookmark.url}
        {...EXTERNAL_LINK}
        title={bookmark.url}
        draggable={held.handlers === null}
        {...held.handlers}
        className={cn(
          'flex max-w-field items-center gap-1 rounded-pill px-3 py-1 text-label text-ink',
          // A held finger is this chip's: no selection and no callout of the browser's own over the sheet.
          onRemove !== null && 'held-by-finger',
          PRESS_AREA,
        )}
      >
        {/* The × takes this glyph's place under the pointer or focus, so the chip never changes width. */}
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex size-icon-md shrink-0 items-center justify-center text-ink-subtle',
            onRemove !== null &&
              'group-focus-within/chip:invisible group-hover/chip:invisible touch-only:group-focus-within/chip:visible',
          )}
        >
          <Icon name="link" size="sm" />
        </span>
        <span className="truncate">{bookmark.title}</span>
      </a>
      {onRemove !== null && (
        <button
          type="button"
          aria-label={t('bookmarks.removeOf', { name: bookmark.title })}
          onClick={onRemove}
          className="absolute inset-y-0 left-3 z-raised my-auto hidden size-icon-md items-center justify-center rounded-pill text-ink-muted hover:text-ink focus-visible:flex group-hover/chip:flex group-focus-within/chip:flex touch-only:pointer-events-none touch-only:flex touch-only:opacity-0"
        >
          <Icon name="close" size="sm" />
        </button>
      )}
      {onRemove !== null && held.asked && (
        <ActionSheet
          title={bookmark.title}
          open={held.open}
          onClose={held.close}
          onClosed={() => {
            held.closed();
            link.current?.focus();
          }}
        >
          <MenuItem
            glyph="invite"
            withinPress
            onSelect={() => {
              copy(bookmark.url).then(
                () => {
                  show({ message: t('rowMenu.linkCopied') });
                },
                () => {
                  show({ message: t('failure.copy'), tone: 'error' });
                },
              );
            }}
          >
            {t('rowMenu.copyLink')}
          </MenuItem>
          <MenuItem glyph="delete" tone="danger" onSelect={onRemove}>
            {t('bookmarks.removeOf', { name: bookmark.title })}
          </MenuItem>
        </ActionSheet>
      )}
    </li>
  );
};

export const BookmarkBar = ({
  channel,
}: {
  readonly channel: Channel;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const [adding, setAdding] = useState(false);
  const key = keys.bookmarks(channel.id);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.bookmarks(channel.id, signal),
  });
  const member = channel.state !== null;
  const bookmarks = query.data ?? [];
  const arrival = useArrivals(query.data?.map((bookmark) => bookmark.id));
  const stillCurrent = captureAccess(client, key);

  const add = async (input: Added): Promise<void> => {
    if (!stillCurrent()) return;
    const added = await api.addBookmark(channel.id, input);
    if (!stillCurrent()) return;
    client.setQueryData<BookmarkList>(key, (held = []) =>
      held.some((each) => each.id === added.id) ? held : [...held, added],
    );
  };

  const remove = (bookmark: ChannelBookmark): void => {
    if (!stillCurrent()) return;
    client.setQueryData<BookmarkList>(key, (held = []) =>
      held.filter((each) => each.id !== bookmark.id),
    );
    api.removeBookmark(channel.id, bookmark.id).then(
      () => {
        if (!stillCurrent()) return;
        show({
          message: t('bookmarks.removed', { name: bookmark.title }),
          actionLabel: t('common.undo'),
          onAction: () => {
            add({ url: bookmark.url, title: bookmark.title }).catch((failure: unknown) => {
              show({ message: `${t('bookmarks.addFailed')} ${describe(failure)}` });
            });
          },
        });
      },
      (failure: unknown) => {
        if (!stillCurrent()) return;
        // Put back as the server has it: removed by someone else meanwhile is still removed.
        void client.invalidateQueries({ queryKey: key, exact: true });
        // Already gone is what was asked for.
        if (isApiError(failure) && failure.code === 'BOOKMARK_NOT_FOUND') return;
        show({ message: `${t('bookmarks.removeFailed')} ${describe(failure)}` });
      },
    );
  };

  // A list nobody could read is not an empty one: said, with Retry, to members and readers alike.
  const unread = query.isError && query.data === undefined;
  // Nothing to read and nothing this person may add: no row at all.
  if (query.isPending || (bookmarks.length === 0 && !member && !unread)) return null;

  return (
    <nav
      aria-label={t('bookmarks.label')}
      // With nothing pinned the row is only the way to add one: no line of its own under the header's, and less height (D-362).
      className={cn(
        'flex shrink-0 items-center gap-2 px-4',
        bookmarks.length > 0 || unread ? 'border-b-hairline border-border-subtle py-2' : 'py-1',
      )}
    >
      {/* The chips scroll on their own, so a long row never pushes "Add a bookmark" out of sight. */}
      {bookmarks.length > 0 && (
        // Room for a finger's press area, which a row that scrolls would cut off; nothing drawn moves.
        <ul className="flex min-w-0 items-center gap-2 overflow-x-auto coarse:-my-3 coarse:py-3">
          {bookmarks.map((bookmark) => (
            <Chip
              key={bookmark.id}
              arrival={arrival(bookmark.id)}
              bookmark={bookmark}
              onRemove={
                member
                  ? (): void => {
                      remove(bookmark);
                    }
                  : null
              }
            />
          ))}
        </ul>
      )}
      {unread && (
        <p
          role="alert"
          className="flex min-w-0 items-center gap-2 py-1 text-label text-danger-text"
        >
          <Icon name="failed" size="sm" />
          {t('bookmarks.loadFailed')}
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className="underline"
            aria-disabled={query.isFetching || undefined}
            data-waiting={query.isFetching ? '' : undefined}
            onClick={() => {
              if (!query.isFetching) void query.refetch();
            }}
          >
            {t('common.retry')}
          </button>
        </p>
      )}
      {member && !unread && bookmarks.length < BOOKMARKS_MAX && (
        <>
          <button
            type="button"
            onClick={() => {
              setAdding(true);
            }}
            className={cn(
              'flex shrink-0 items-center gap-1 rounded-pill px-2 py-1 text-label text-ink-muted transition-colors duration-hover ease-standard hover:bg-surface-200 hover:text-ink',
              PRESS_AREA,
            )}
          >
            <Icon name="add" size="sm" />
            {t('bookmarks.add')}
          </button>
          <AddBookmarkDialog channel={channel} open={adding} onOpenChange={setAdding} onAdd={add} />
        </>
      )}
    </nav>
  );
};
