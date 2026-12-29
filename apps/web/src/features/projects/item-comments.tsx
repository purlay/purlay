/**
 * An item's comments (design §6.16; D-366): oldest first, a page at a time; each a text with its mentions drawn as chips — the
 * person's name, or "a former member" — and its links made clickable; edited by its author, deleted by its author or an admin.
 * The composer suggests people after `@`, keeps whom it picked as chips under the field, and sends each as `<@id>`.
 *
 * - **What is sent is what is counted**: the body with its `<@id>` tokens, trimmed, in characters (code points), as the
 *   contract counts it; a comment of only spaces or only invisible characters is said as it is typed.
 * - **Enter sends, Shift and Enter break the line**; while it sends the composer takes no writing and its Comment no
 *   press, both keeping the focus, so a double press is one comment.
 * - **A sent comment rises into its place** (`ui/arrival.ts`); the first page, and every page after it, does not.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  useInfiniteQuery,
  useQueryClient,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { plainItemReferences } from '@purlay/markdown';
import {
  WORK_ITEM_COMMENT_MAX,
  type User,
  type WorkItemComment,
  type WorkspaceMember,
} from '@purlay/types';
import { keys } from '../../data/keys';
import { useRoute } from '../../router/router-provider';
import { commentInSearch, withoutComment } from '../../router/project-addresses';
import { focusOnArrival } from '../../ui/ask-for-focus';
import { useReducedMotion } from '../../ui/reduced-motion';
import { ItemReference } from '../content/references/item-reference';
import { useClientStorage } from '../../data/storage-provider';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { useArrivals } from '../../ui/arrival';
import { cn } from '../../ui/cn';
import { EXTERNAL_LINK } from '../../ui/external-link';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { useWorkToast, requestDetail } from './parts/work-toast';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { highlighted } from '../../ui/highlighted';
import { systemClock } from '../../system-clock';
import { useSession } from '../session/session';
import { commentDrafts, type PickedPerson } from './comment-drafts';
import { useWorkspaceRole } from '../settings/role';
import { useWorkspace } from '../shell/workspace';
import { useCanEditProjects, useDescribeWorkFailure, useProjectsApi } from './projects-api';
import { characters } from './work-item-text';
import { peopleMatching } from './person-match';
import { Face } from './parts/face';
import { BAND_PRESS, WorkButton, WorkIconButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import { WorkConfirmDialog } from './parts/work-dialog';

const MENTION = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/gi;
const LINK = /(https?:\/\/[^\s<>]+[^\s<>.,;:!?)\]'"’”])/g;
const VISIBLE = /[^\s\p{Cf}]/u;
const FORMAT_CHARACTER = /\p{Cf}/u;
/** The `@` and what is typed after it, up to the caret: a mention being written. */
const TYPING_MENTION = /(?:^|\s)@([^\s@]{0,40})$/u;
const SUGGESTIONS_MAX = 6;

/**
 * The members offered for what was typed after `@`, best first (`personMatchRank`, as the assignee picker finds them); members
 * keep their order within each rank.
 */
export const rankedMembers = (
  members: readonly WorkspaceMember[],
  typed: string,
): readonly WorkspaceMember[] =>
  peopleMatching(members, typed, (member) => member.user).slice(0, SUGGESTIONS_MAX);

/** The body as sent: each picked person's `@name` written as their token, the whole trimmed. */
const serialise = (text: string, picked: readonly PickedPerson[]): string => {
  let body = text;
  for (const person of [...picked].sort((a, b) => b.name.length - a.name.length))
    body = body.split(`@${person.name}`).join(`<@${person.id}>`);
  return body.trim();
};

