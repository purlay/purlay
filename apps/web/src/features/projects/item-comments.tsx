/**
 * An item's comments (design §6.16; D-366): oldest first, a page at a time; each a text with its mentions drawn as chips — the
 * person's name, or "a former member" — and its links made clickable; edited by its author, deleted by its author or an admin.
 * The composer suggests people after `@`, keeps whom it picked as chips under the field, and sends each as `<@id>`.
 *
 * - **What is sent is what is counted**: the body with its `<@id>` tokens, trimmed, in characters (code points), as the
 *   contract counts it; a comment of only spaces or only invisible characters is said as it is typed.
 * - **Enter sends, Shift and Enter break the line**; the composer is disabled while it sends, so a double press is one comment.
 * - **A sent comment rises into its place** (`ui/arrival.ts`); the first page, and every page after it, does not.
 */
import { useId, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { WORK_ITEM_COMMENT_MAX, type WorkItemComment, type WorkspaceMember } from '@purlay/types';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { useArrivals } from '../../ui/arrival';
import { Avatar } from '../../ui/avatar';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { ConfirmDialog } from '../../ui/confirm-dialog';
import { EXTERNAL_LINK } from '../../ui/external-link';
import { IconButton } from '../../ui/icon-button';
import { Skeleton } from '../../ui/skeleton';
import { useToast } from '../../ui/toast';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { useWorkspaceRole } from '../settings/role';
import { useWorkspace } from '../shell/workspace';
import { useProjectsApi } from './projects-api';
import { characters } from './work-item-text';

const MENTION = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/gi;
const LINK = /(https?:\/\/[^\s<>]+[^\s<>.,;:!?)\]'"’”])/g;
const VISIBLE = /[^\s\p{Cf}]/u;
const FORMAT_CHARACTER = /\p{Cf}/u;
/** The `@` and what is typed after it, up to the caret: a mention being written. */
const TYPING_MENTION = /(?:^|\s)@([^\s@]{0,40})$/u;
const SUGGESTIONS_MAX = 6;

/** A name as a search compares it: no case, no marks, Turkish dotless and dotted i alike. */
export const foldName = (name: string): string =>
  name.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');

interface Picked {
  readonly id: string;
  readonly name: string;
}

/** The body as sent: each picked person's `@name` written as their token, the whole trimmed. */
export const serialise = (text: string, picked: readonly Picked[]): string => {
  let body = text;
  for (const person of [...picked].sort((a, b) => b.name.length - a.name.length))
    body = body.split(`@${person.name}`).join(`<@${person.id}>`);
  return body.trim();
};

/** What is wrong with a comment as it would be sent, said as it is typed; null when it can be sent or is empty. */
export const commentProblem = (t: Translate, text: string, body: string): string | null => {
  if (text === '') return null;
  if (!VISIBLE.test(body))
    return t(
      FORMAT_CHARACTER.test(text) ? 'projects.comments.invisible' : 'projects.comments.blank',
    );
  const count = characters(body);
  return count > WORK_ITEM_COMMENT_MAX
    ? t('projects.comments.tooLong', { max: WORK_ITEM_COMMENT_MAX, count })
    : null;
};

/** A comment's words with its mentions as chips and its links as links. */
const Body = ({
  body,
  members,
}: {
  readonly body: string;
  readonly members: readonly WorkspaceMember[];
}): React.JSX.Element => {
  const { t } = useI18n();
  const parts = body.split(MENTION);
  return (
    <p className="text-body break-words whitespace-pre-wrap text-ink">
      {parts.map((part, at) => {
        if (at % 2 === 1) {
          const person = members.find((member) => member.user.id === part)?.user;
          return (
            <span
              key={String(at)}
              className="rounded-sm bg-accent-subtle px-1 font-medium text-accent-text"
            >
              {`@${person?.displayName ?? t('projects.comments.former')}`}
            </span>
          );
        }
        return part.split(LINK).map((piece, inner) =>
          inner % 2 === 1 ? (
            <a
              key={`${String(at)}-${String(inner)}`}
              href={piece}
              {...EXTERNAL_LINK}
              className="text-accent-text underline"
            >
              {piece}
            </a>
          ) : (
            piece
          ),
        );
      })}
    </p>
  );
};

interface ComposerProps {
  readonly members: readonly WorkspaceMember[];
  readonly label: string;
  readonly initial?: string;
  readonly submitLabel: string;
  readonly onSend: (body: string) => Promise<boolean>;
  readonly onCancel?: () => void;
}

/** The field a comment is written in, new or edited: suggestions after `@`, the picked people as chips, Enter to send. */
export const Composer = ({
  members,
  label,
  initial = '',
  submitLabel,
  onSend,
  onCancel,
}: ComposerProps): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() =>
    initial.replace(MENTION, (_match, person: string) => {
      const name = members.find((member) => member.user.id === person)?.user.displayName;
      return name === undefined ? `<@${person}>` : `@${name}`;
    }),
  );
  const [picked, setPicked] = useState<readonly Picked[]>(() =>
    [...initial.matchAll(MENTION)].flatMap((match) => {
      const person = members.find((member) => member.user.id === match[1])?.user;
      return person === undefined ? [] : [{ id: person.id, name: person.displayName }];
    }),
  );
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const body = serialise(text, picked);
  const problem = commentProblem(t, text, body);
  const typing = TYPING_MENTION.exec(text.slice(0, caret));
  const query = typing === null ? null : foldName(typing[1] ?? '');
  const suggestions = useMemo(
    () =>
      query === null
        ? []
        : members
            .filter(
              (member) =>
                foldName(member.user.displayName).includes(query) ||
                foldName(member.user.username).includes(query),
            )
            .slice(0, SUGGESTIONS_MAX),
    [members, query],
  );
  const listing = suggestions.length > 0 && !closed;
  const chosen = suggestions[Math.min(active, suggestions.length - 1)];

  const pick = (member: WorkspaceMember): void => {
    if (typing === null) return;
    const start = caret - (typing[1] ?? '').length - 1;
    const inserted = `@${member.user.displayName} `;
    const next = text.slice(0, start) + inserted + text.slice(caret);
    setText(next);
    setPicked((was) =>
      was.some((person) => person.id === member.user.id)
        ? was
        : [...was, { id: member.user.id, name: member.user.displayName }],
    );
    const at = start + inserted.length;
    setCaret(at);
    requestAnimationFrame(() => {
      field.current?.setSelectionRange(at, at);
    });
  };

  const send = (): void => {
    if (busy || body === '' || problem !== null) return;
    setBusy(true);
    void onSend(body).then((sent) => {
      setBusy(false);
      if (sent) {
        setText('');
        setPicked([]);
      }
      field.current?.focus();
    });
  };

  // Only the people still named in the text are chips: one whose `@name` was deleted is no longer mentioned.
  const named = picked.filter((person) => text.includes(`@${person.name}`));
  return (
    <form
      className="relative flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <label htmlFor={id}>
        <VisuallyHidden>{label}</VisuallyHidden>
      </label>
      <textarea
        ref={field}
        id={id}
        rows={2}
        value={text}
        disabled={busy}
        placeholder={t('projects.comments.placeholder')}
        role="combobox"
        aria-expanded={listing}
        aria-controls={`${id}-people`}
        aria-autocomplete="list"
        aria-activedescendant={
          listing && chosen !== undefined ? `${id}-${chosen.user.id}` : undefined
        }
        aria-invalid={problem === null ? undefined : true}
        aria-describedby={`${id}-keys${problem === null ? '' : ` ${id}-problem`}`}
        onChange={(event) => {
          setText(event.target.value);
          setCaret(event.target.selectionStart);
          setActive(0);
          setClosed(false);
        }}
        onSelect={(event) => {
          setCaret(event.currentTarget.selectionStart);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (listing && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive((at) => (at + step + suggestions.length) % suggestions.length);
            return;
          }
          if (listing && (event.key === 'Enter' || event.key === 'Tab') && chosen !== undefined) {
            event.preventDefault();
            pick(chosen);
            return;
          }
          if (listing && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setClosed(true);
            return;
          }
          if (event.key === 'Escape' && onCancel !== undefined) {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
            return;
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            send();
          }
        }}
        className={cn(
          'field-sizing-content min-h-16 w-full resize-none rounded-lg border-hairline bg-table-page px-3 py-2 text-body text-ink placeholder:text-ink-placeholder max-narrow:text-title max-narrow:font-normal',
          problem === null ? 'border-table-border focus:border-border-strong' : 'border-danger',
        )}
      />
      <VisuallyHidden>
        <span id={`${id}-keys`}>{t('projects.comments.keys')}</span>
      </VisuallyHidden>
      {listing && (
        <ul
          id={`${id}-people`}
          role="listbox"
          aria-label={t('projects.comments.suggestions')}
          className="absolute inset-x-0 bottom-full z-popover mb-1 flex flex-col overflow-hidden rounded-lg border-hairline border-table-border bg-surface-100 py-1 shadow-float"
        >
          {suggestions.map((member, at) => (
            <li
              key={member.user.id}
              id={`${id}-${member.user.id}`}
              role="option"
              aria-selected={at === active}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(member);
              }}
              className={cn(
                'flex cursor-default items-center gap-2 px-3 py-1 text-body text-ink',
                at === active && 'bg-table-selected',
              )}
            >
              <Avatar size="sm" name={member.user.displayName} username={member.user.username} />
              <span className="truncate">{member.user.displayName}</span>
              <span className="truncate text-caption text-ink-muted">@{member.user.username}</span>
            </li>
          ))}
        </ul>
      )}
      {named.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label={t('projects.comments.suggestions')}>
          {named.map((person) => (
            <li
              key={person.id}
              className="rounded-sm bg-accent-subtle px-1 text-caption font-medium text-accent-text"
            >
              {`@${person.name}`}
            </li>
          ))}
        </ul>
      )}
      {problem !== null && (
        <p id={`${id}-problem`} role="alert" className="text-caption text-table-danger-text">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel !== undefined && (
          <Button variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={body === '' || problem !== null}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
};

const CommentRow = ({
  comment,
  members,
  arrival,
}: {
  readonly comment: WorkItemComment;
  readonly members: readonly WorkspaceMember[];
  readonly arrival: ReturnType<ReturnType<typeof useArrivals>>;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const role = useWorkspaceRole();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const author = members.find((member) => member.user.id === comment.authorId)?.user;
  const mine = comment.authorId === user.id;
  const mayDelete = mine || role === 'owner' || role === 'admin';
  const time = format.time(comment.createdAt, new Date());
  const reread = (): Promise<void> =>
    client.invalidateQueries({
      queryKey: [...keys.workItems(workspace.id), 'comments', comment.itemId],
    });
  return (
    <li {...arrival} className="group flex gap-3 rounded-lg px-1 py-2 data-arrived:animate-arrive">
      {author === undefined ? (
        <span aria-hidden="true" className="size-avatar shrink-0 rounded-pill bg-surface-200" />
      ) : (
        <Avatar name={author.displayName} username={author.username} />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-label text-ink">
            {author?.displayName ??
              (comment.authorId === null
                ? t('projects.comments.unknownAuthor')
                : t('projects.comments.former'))}
          </span>
          <time dateTime={comment.createdAt} className="text-caption text-ink-muted tabular-nums">
            {time}
          </time>
          {comment.editedAt !== null && (
            <span className="text-caption text-ink-muted">{t('projects.comments.edited')}</span>
          )}
          <span className="ml-auto flex opacity-0 transition-opacity duration-hover ease-standard group-focus-within:opacity-100 group-hover:opacity-100 max-narrow:opacity-100">
            {mine && comment.kind === 'comment' && !editing && (
              <IconButton
                size="tool"
                label={t('projects.comments.editOf', { time })}
                glyph="edit"
                onClick={() => {
                  setEditing(true);
                }}
              />
            )}
            {mayDelete && comment.kind === 'comment' && (
              <IconButton
                size="tool"
                label={t('projects.comments.deleteOf', { time })}
                glyph="delete"
                onClick={() => {
                  setAsking(true);
                }}
              />
            )}
          </span>
        </div>
        {editing ? (
          <Composer
            members={members}
            label={t('projects.comments.editLabel')}
            initial={comment.body}
            submitLabel={t('projects.items.save')}
            onCancel={() => {
              setEditing(false);
            }}
            onSend={async (body) => {
              try {
                await api.updateComment(workspace.id, comment.id, body);
                setEditing(false);
                await reread();
                return true;
              } catch (failure) {
                show({ message: `${t('projects.comments.updateFailed')} ${describe(failure)}` });
                return false;
              }
            }}
          />
        ) : (
          <Body body={comment.body} members={members} />
        )}
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('projects.comments.deleteTitle')}
        description={t('projects.comments.deleteBody')}
        confirmLabel={t('projects.items.delete')}
        confirmGlyph="delete"
        onConfirm={() => {
          void api
            .deleteComment(workspace.id, comment.id)
            .then(reread)
            .catch((failure: unknown) => {
              show({ message: `${t('projects.comments.deleteFailed')} ${describe(failure)}` });
            });
        }}
      />
    </li>
  );
};

const ItemComments = ({
  itemId,
  members,
}: {
  readonly itemId: string;
  readonly members: readonly WorkspaceMember[];
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const key = [...keys.workItems(workspace.id), 'comments', itemId] as const;
  const pages = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam, signal }) => api.itemComments(workspace.id, itemId, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const comments = useMemo(
    () => (pages.data?.pages ?? []).flatMap((page) => page.data),
    [pages.data],
  );
  const arrival = useArrivals(
    pages.data === undefined ? undefined : comments.map((comment) => comment.id),
    itemId,
  );
  return (
    <section aria-labelledby={`comments-${itemId}`} className="flex flex-col gap-3">
      <h3 id={`comments-${itemId}`} className="text-caption font-semibold text-ink-muted">
        {t('projects.comments.title')}
      </h3>
      {pages.isPending ? (
        <Skeleton />
      ) : pages.isError && pages.data === undefined ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-caption text-table-danger-text">
            {`${t('projects.comments.error')}. ${describe(pages.error)}`}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              void pages.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : comments.length === 0 ? (
        <p className="text-caption text-ink-muted">{t('projects.comments.empty')}</p>
      ) : (
        <ul className="flex flex-col">
          {comments.map((comment) => (
            <CommentRow
              key={comment.id}
              comment={comment}
              members={members}
              arrival={arrival(comment.id)}
            />
          ))}
        </ul>
      )}
      {pages.hasNextPage && (
        <Button
          variant="ghost"
          busy={pages.isFetchingNextPage}
          onClick={() => {
            void pages.fetchNextPage();
          }}
        >
          {t('projects.comments.more')}
        </Button>
      )}
      <Composer
        members={members}
        label={t('projects.comments.field')}
        submitLabel={t('projects.comments.send')}
        onSend={async (body) => {
          try {
            await api.createComment(workspace.id, itemId, body);
            await client.invalidateQueries({ queryKey: key });
            void client.invalidateQueries({
              queryKey: [...keys.workItems(workspace.id), 'follow', itemId],
            });
            return true;
          } catch (failure) {
            show({ message: `${t('projects.comments.failed')} ${describe(failure)}` });
            return false;
          }
        }}
      />
    </section>
  );
};

export default ItemComments;
