/**
 * Editing one's own message (D-103, `UX.md` §5 and §7): the editor drawn in the row in place of the
 * words. The menu that offers it, and Delete, are the row's More (`message-actions.tsx`, D-150).
 *
 * Which message is being edited is one fact for the channel screen, so the menu, `E` and `↑` open
 * the same editor; a row drawn outside a channel screen edits nothing.
 */
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { QueryClient, InfiniteData } from '@tanstack/react-query';
import type { Message, MessagePage } from '@purlay/types';
import { useActions } from '../../../data/actions-provider';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { begunForm, useBegunForm, type BegunFields } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { Kbd } from '../../../ui/kbd';
import { useToast } from '../../../ui/toast';
import {
  continueList,
  enterAction,
  formatKey,
  insertMarkdown,
  insideFence,
  typedWrap,
  type Selection,
} from '../composer/composer-text';
import { isTouchOnly } from '../../../ui/touch-only';
import { ComposerPortsContext } from '../composer/composer-ports';
import { useComposerSize, type FieldBounds } from '../composer/use-composer-size';
import { duringComposition, useComposition } from '../../../ui/ime-composition';
import { isMacPlatform, keyLabels } from '../../shortcuts/platform';
import { isMine } from '../../../lib/author';
import { composerKey, focusComposer } from '../composer/quote';
import { ROW, focusRow } from './active-row';

interface Editing {
  readonly editingId: string | null;
  /** Whether it opened by itself, as the save of these words was refused, and not because the person asked. */
  readonly refused: boolean;
  /**
   * What had focus as the edit began: the composer after `↑`, the row after `E`, a menu item after More. Read here, not as
   * an editor mounts: a thread's root has two, and the second would find the first's text box.
   */
  readonly openedFrom: Element | null;
  readonly start: (messageId: string, refused?: boolean) => void;
  readonly stop: () => void;
}

/**
 * What is being edited, held outside React state so a reader can subscribe to the part it needs: a
 * row asks only whether *it* is the one (`useIsEditing`), so starting an edit draws that row and not
 * the fifty around it, which a context value changing under every reader would.
 */
interface EditingStore {
  readonly subscribe: (listener: () => void) => () => void;
  readonly read: () => Editing;
}

const ignored = (): void => undefined;
const NOTHING: Editing = {
  editingId: null,
  refused: false,
  openedFrom: null,
  start: ignored,
  stop: ignored,
};
const NOTHING_EDITING: EditingStore = { subscribe: () => ignored, read: () => NOTHING };

const createEditingStore = (): EditingStore => {
  const listeners = new Set<() => void>();
  let current = NOTHING;
  const change = (next: Pick<Editing, 'editingId' | 'refused' | 'openedFrom'>): void => {
    current = { ...current, ...next };
    for (const listener of listeners) listener();
  };
  current = {
    ...NOTHING,
    start: (id, refused = false): void => {
      change({ editingId: id, refused, openedFrom: document.activeElement });
    },
    stop: (): void => {
      change({ editingId: null, refused: false, openedFrom: null });
    },
  };
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: () => current,
  };
};

const EditingContext = createContext<EditingStore>(NOTHING_EDITING);

/** The whole fact, drawn again whenever it changes: for what acts on any message (the composer, the feed). */
export const useEditing = (): Editing => {
  const store = useContext(EditingContext);
  return useSyncExternalStore(store.subscribe, store.read);
};

/** Whether this message is the one being edited; drawn again only when that answer changes. */
export const useIsEditing = (messageId: string): boolean => {
  const store = useContext(EditingContext);
  return useSyncExternalStore(store.subscribe, () => store.read().editingId === messageId);
};

/** Starting an edit, for what never reads which: `start` is one function for the channel screen's life. */
export const useStartEditing = (): Editing['start'] => useContext(EditingContext).read().start;

export const EditingProvider = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const [store] = useState(createEditingStore);
  return <EditingContext.Provider value={store}>{children}</EditingContext.Provider>;
};

/** The newest message of one's own in the channel that can still be edited: what `↑` opens. */
export const lastOwnMessage = (
  client: QueryClient,
  channelId: string,
  meId: string,
): Message | undefined =>
  client
    .getQueryData<InfiniteData<MessagePage>>(keys.messages(channelId))
    ?.pages.flatMap((page) => page.data)
    .filter((m) => isMine(m, meId) && m.deletedAt === null)
    .reduce<Message | undefined>(
      (newest, m) => (newest === undefined || m.id > newest.id ? m : newest),
      undefined,
    );