/** What is wrong with a comment as it would be sent, said as it is typed; null when it can be sent or is empty. */
const commentProblem = (t: Translate, text: string, body: string): string | null => {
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

/** A run of a comment's words, its mentions as chips and its links as links. */
const Words = ({
  text,
  people,
  at,
}: {
  readonly text: string;
  readonly people: readonly User[];
  readonly at: number;
}): React.ReactNode => {
  const { t } = useI18n();
  return text.split(MENTION).map((part, index) => {
    if (index % 2 === 1) {
      const person = people.find((each) => each.id === part);
      return (
        <span
          key={`${String(at)}-${String(index)}`}
          className="inline-flex items-center rounded-check bg-pill-blue-bg px-1-25 font-medium text-pill-blue-ink"
        >
          {`@${person === undefined ? t('projects.comments.former') : person.displayName}`}
        </span>
      );
    }
    return part.split(LINK).map((piece, inner) =>
      inner % 2 === 1 ? (
        <a
          key={`${String(at)}-${String(index)}-${String(inner)}`}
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
  });
};

/**
 * A comment's words: its references to items as chips drawn for the reader (D-391; a comment is plain text, so read with the
 * plain spelling), and between them its mentions and links.
 */
const Body = ({
  body,
  people,
}: {
  readonly body: string;
  readonly people: readonly User[];
}): React.JSX.Element => {
  const parts: React.ReactNode[] = [];
  const references = plainItemReferences(body);
  let from = 0;
  for (const reference of references) {
    parts.push(
      <Words
        key={`w${String(from)}`}
        text={body.slice(from, reference.start)}
        people={people}
        at={from}
      />,
      <ItemReference
        key={`r${String(reference.start)}`}
        id={reference.id}
        label={reference.label}
      />,
    );
    from = reference.end;
  }
  parts.push(<Words key={`w${String(from)}`} text={body.slice(from)} people={people} at={from} />);
  return (
    // A comment that holds a chip reads in the 24px line, as a message does: a 20px chip in a 20px line would grow it, and
    // chips on two wrapped lines would touch.
    <p
      className={cn(
        'm-0 mt-0-5 break-words whitespace-pre-wrap text-ink',
        references.length === 0 ? 'text-comment' : 'text-prose',
      )}
    >
      {parts}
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
  /**
   * Whose words on which item are kept while they are not sent (`comment-drafts.ts`), through Escape, Close, another item and
   * a reload: a new comment's, never an edit's.
   */
  readonly keptFor?: { readonly userId: string; readonly itemId: string };
  /** Escape in a field that holds words: the focus leaves it for the panel, which stays open (r2 M2). */
  readonly onLeave?: () => void;
}

/** Writes an `@` at the caret; refused, and still focused, while the comment is on its way. */
const MentionButton = ({
  busy,
  onPress,
}: {
  readonly busy: boolean;
  readonly onPress: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) onPress();
      }}
      // Pressed over a control's 32 high, a finger's 44 on a phone, where it is drawn as tall as the row's 40px Comment beside
      // it: its press, like Comment's, reaches 2px above and below the row, never sideways onto it (G0a audit B4).
      className={cn(
        BAND_PRESS,
        'inline-flex items-center gap-1 rounded-sm after:-inset-x-0-5 hover:text-ink max-phone:h-10',
        'aria-disabled:cursor-not-allowed aria-disabled:text-disabled-ink',
      )}
    >
      <WorkGlyph name="mentions" size="sm" />
      {t('projects.comments.mention')}
    </button>
  );
};

/** The field a comment is written in, new or edited: suggestions after `@`, the picked people as chips, Enter to send. */
const Composer = ({
  members,
  label,
  initial = '',
  submitLabel,
  onSend,
  onCancel,
  keptFor,
  onLeave,
}: ComposerProps): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const storage = useClientStorage();
  const drafts = useMemo(() => commentDrafts(storage), [storage]);
  const [kept] = useState(() =>
    keptFor === undefined ? undefined : drafts.read(keptFor.userId, keptFor.itemId),
  );
  const [text, setText] = useState(
    () =>
      kept?.text ??
      initial.replace(MENTION, (_match, person: string) => {
        const name = members.find((member) => member.user.id === person)?.user.displayName;
        return name === undefined ? `<@${person}>` : `@${name}`;
      }),
  );
  const [picked, setPicked] = useState<readonly PickedPerson[]>(
    () =>
      kept?.picked ??
      [...initial.matchAll(MENTION)].flatMap((match) => {
        const person = members.find((member) => member.user.id === match[1])?.user;
        return person === undefined ? [] : [{ id: person.id, name: person.displayName }];
      }),
  );
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  // Where the caret goes once the text a pick or the Mention button wrote is in the field: put there in the same commit,
  // before the next key is read, so what is typed right after lands after the name and in order (never a frame later).
  const placeCaret = useRef<number | null>(null);
  // Where the space a pick wrote after the name ends: a space typed there next is that one, not a second.
  const spaceAfterPick = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = placeCaret.current;
    if (at === null) return;
    placeCaret.current = null;
    field.current?.focus();
    field.current?.setSelectionRange(at, at);
  }, [text]);
  // The words are kept as they are typed, so whatever takes the panel away (Escape, Close, another item) finds them kept.
  const keptUser = keptFor?.userId;
  const keptItem = keptFor?.itemId;
  useEffect(() => {
    if (keptUser === undefined || keptItem === undefined) return;
    if (text === '') drafts.drop(keptUser, keptItem);
    else drafts.keep(keptUser, keptItem, { text, picked });
  }, [drafts, keptUser, keptItem, text, picked]);
  const body = serialise(text, picked);
  const problem = commentProblem(t, text, body);
  const typing = TYPING_MENTION.exec(text.slice(0, caret));
  const query = typing === null ? null : (typing[1] ?? '');
  const suggestions = useMemo(
    () => (query === null ? [] : rankedMembers(members, query)),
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
    placeCaret.current = at;
    spaceAfterPick.current = at;
  };

  const send = (): void => {
    if (body === '') {
      field.current?.focus();
      return;
    }
    if (busy || problem !== null) return;
    setBusy(true);
    void onSend(body).then((sent) => {
      setBusy(false);
      if (sent) {
        // Forgotten here as well as by the emptied field: a panel closed while the comment was on its way is gone by now.
        if (keptFor !== undefined) drafts.drop(keptFor.userId, keptFor.itemId);
        setText('');
        setPicked([]);
      }
      focusOnArrival(field.current);
    });
  };

  // Only the people still named in the text are chips: one whose `@name` was deleted is no longer mentioned.
  const named = picked.filter((person) => text.includes(`@${person.name}`));
  return (
    <form
      className="relative mt-4 rounded-xl border-hairline border-field-edge border-b-field-edge-bottom bg-field px-3 py-3 transition duration-hover ease-standard hover:border-field-edge-hover hover:border-b-field-edge-bottom focus-within:border-accent focus-within:bg-table-surface focus-within:shadow-comment-focus"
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
        readOnly={busy}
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
          const pickedSpace = spaceAfterPick.current;
          spaceAfterPick.current = null;
          if (
            event.key === ' ' &&
            pickedSpace !== null &&
            event.currentTarget.selectionStart === pickedSpace &&
            event.currentTarget.selectionEnd === pickedSpace
          ) {
            event.preventDefault();
            return;
          }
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
          // The first Escape leaves a field that holds words; the panel closes on the next, as it does from anywhere in it.
          if (event.key === 'Escape' && text !== '' && onLeave !== undefined) {
            event.preventDefault();
            onLeave();
            return;
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            send();
          }
        }}
        className="block field-sizing-content min-h-composer-field w-full resize-none bg-transparent p-0-5 text-comment text-ink outline-none placeholder:text-ink-tertiary"
      />
      <VisuallyHidden>
        <span id={`${id}-keys`}>{t('projects.comments.keys')}</span>
      </VisuallyHidden>
      {listing && (
        <ul
          id={`${id}-people`}
          role="listbox"
          aria-label={t('projects.comments.suggestions')}
          className="absolute inset-x-0 bottom-full z-popover m-0 mb-1 flex list-none flex-col overflow-hidden rounded-popover card-edge-forced bg-table-surface p-1 shadow-float-edge"
        >
          {suggestions.map((member, at) => (
            <li
              key={member.user.id}
              id={`${id}-${member.user.id}`}
              role="option"
              aria-selected={at === active}
              {...highlighted(at === active)}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(member);
              }}
              className={cn(
                'reached-forced flex h-control cursor-default items-center gap-2 rounded-md px-3 text-control font-normal text-ink coarse:h-touch',
                at === active && 'bg-table-hover',
              )}
            >
              <Face name={member.user.displayName} username={member.user.username} size="sm" />
              <span className="truncate">{member.user.displayName}</span>
              <span className="truncate text-fine text-ink-tertiary">@{member.user.username}</span>
            </li>
          ))}
        </ul>
      )}
      {named.length > 0 && (
        <ul
          className="m-0 mt-1 flex list-none flex-wrap gap-1 p-0"
          aria-label={t('projects.comments.suggestions')}
        >
          {named.map((person) => (
            <li
              key={person.id}
              className="inline-flex items-center rounded-check bg-pill-blue-bg px-1-25 text-pill text-pill-blue-ink"
            >
              {`@${person.name}`}
            </li>
          ))}
        </ul>
      )}
      {problem !== null && (
        <p id={`${id}-problem`} role="alert" className="m-0 mt-1 text-meta text-pill-red-ink">
          {problem}
        </p>
      )}
      <div className="mt-1 flex items-center gap-2 text-fine-loose text-ink-tertiary">
        <MentionButton
          busy={busy}
          onPress={() => {
            const at = field.current?.selectionStart ?? text.length;
            const before = text.slice(0, at);
            const insert = before === '' || /\s$/u.test(before) ? '@' : ' @';
            const next = before + insert + text.slice(at);
            setText(next);
            setClosed(false);
            const caretAt = at + insert.length;
            setCaret(caretAt);
            placeCaret.current = caretAt;
          }}
        />
        <span className="ml-auto flex items-center gap-2">
          {onCancel !== undefined && (
            <WorkButton tier="ghost" height="small" press="grown" onClick={onCancel}>
              {t('common.cancel')}
            </WorkButton>
          )}
          <WorkButton
            type="submit"
            tier="primary"
            height="small"
            press="grown"
            aria-busy={busy || undefined}
            disabled={problem !== null}
            waiting={busy}
          >
            {submitLabel}
          </WorkButton>
        </span>
      </div>
    </form>
  );
};

