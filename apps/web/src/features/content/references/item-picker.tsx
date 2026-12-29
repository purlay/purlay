/**
 * The item picker (D-393, the approved design 2026-12-10): which work item a `#`, a key's start or `/item` refers to, offered
 * in the suggestion popover of chat's composer and of an item's description. The field keeps the focus and the keys; this
 * draws the list and says which keys it takes, so both places drive it alike.
 *
 * - **Asked as one types:** `work-item-reference-candidates?q=`, 120 ms after the last key; a newer answer replaces an older
 *   one and the last list stays while the next loads, with placeholders only for the first. Each answer is also what the chips
 *   of those items draw, so a chosen item's chip is whole at once.
 * - **States:** the newest items for a bare `#`, the matches, none (with what to try), failed (Enter or the button asks
 *   again; what was typed stays), and at the limit of references. A key's start that matches no key opens nothing: a word
 *   such as `UTF-8` is a word.
 * - **Not offered** where the reader cannot open projects: no workspace, the module not run for them, or its routes closed
 *   (a guest let into chat alone, D-371). Nothing is asked there.
 * - **Keys:** ↑ ↓ move, Enter or Tab inserts, Esc closes until the trigger is gone. On a phone it is a sheet as wide as the
 *   field, with 44px rows and Done, and no key hints.
 */
import { keepPreviousData, skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  ITEM_REFERENCE_TITLE_QUERY_MIN,
  ITEM_REFERENCES_PER_TEXT_MAX,
  type ReferencedItem,
} from '@purlay/types';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { Avatar } from '../../../ui/avatar';
import { pointerMoved } from '../../../ui/pointer-moved';
import { buttonStyle } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { Kbd } from '../../../ui/kbd';
import { StatusGlyph } from '../../../ui/status-glyph';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { highlighted } from '../../../ui/highlighted';
import { useRunsIfAny } from '../../session/session';
import { useWorkspaceIfAny } from '../../shell/workspace';
import { SuggestionPopover } from '../editing/suggestion-popover';
import { lookOf, statusWords } from './reference-look';
import type { ReferenceTrigger } from './reference-trigger';
import { failureInPlace } from '../../../data/held-read';

/** How long the picker waits after the last key before it asks. */
export const PICKER_DEBOUNCE_MS = 120;

/** The keys a field hands the picker first, as its keydown has them. */
interface PickerKey {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly preventDefault: () => void;
  readonly stopPropagation: () => void;
}

export interface ItemPickerSetup {
  /** One id per field: the list's and its options' ids are made from it. */
  readonly listId: string;
  /** What is being typed, while the field has focus; null when nothing opens the picker. */
  readonly trigger: ReferenceTrigger | null;
  /** How many items the text refers to now. */
  readonly references: number;
  /** Above the field (chat's composer, at the bottom) or below it (a description, with room under it). */
  readonly placement: 'above' | 'below';
  readonly onChoose: (item: ReferencedItem, label: string, trigger: ReferenceTrigger) => void;
}

export interface ItemPicker {
  readonly open: boolean;
  /** For the field's `aria-controls` and `aria-activedescendant`. */
  readonly controls: string | undefined;
  readonly activeDescendant: string | undefined;
  /** Takes a key the picker answers, and says so; any other is the field's. */
  readonly handleKey: (event: PickerKey) => boolean;
  readonly popover: React.ReactNode;
  /** What a screen reader is told of the list, for the field's live region. */
  readonly announcement: string;
}

type Candidates =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'ready';
      readonly items: readonly ReferencedItem[];
      /** The words these items answer. */
      readonly query: string;
      /** Whether they answer what is typed now: the last list stays on screen while the next is asked. */
      readonly current: boolean;
    };

const pickerOptionId = (listId: string, index: number): string => `${listId}-item-${String(index)}`;

/** For comparison only: no case, no marks, the dotless ı as i; each character of `text` to its folded letters. */
const folded = (text: string): { readonly value: string; readonly at: readonly number[] } => {
  let value = '';
  const at: number[] = [];
  Array.from(text).forEach((character, index) => {
    const each = character
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/ı/gu, 'i');
    at.push(...Array.from({ length: each.length }, () => index));
    value += each;
  });
  return { value, at };
};