/** An edit begun and not saved, by message: Escape, a toast, Back or another channel leave it, Cancel lets it go (#2483). */
const EDIT_MESSAGE = begunForm<{ readonly content: string }>(['content']);

/** The words of one's own message as they are being edited, kept until they are saved or let go. */
const useKeptEdit = (
  message: Message,
): BegunFields<{ readonly content: string }> & { readonly send: (content: string) => void } => {
  const { t } = useI18n();
  const { edit } = useActions();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const { start } = useEditing();
  const begun = useBegunForm(EDIT_MESSAGE, {
    userId: useSession().user.id,
    about: message.id,
    now: { content: message.content },
  });
  return {
    ...begun,
    send: (content): void => {
      if (content === message.content || content.trim() === '') {
        begun.done();
        return;
      }
      const sending = begun.press()({ content: message.content });
      edit(message, content).then(
        () => {
          // Kept until it is saved; what the person has begun to write over it since stays theirs.
          sending.saved(['content'], { content });
        },
        (failure: unknown) => {
          show({ message: `${t('message.editFailed')} ${describe(failure)}` });
          start(message.id, true);
        },
      );
    },
  };
};

/** Under the box: the keys it takes, where there are keys, that the old words stay in the history, and its two buttons. */
const EditorFoot = ({
  saveKey,
  onCancel,
  onSave,
}: {
  /** The key that saves where the caret is; none where no key is offered. */
  readonly saveKey: string | null;
  readonly onCancel: () => void;
  readonly onSave: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    // Where the keys and the buttons do not fit beside each other, the buttons go under them: Save left the page on a phone.
    <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
      <span className="flex flex-1 flex-col">
        {saveKey !== null && (
          // The keys as this keyboard prints them (⌘ ⇧ ↵ on a Mac), as the formatting tools' own tips print them.
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            <span className="whitespace-nowrap">
              <Kbd>{saveKey}</Kbd> {t('message.editHint.save')}
            </span>
            <span className="whitespace-nowrap">
              <Kbd>Shift+Enter</Kbd> {t('composer.hint.newline')}
            </span>
            <span className="whitespace-nowrap">
              <Kbd>Esc</Kbd> {t('message.editHint.cancel')}
            </span>
          </span>
        )}
        <span>{t('message.editHistoryHint')}</span>
      </span>
      <span className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" onClick={onSave}>
          {t('message.editSave')}
        </Button>
      </span>
    </div>
  );
};

/**
 * The row's words, as a text box that takes the composer's keys (D-188): Enter saves — except inside an
 * open code fence, where it is a new line and Ctrl/Meta+Enter saves — Shift+Enter is a new line that
 * carries a list on, the formatting keys format, Esc closes it and keeps what was typed.
 */
/** A message being edited shows from two of its lines to eight, wrapped ones counted (#3033). */
const editBounds: FieldBounds = (line, _viewport, around) => ({
  minimum: 2 * line + around,
  maximum: 8 * line + around,
});