const CommentRow = ({
  comment,
  members,
  people,
  arrival,
  landed,
  canEdit,
}: {
  readonly comment: WorkItemComment;
  readonly members: readonly WorkspaceMember[];
  readonly people: readonly User[];
  readonly arrival: ReturnType<ReturnType<typeof useArrivals>>;
  /** An address pointed at this comment, a moment ago. */
  readonly landed: boolean;
  readonly canEdit: boolean;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const role = useWorkspaceRole();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const author = people.find((person) => person.id === comment.authorId);
  // A guest writes nothing in projects: no comment of theirs to change, none of others' to delete.
  const mine = canEdit && comment.authorId === user.id;
  const mayDelete = canEdit && (mine || role === 'owner' || role === 'admin');
  const time = format.time(comment.createdAt, systemClock.now());
  const reread = (): Promise<void> =>
    client.invalidateQueries({
      queryKey: [...keys.workItems(workspace.id), 'comments', comment.itemId],
    });
  return (
    <li
      {...arrival}
      id={`comment-${comment.id}`}
      data-landed={landed ? '' : undefined}
      className="group flex list-none gap-3 rounded-md data-arrived:animate-arrive data-landed:bg-warning-subtle"
    >
      {author === undefined ? (
        <span aria-hidden="true" className="size-face-md shrink-0 rounded-pill bg-surface-well" />
      ) : (
        <Face name={author.displayName} username={author.username} size="lg" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2 text-control font-semibold">
          <span className="truncate text-ink">
            {author?.displayName ??
              (comment.authorId === null
                ? t('projects.comments.unknownAuthor')
                : t('projects.comments.former'))}
          </span>
          <time dateTime={comment.createdAt} className="text-fine text-ink-tertiary tabular-nums">
            {time}
          </time>
          {comment.editedAt !== null && (
            <span className="text-fine font-normal text-ink-tertiary">
              {t('projects.comments.edited')}
            </span>
          )}
          <span className="ml-auto flex self-center opacity-0 transition-opacity duration-hover ease-standard group-focus-within:opacity-100 group-hover:opacity-100 max-narrow:opacity-100">
            {mine && comment.kind === 'comment' && !editing && (
              <WorkIconButton
                size="xs"
                glyphSize="sm"
                label={t('projects.comments.editOf', { time })}
                glyph="edit"
                onClick={() => {
                  setEditing(true);
                }}
              />
            )}
            {mayDelete && comment.kind === 'comment' && (
              <WorkIconButton
                size="xs"
                glyphSize="sm"
                label={t('projects.comments.deleteOf', { time })}
                glyph="trash"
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
                show({
                  message: `${t('projects.comments.updateFailed')} ${describe(failure)}`,
                  ...requestDetail(t, failure),
                });
                return false;
              }
            }}
          />
        ) : (
          <Body body={comment.body} people={people} />
        )}
      </div>
      <WorkConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('projects.comments.deleteTitle')}
        description={t('projects.comments.deleteBody')}
        confirmLabel={t('projects.items.delete')}
        confirmGlyph="trash"
        onConfirm={() => {
          void api
            .deleteComment(workspace.id, comment.id)
            .then(reread)
            .catch((failure: unknown) => {
              show({
                message: `${t('projects.comments.deleteFailed')} ${describe(failure)}`,
                ...requestDetail(t, failure),
              });
            });
        }}
      />
    </li>
  );
};