/** The words with what was searched for in them set apart, found as the server finds them (case and marks folded). */
const Highlighted = ({
  text,
  query,
  fromStart,
}: {
  readonly text: string;
  readonly query: string;
  readonly fromStart: boolean;
}): React.ReactNode => {
  const wanted = folded(query.trim()).value;
  if (wanted === '') return text;
  const { value, at } = folded(text);
  const found = value.indexOf(wanted);
  if (found < 0 || (fromStart && found !== 0)) return text;
  const characters = Array.from(text);
  const start = at[found] ?? 0;
  const end = (at[found + wanted.length - 1] ?? start) + 1;
  return (
    <>
      {characters.slice(0, start).join('')}
      <mark className="bg-transparent font-semibold text-inherit">
        {characters.slice(start, end).join('')}
      </mark>
      {characters.slice(end).join('')}
    </>
  );
};

/** The search behind the picker: the words typed, asked after a pause, the last answer kept while the next comes. */
const useCandidates = (
  workspaceId: string | null,
  query: string | null,
): { readonly view: Candidates | null; readonly retry: () => void } => {
  const api = useApi();
  const client = useQueryClient();
  const [asked, setAsked] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(query);
    }, PICKER_DEBOUNCE_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [query]);
  const words = query === null ? null : asked;
  const answer = useQuery({
    queryKey: keys.referenceCandidates(workspaceId ?? '', words ?? ''),
    queryFn:
      workspaceId === null || words === null
        ? skipToken
        : async ({
            signal,
          }): Promise<{ readonly words: string; readonly items: readonly ReferencedItem[] }> => {
            try {
              const items = await api.referenceCandidates(workspaceId, words, signal);
              // What a chip of these items draws: the one chosen is whole at once.
              for (const item of items)
                client.setQueryData(keys.referencedItem(workspaceId, item.id), item);
              return { words, items };
            } catch (error) {
              if (isApiError(error) && error.code === 'ROUTE_NOT_FOUND')
                client.setQueryData(keys.referencesClosed(workspaceId), true);
              throw error;
            }
          },
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 10_000,
  });
  const retry = (): void => {
    void answer.refetch();
  };
  if (query === null) return { view: null, retry };
  if (answer.data !== undefined && !failureInPlace(answer))
    return {
      view: {
        kind: 'ready',
        items: answer.data.items,
        query: answer.data.words,
        current: !answer.isPlaceholderData && answer.data.words === query,
      },
      retry,
    };
  return { view: failureInPlace(answer) ? { kind: 'error' } : { kind: 'loading' }, retry };
};

const ROW =
  'flex h-picker-row cursor-pointer items-center gap-2 rounded-md px-2 transition-colors duration-hover ease-standard max-phone:h-touch';

