/** What the item panel's description says of a save that did not land (`use-description-draft.ts`), each in the Projects toast. */
import { useQueryClient } from '@tanstack/react-query';
import { excerptOf } from '@purlay/markdown';
import { WORK_ITEM_BODY_MAX, type User, type WorkItem } from '@purlay/types';
import { isPersonHere, isPersonLast, watchPerson } from '../../data/person-here';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import type { DescriptionTools } from './description-writer';
import {
  ACTION_TOAST_MS,
  requestDetail,
  useWorkCopier,
  useWorkToast,
  type WorkToastInput,
} from './parts/work-toast';
import { useDescribeWorkFailure } from './projects-api';
import type { UnsavedStore, UnsavedText } from './unsaved-descriptions';
import { characters } from './work-item-text';

/** How long the toast saying somebody else's change of a field stays: long enough to read it and reach Use mine. */
export const CONFLICT_TOAST_MS = 7000;

/** How much of an offered text its toast shows: some three lines at 390. */
const OFFER_WORDS_MAX = 60;

/** How a text begins, on one line without the marks of its writing: two offers of one item are told apart by it. */
const beginningOf = ({ written: { text, format } }: UnsavedText): string => {
  const asWritten = text.replace(/\s+/gu, ' ').trim();
  // A text of marks alone (a divider, an empty heading) has no words, and is not empty: it is shown as written.
  const words = (format === 'markdown' ? excerptOf(text) : '') || asWritten;
  const signs = Array.from(words);
  if (signs.length <= OFFER_WORDS_MAX) return words;
  const cut = signs.slice(0, OFFER_WORDS_MAX + 1).join('');
  // At the end of a word, or within one longer than all there is room for.
  const end = cut.lastIndexOf(' ');
  const kept = end > 0 ? cut.slice(0, end) : signs.slice(0, OFFER_WORDS_MAX).join('');
  return `${kept.replace(/[\s.,;:]+$/u, '')}…`;
};

/** The text as it is now, wherever it is; each toast speaks of its own. */
const textIn = (store: UnsavedStore, id: number): UnsavedText | undefined =>
  store.read().texts.find((each) => each.id === id);

/**
 * Shows the offer of a text for as long as the text is offered: taken away with a session that ends by itself, and shown again
 * when they are back. Closed, the text is dropped.
 */
const useStandingOffer = (store: UnsavedStore) => {
  const { show, dismiss, whenGone } = useWorkToast();
  const client = useQueryClient();
  const userId = useSession().user.id;
  return (id: number, input: WorkToastInput, act: () => void, close: () => void): void => {
    if (!isPersonLast(client, userId)) return;
    const refused = textIn(store, id)?.refused;
    let drawn: number | null = null;
    const hide = (): void => {
      const toast = drawn;
      drawn = null;
      if (toast !== null) dismiss(toast);
    };
    const stop = (): void => {
      stopWatching();
      stopReading();
    };
    const end = (): void => {
      stop();
      hide();
    };
    const draw = (): void => {
      const toast = show({
        ...input,
        onAction: (): void => {
          if (input.staysOnAction !== true) {
            // From here the text is not this toast's, which goes by itself.
            drawn = null;
            stop();
          }
          act();
        },
      });
      drawn = toast;
      // Gone by its Close or Escape, neither hidden while they are away nor taken.
      whenGone(toast, () => {
        if (drawn !== toast) return;
        stop();
        close();
      });
    };
    const stopWatching = watchPerson(client, userId, { away: hide, back: draw, gone: end });
    const stopReading = store.subscribe(() => {
      const text = textIn(store, id);
      // Refused for good since, it is offered in another toast, to be copied.
      if (text?.state !== 'offered' || text.refused !== refused) end();
    });
    if (isPersonHere(client, userId)) draw();
  };
};