export const MessageEditor = ({ message }: { readonly message: Message }): React.JSX.Element => {
  const { t } = useI18n();
  const { refused, openedFrom, stop } = useEditing();
  const begun = useKeptEdit(message);
  const draft = begun.values.content;
  const setDraft = (content: string): void => {
    begun.change({ content });
  };
  const placed = useRef(false);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const composing = useComposition(field);
  useComposerSize(field, draft, true, editBounds);
  const touchOnly = useContext(ComposerPortsContext)?.touchOnly ?? isTouchOnly;
  const [caretAt, setCaretAt] = useState(draft.length);
  /** Where the caret goes once the text a key changed is in the box. */
  const wanted = useRef<Selection | null>(null);
  /** The text a key made, and where the caret goes in it: set now when the text is the same, else after it renders. */
  const put = (text: string, selection: Selection): void => {
    if (text === draft) {
      field.current?.setSelectionRange(selection.start, selection.end);
      return;
    }
    wanted.current = selection;
    setDraft(text);
  };
  useLayoutEffect(() => {
    const box = field.current;
    if (box === null || wanted.current === null) return;
    box.setSelectionRange(wanted.current.start, wanted.current.end);
    wanted.current = null;
  }, [draft]);

  // The key that saves: Enter, except inside an open fence, where Enter is a new line. On a device
  // that is only touch no key is offered at all: there is no keyboard to press it on.
  const labels = keyLabels(isMacPlatform(typeof navigator === 'undefined' ? {} : navigator));
  const keysOffered = !touchOnly();
  const saveKey = insideFence(draft.slice(0, caretAt))
    ? `${labels.mod}${labels.mod === 'Ctrl' ? '+' : ''}${labels.enter}`
    : 'Enter';

  // An editor taken away under the keyboard (its message deleted) hands focus to the message, or else the composer.
  useLayoutEffect(() => {
    const box = field.current;
    if (box === null) return;
    return (): void => {
      if (box.parentElement?.contains(document.activeElement) !== true) return;
      const row = box.closest<HTMLElement>(ROW);
      queueMicrotask(() => {
        // Still drawn: an effect run again, not an editor gone.
        if (box.isConnected) return;
        if (row?.isConnected === true) focusRow(row);
        else focusComposer(composerKey(message.channelId, message.parentId));
      });
    };
  }, [message.channelId, message.parentId]);

  /**
   * Gives focus back before the editor goes, which would leave it on the page's body: to what the edit began from, or to the
   * message where that is gone (a menu, and the bar it hung from).
   */
  const leave = (): void => {
    const target =
      openedFrom instanceof HTMLElement && openedFrom.isConnected && openedFrom !== document.body
        ? openedFrom
        : field.current?.closest<HTMLElement>(ROW);
    if (target?.matches(ROW) === true) focusRow(target);
    else target?.focus({ preventScroll: true });
    stop();
  };

  const save = (): void => {
    leave();
    begun.send(draft);
  };

  /** Cancel: the words are let go. */
  const cancel = (): void => {
    begun.done();
    leave();
  };

  return (
    <div className="flex flex-col gap-1">
      <BegunNotice
        // Opened again by a refused save, it was never closed: the toast says why it is here.
        back={begun.back && !refused}
        meanwhile={begun.meanwhile.map(() => t('message.editMeanwhile'))}
        onClear={() => {
          begun.clear();
          field.current?.focus();
        }}
      />
      <textarea
        aria-label={t('message.editLabel')}
        value={draft}
        // Focused once, caret after the words: not on every focus, which would undo a selection.
        ref={(box) => {
          field.current = box;
          if (box === null || placed.current) return;
          placed.current = true;
          // A save refused later opens the editor again: somebody writing elsewhere by then keeps their focus.
          const writing =
            refused &&
            document.activeElement !== document.body &&
            box.closest(ROW)?.contains(document.activeElement) !== true;
          if (!writing) box.focus();
          box.setSelectionRange(box.value.length, box.value.length);
        }}
        onChange={(event) => {
          setDraft(event.currentTarget.value);
          setCaretAt(event.currentTarget.selectionStart);
        }}
        onSelect={(event) => {
          setCaretAt(event.currentTarget.selectionStart);
        }}
        onKeyDown={(event) => {
          if (duringComposition(event, composing)) return;
          const box = event.currentTarget;
          const selection = { start: box.selectionStart, end: box.selectionEnd };
          if (event.key === 'Escape') {
            // Esc closes the topmost thing (`UX.md` §7): this, and nothing behind it.
            event.preventDefault();
            event.stopPropagation();
            leave();
            return;
          }
          const asked = formatKey(event);
          const kind = asked === 'preview' ? null : (asked ?? typedWrap(event, selection));
          if (kind !== null) {
            event.preventDefault();
            const next = insertMarkdown(draft, selection, kind);
            put(next.text, next.selection);
            return;
          }
          const action = enterAction(event, box.value.slice(0, selection.start), touchOnly());
          if (action === 'submit') {
            event.preventDefault();
            save();
          } else if (action === 'newline' && !event.metaKey && !event.ctrlKey) {
            const carried =
              selection.start === selection.end ? continueList(box.value, selection.start) : null;
            if (carried !== null) {
              event.preventDefault();
              put(carried.text, { start: carried.caret, end: carried.caret });
            }
          }
        }}
        className="w-full resize-none rounded-md border-hairline border-field-edge border-b-field-edge-bottom bg-surface-100 px-2 py-1 text-body text-ink"
      />
      <EditorFoot saveKey={keysOffered ? saveKey : null} onCancel={cancel} onSave={save} />
    </div>
  );
};