const Option = ({
  id,
  item,
  active,
  query,
  byKey,
  workspaceId,
  onChoose,
  onHover,
}: {
  readonly id: string;
  readonly item: ReferencedItem;
  readonly active: boolean;
  readonly query: string;
  readonly byKey: boolean;
  readonly workspaceId: string;
  readonly onChoose: () => void;
  readonly onHover: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const members = useMembers(workspaceId).data;
  const assignee =
    item.assigneeId === null
      ? null
      : members?.find((member) => member.user.id === item.assigneeId)?.user;
  const { shape } = lookOf(item);
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      {...highlighted(active)}
      onClick={onChoose}
      onPointerMove={(event) => {
        if (!active && pointerMoved(event)) onHover();
      }}
      className={cn(ROW, 'reached-forced', active && 'bg-table-selected')}
    >
      <StatusGlyph shape={shape} size="sm" className="text-ink-muted" />
      <span className="w-16 shrink-0 truncate font-mono text-caption font-medium text-ink-muted">
        {item.key === null ? (
          <span className="font-sans font-normal text-ink-tertiary">{t('picker.noKey')}</span>
        ) : (
          <Highlighted text={item.key} query={query} fromStart />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-label text-ink">
        {byKey ? item.title : <Highlighted text={item.title} query={query} fromStart={false} />}
        {/* Its status is heard with its name; the mark says it to the eye. */}
        <VisuallyHidden>{`, ${statusWords(item, t)}`}</VisuallyHidden>
      </span>
      <span className="max-w-24 shrink-0 truncate text-caption text-ink-tertiary max-phone:hidden">
        {item.projectName ?? t('picker.noProject')}
      </span>
      {assignee === null || assignee === undefined ? (
        <span
          aria-hidden="true"
          className="size-face-sm shrink-0 rounded-pill inset-ring inset-ring-edge-strong"
        />
      ) : (
        <Avatar size="sm" name={assignee.displayName} username={assignee.username} />
      )}
    </div>
  );
};

type PickerState = 'full' | 'loading' | 'error' | 'empty' | 'list';

/** What the head of the list says it holds. */
const Head = ({
  state,
  kind,
  query,
  onDone,
}: {
  readonly state: PickerState;
  readonly kind: ReferenceTrigger['kind'];
  readonly query: string;
  readonly onDone: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const typed = query.trim();
  const [title, hint] =
    state === 'loading'
      ? [t('picker.head.loading'), null]
      : state === 'error' || state === 'full'
        ? [t('picker.label'), null]
        : typed === ''
          ? [t('picker.head.newest'), null]
          : kind === 'key' || /^[a-z][a-z0-9]{1,9}-[0-9]*$/i.test(typed)
            ? [
                t('picker.head.key', { query: typed.toUpperCase() }),
                // A key's start typed bare is a search for keys alone.
                kind === 'key' ? null : t('picker.head.keyHint'),
              ]
            : typed.length < ITEM_REFERENCE_TITLE_QUERY_MIN
              ? [t('picker.head.short'), t('picker.head.shortHint')]
              : [t('picker.head.words', { query: typed }), null];
  return (
    <div className="flex h-control items-center gap-2 border-b-hairline border-border-subtle px-3 text-caption text-ink-tertiary max-phone:h-touch max-phone:text-label">
      <span className="truncate font-medium text-ink-muted">{title}</span>
      {hint !== null && <span className="truncate">{hint}</span>}
      {/* A sheet on a phone is closed by Done, as the trigger's going closes it anywhere. */}
      <span className="ml-auto hidden max-phone:inline-flex">
        <button type="button" onClick={onDone} className={buttonStyle('ghost')}>
          {t('picker.done')}
        </button>
      </span>
    </div>
  );
};

/** A message in the list's place: none found, a failure, the limit. */
const Note = ({
  title,
  hint,
  alert,
  children,
}: {
  readonly title: string;
  readonly hint: string;
  readonly alert: boolean;
  readonly children?: React.ReactNode;
}): React.JSX.Element => (
  <div
    role={alert ? 'alert' : undefined}
    className="grid justify-items-start gap-2 px-3 py-3 text-label text-ink-muted"
  >
    <span className={cn('font-medium', alert ? 'text-danger-text' : 'text-ink')}>{title}</span>
    <span>{hint}</span>
    {children}
  </div>
);

/** The item picker of one field: what it shows for what is typed, and the keys it takes there. */
export const useItemPicker = ({
  listId,
  trigger,
  references,
  placement,
  onChoose,
}: ItemPickerSetup): ItemPicker => {
  const { t } = useI18n();
  const scope = useWorkspaceIfAny();
  const runs = useRunsIfAny('projects');
  const workspaceId = scope?.workspace.id ?? null;
  const closed =
    useQuery<boolean>({
      queryKey: keys.referencesClosed(workspaceId ?? ''),
      queryFn: skipToken,
    }).data === true;
  const offered = workspaceId !== null && runs && !closed;
  // The trigger Esc closed, by where it starts; it stays closed until that trigger is gone.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const at = trigger === null ? null : `${trigger.kind}:${String(trigger.start)}`;
  useEffect(() => {
    if (at === null) setDismissed(null);
  }, [at]);
  const query = trigger?.query ?? null;
  useEffect(() => {
    setActive(0);
  }, [query]);
  const asking = offered && trigger !== null && at !== dismissed;
  const full = references >= ITEM_REFERENCES_PER_TEXT_MAX;
  const { view: candidates, retry } = useCandidates(
    workspaceId,
    asking && !full ? trigger.query : null,
  );
  if (!asking) return CLOSED;
  // A key's start is a search for keys alone: a word that only looks like one (UTF-8) opens nothing.
  const found = candidates?.kind === 'ready' ? candidates.items : [];
  const items =
    trigger.kind === 'key'
      ? found.filter((item) => item.key?.toUpperCase().startsWith(trigger.query.toUpperCase()))
      : found;
  if (trigger.kind === 'key' && (full || items.length === 0)) return CLOSED;
  const state: PickerState = full
    ? 'full'
    : candidates === null || candidates.kind === 'loading'
      ? 'loading'
      : candidates.kind === 'error'
        ? 'error'
        : items.length === 0
          ? 'empty'
          : 'list';
  const current = Math.min(active, Math.max(0, items.length - 1));
  const choose = (item: ReferencedItem): void => {
    onChoose(item, item.key ?? t('picker.itemLabel'), trigger);
  };
  const dismiss = (): void => {
    setDismissed(at);
  };
  const shownQuery = candidates?.kind === 'ready' ? candidates.query : trigger.query;
  // Asked again and not answered yet: the list on screen is for other words, and is not chosen from.
  const waiting = state === 'loading' || (candidates?.kind === 'ready' && !candidates.current);
  const typed = trigger.query.trim();
  const body = ((): React.ReactNode => {
    switch (state) {
      case 'full':
        return (
          <Note
            alert
            title={t('picker.limit', { max: ITEM_REFERENCES_PER_TEXT_MAX })}
            hint={t('picker.limit.hint')}
          />
        );
      case 'loading':
        return Array.from({ length: 4 }, (_, row) => (
          <div key={row} aria-hidden="true" className={cn(ROW, 'cursor-default')}>
            <span className="size-icon-compact rounded-pill bg-surface-200" />
            <span className="h-2 w-12 rounded-pill bg-surface-200" />
            <span className="h-2 w-3/4 rounded-pill bg-surface-200" />
            <span className="h-2 w-12 rounded-pill bg-surface-200 max-phone:hidden" />
            <span className="size-face-sm rounded-pill bg-surface-200" />
          </div>
        ));
      case 'error':
        return (
          <Note alert title={t('picker.error')} hint={t('picker.error.hint')}>
            <button type="button" onClick={retry} className={buttonStyle('secondary')}>
              {t('common.retry')}
            </button>
          </Note>
        );
      case 'empty':
        return (
          <Note
            alert={false}
            title={typed === '' ? t('picker.empty.none') : t('picker.empty', { query: typed })}
            hint={t(
              typed === ''
                ? 'picker.empty.noneHint'
                : typed.length < ITEM_REFERENCE_TITLE_QUERY_MIN
                  ? 'picker.empty.short'
                  : 'picker.empty.words',
            )}
          />
        );
      case 'list':
        return items.map((item, index) => (
          <Option
            key={item.id}
            id={pickerOptionId(listId, index)}
            item={item}
            active={index === current}
            query={shownQuery}
            byKey={trigger.kind === 'key'}
            workspaceId={workspaceId}
            onChoose={() => {
              // A row of the last list, before the answer to what is typed now, is held like Enter on it.
              if (waiting) return;
              choose(item);
            }}
            onHover={() => {
              setActive(index);
            }}
          />
        ));
    }
  })();
  const popover = (
    <SuggestionPopover
      id={listId}
      label={t('picker.label')}
      busy={waiting}
      head={<Head state={state} kind={trigger.kind} query={shownQuery} onDone={dismiss} />}
      hintsClassName="touch-only:hidden max-phone:hidden"
      hints={
        <>
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {t('mention.hint.move')}
          </span>
          <span>
            <Kbd>Enter</Kbd> {t('mention.hint.insert')}
          </span>
          <span>
            <Kbd>Esc</Kbd> {t('mention.hint.close')}
          </span>
        </>
      }
      className={cn(
        'absolute left-0 z-popover w-picker max-w-full animate-picker-in',
        placement === 'above' ? 'bottom-full mb-2' : 'top-full mt-2',
        // On a phone, a sheet as wide as the field, over it, with rows a finger reaches.
        'max-phone:w-full',
      )}
    >
      {body}
    </SuggestionPopover>
  );
  return {
    open: true,
    controls: listId,
    activeDescendant: state === 'list' ? pickerOptionId(listId, current) : undefined,
    announcement: state === 'list' ? t('picker.results', { count: items.length }) : '',
    handleKey: (event): boolean => {
      const plain = !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        return true;
      }
      if (state === 'list' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((current + step + items.length) % items.length);
        return true;
      }
      // Enter or Tab before the answer to what is typed is held: it neither sends the words nor takes an older answer.
      if (waiting && plain && (event.key === 'Enter' || event.key === 'Tab')) {
        event.preventDefault();
        return true;
      }
      const chosen = items[current];
      if (
        state === 'list' &&
        chosen !== undefined &&
        plain &&
        (event.key === 'Enter' || event.key === 'Tab')
      ) {
        event.preventDefault();
        choose(chosen);
        return true;
      }
      if (state === 'error' && plain && event.key === 'Enter') {
        event.preventDefault();
        retry();
        return true;
      }
      return false;
    },
    popover,
  };
};

const CLOSED: ItemPicker = {
  open: false,
  controls: undefined,
  activeDescendant: undefined,
  handleKey: () => false,
  popover: null,
  announcement: '',
};