export const useDescriptionToasts = ({
  item: { title },
  itemKey,
  people,
  store,
}: {
  readonly item: WorkItem;
  /** The item's key, or none where its project has none. */
  readonly itemKey: string;
  readonly people: readonly User[];
  readonly store: UnsavedStore;
}): DescriptionTools['say'] => {
  const { t } = useI18n();
  const { show, dismiss, whenGone } = useWorkToast();
  const client = useQueryClient();
  const userId = useSession().user.id;
  const describe = useDescribeWorkFailure();
  const copy = useWorkCopier();
  const offer = useStandingOffer(store);
  /** Shows a toast whose action holds what the person wrote, while they are here. */
  const showTheirs = (input: WorkToastInput): void => {
    if (!isPersonHere(client, userId)) return;
    const toast = show(input);
    const putAway = (): void => {
      dismiss(toast);
    };
    whenGone(toast, watchPerson(client, userId, { away: putAway, gone: putAway }));
  };
  /** Over the words of an offer, which may stand beside another item's: which item. */
  const itemName = itemKey === '' ? title : `${itemKey} · ${title}`;
  const beginning = (text: UnsavedText): string => {
    const words = beginningOf(text);
    return words === ''
      ? t('projects.panel.description.offerEmpty')
      : t('projects.panel.description.offerWords', { words });
  };
  /** What a text gave way to; an item the person changed last themselves does not say whose its description is (#2589). */
  const offerMessage = (text: UnsavedText, by: User | undefined): string => {
    if (text.theirs === null) return t('projects.panel.description.otherKept');
    if (holdsTheOneBefore(text)) return t('projects.panel.description.elsewhereKept');
    if (text.theirs.updatedBy === userId) return t('projects.panel.description.changedElsewhere');
    return t('projects.panel.conflict', {
      name: by?.displayName ?? t('projects.comments.former'),
      fields: t('projects.work.field.description'),
    });
  };
  /** The person's own is in the field by then, and what is held is the text from before it. */
  const holdsTheOneBefore = ({ theirs, aside }: UnsavedText): boolean =>
    aside && theirs?.updatedBy === userId;
  const kept = ({ id, written }: UnsavedText, message: string, failure?: unknown): void => {
    showTheirs({
      tone: 'error',
      message,
      ...requestDetail(t, failure),
      // One a text: a later one says what is kept of it now.
      tag: `description-kept:${String(id)}`,
      durationMs: ACTION_TOAST_MS,
      actionLabel: t('projects.panel.description.copy'),
      onAction: (): void => {
        void navigator.clipboard
          .writeText((textIn(store, id)?.written ?? written).text)
          .catch(() => undefined);
      },
    });
  };
  return {
    tooLong: (text): void => {
      const count = characters(text.written.text);
      kept(text, t('projects.panel.description.tooLongKept', { max: WORK_ITEM_BODY_MAX, count }));
    },
    stale: (text, failure): void => {
      kept(text, t('projects.panel.description.notSavedKept'), failure);
    },
    failed: (failure): void => {
      show({
        message: `${t('projects.items.updateFailed')} ${describe(failure)}`,
        ...requestDetail(t, failure),
      });
    },
    offer: (text, use, close): void => {
      const { id, theirs } = text;
      const by =
        theirs?.updatedBy === userId
          ? undefined
          : people.find((person) => person.id === theirs?.updatedBy);
      offer(
        id,
        {
          title: itemName,
          message: offerMessage(text, by),
          detail: beginning(text),
          ...(by === undefined ? {} : { face: { name: by.displayName, username: by.username } }),
          // The only place the text is now, so no time takes it away.
          closeLabel: t('common.close'),
          actionLabel: holdsTheOneBefore(text)
            ? t('projects.panel.description.useElsewhere')
            : t('projects.panel.useMine'),
        },
        use,
        close,
      );
    },
    refused: (text, close): void => {
      const { id, written } = text;
      offer(
        id,
        {
          title: itemName,
          tone: 'error',
          message: t('projects.panel.description.refusedKept'),
          detail: beginning(text),
          closeLabel: t('common.close'),
          actionLabel: t('projects.panel.description.copy'),
          staysOnAction: true,
        },
        () => {
          copy(written.text, t('common.copied'));
        },
        close,
      );
    },
  };
};