/** The item's making, as the first line of its activity: who made it and when. */
const Created = ({
  by,
  at,
  people,
}: {
  readonly by: string | null;
  readonly at: string;
  readonly people: readonly User[];
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const maker = people.find((person) => person.id === by);
  const name =
    maker?.displayName ??
    (by === null ? t('projects.comments.unknownAuthor') : t('projects.comments.former'));
  const day = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(
    new Date(at),
  );
  const [before = '', after = ''] = t('projects.panel.created', {
    name: '\u0000',
    date: day,
  }).split('\u0000');
  return (
    <li className="flex list-none items-center gap-3 pl-1 text-control font-normal text-ink-tertiary">
      <span aria-hidden="true" className="grid w-5 place-items-center text-ink-faint">
        <WorkGlyph name="edit" size="sm" />
      </span>
      <span>
        {before}
        <b className="font-medium text-ink-secondary">{name}</b>
        {after}
      </span>
    </li>
  );
};

/** How long a comment an address pointed at stays marked. */
const LANDED_MS = 2_000;

/**
 * The comment an address points at (`&comment=`, from an item's "Mentioned in", D-395): the pages are read until it is among
 * them, it is scrolled to and marked for a moment, and the address drops it, so the panel closed and opened again does not
 * scroll again. A comment that is gone (deleted since) is no error: the address only drops it.
 */
export const useLandedComment = (
  comments: readonly WorkItemComment[],
  pages: Pick<UseInfiniteQueryResult, 'isPending' | 'isFetching' | 'hasNextPage' | 'fetchNextPage'>,
): string | null => {
  const { search, pathname, navigate } = useRoute();
  const reduced = useReducedMotion();
  const target = commentInSearch(search);
  const found = target !== null && comments.some((comment) => comment.id === target);
  const [landed, setLanded] = useState<string | null>(null);
  const { isPending, isFetching, hasNextPage, fetchNextPage } = pages;
  useEffect(() => {
    // Comments cached from an earlier visit are shown while they are read again: the one asked for may be in the answer.
    if (target === null || isPending || isFetching) return;
    if (!found && hasNextPage) {
      void fetchNextPage();
      return;
    }
    if (found) {
      document
        .getElementById(`comment-${target}`)
        ?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
      setLanded(target);
    }
    navigate(`${pathname}${withoutComment(search)}`, { replace: true });
  }, [
    target,
    found,
    isPending,
    isFetching,
    hasNextPage,
    fetchNextPage,
    reduced,
    navigate,
    pathname,
    search,
  ]);
  useEffect(() => {
    if (landed === null) return;
    const timer = setTimeout(() => {
      setLanded(null);
    }, LANDED_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [landed]);
  return landed;
};

const ItemComments = ({
  itemId,
  members,
  people,
  created,
  archived,
  onLeave,
}: {
  readonly itemId: string;
  /** Escape in the new comment's field while it holds words: where the focus goes instead of the panel closing. */
  readonly onLeave?: () => void;
  /** Whether the item's project is archived: its comments are read, and none is written, changed or deleted (D-371). */
  readonly archived: boolean;
  /** Whom a comment may mention: the workspace's members. */
  readonly members: readonly WorkspaceMember[];
  /** Everyone a comment may name: the members and the people the project tells (a guest's members list lacks some). */
  readonly people: readonly User[];
  /** Who made the item and when, once its whole record is read. */
  readonly created: { readonly by: string | null; readonly at: string } | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();
  // A guest only reads; in an archived project nobody writes (the server refuses both).
  const canEdit = useCanEditProjects() && !archived;
  const { user } = useSession();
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
  const landed = useLandedComment(comments, pages);
  return (
    <div>
      {pages.isPending ? (
        <LoadingStatus label={t('projects.comments.loading')} className="flex flex-col gap-3">
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      ) : pages.isError && pages.data === undefined ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="m-0 text-meta text-pill-red-ink">
            {`${t('projects.comments.error')}. ${describe(pages.error)}`}
          </p>
          <WorkButton
            height="small"
            press="grown"
            glyph="refresh"
            onClick={() => {
              void pages.refetch();
            }}
          >
            {t('common.retry')}
          </WorkButton>
        </div>
      ) : (
        <ul aria-label={t('projects.comments.title')} className="m-0 flex flex-col gap-4 p-0">
          {created !== null && <Created by={created.by} at={created.at} people={people} />}
          {comments.map((comment) => (
            <CommentRow
              key={comment.id}
              comment={comment}
              members={members}
              people={people}
              arrival={arrival(comment.id)}
              landed={landed === comment.id}
              canEdit={canEdit}
            />
          ))}
        </ul>
      )}
      {pages.hasNextPage && (
        <WorkButton
          tier="ghost"
          height="small"
          press="grown"
          className="mt-2 -ml-2"
          waiting={pages.isFetchingNextPage}
          onClick={() => {
            void pages.fetchNextPage();
          }}
        >
          {t('projects.comments.more')}
        </WorkButton>
      )}
      {canEdit && (
        <Composer
          members={members}
          label={t('projects.comments.field')}
          submitLabel={t('projects.comments.send')}
          keptFor={{ userId: user.id, itemId }}
          {...(onLeave === undefined ? {} : { onLeave })}
          onSend={async (body) => {
            try {
              await api.createComment(workspace.id, itemId, body);
              await client.invalidateQueries({ queryKey: key });
              void client.invalidateQueries({
                queryKey: [...keys.workItems(workspace.id), 'follow', itemId],
              });
              return true;
            } catch (failure) {
              show({
                message: `${t('projects.comments.failed')} ${describe(failure)}`,
                ...requestDetail(t, failure),
              });
              return false;
            }
          }}
        />
      )}
    </div>
  );
};

export default ItemComments;
