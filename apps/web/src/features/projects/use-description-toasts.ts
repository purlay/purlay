/** What the item panel's description says of a save that did not land (`use-description-draft.ts`), each in the Projects toast. */
import { useQueryClient } from '@tanstack/react-query';
import { WORK_ITEM_BODY_MAX, type User, type WorkItem } from '@purlay/types';
import { isPersonHere, isPersonLast, watchPerson } from '../../data/person-here';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import { offerWordsOf } from './description-offer-words';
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

/** The text as it is now, wherever it is; each toast speaks of its own. */
const textIn = (store: UnsavedStore, id: number): UnsavedText | undefined =>
  store.read().texts.find((each) => each.id === id);

/**
 * Shows the offer of a text for as long as the text is offered: taken away with a session that ends by itself, and shown again
 * when they are back. Closed, the text is dropped. `said` words it anew as the item's other offers come and go, in the toast
 * that is there.
 */
const useStandingOffer = (store: UnsavedStore) => {
  const { show, dismiss, whenGone } = useWorkToast();
  const client = useQueryClient();
  const userId = useSession().user.id;
  return (id: number, said: () => WorkToastInput, act: () => void, close: () => void): void => {
    if (!isPersonLast(client, userId)) return;
    const refused = textIn(store, id)?.refused;
    let drawn: number | null = null;
    let words: string | undefined;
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
      const input = said();
      words = input.detail;
      const was = drawn;
      // Of one tag, so that new words take the place of the old in the same toast.
      const toast = show({
        ...input,
        group: `description-offers:${store.key}`,
        tag: `description-offer:${String(id)}`,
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
      if (toast === was) return;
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
      else if (drawn !== null && said().detail !== words) draw();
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
  const excerpt = (text: UnsavedText): string => {
    const offered = store.read().texts.filter(({ state }) => state === 'offered');
    const words = offerWordsOf(
      text.written,
      offered.map(({ written }) => written),
    );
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
        () => ({
          title: itemName,
          message: offerMessage(text, by),
          detail: excerpt(text),
          ...(by === undefined ? {} : { face: { name: by.displayName, username: by.username } }),
          // The only place the text is now, so no time takes it away.
          closeLabel: t('common.close'),
          actionLabel: holdsTheOneBefore(text)
            ? t('projects.panel.description.useElsewhere')
            : t('projects.panel.useMine'),
        }),
        use,
        close,
      );
    },
    refused: (text, close): void => {
      const { id, written } = text;
      offer(
        id,
        () => ({
          title: itemName,
          tone: 'error',
          message: t('projects.panel.description.refusedKept'),
          detail: excerpt(text),
          closeLabel: t('common.close'),
          actionLabel: t('projects.panel.description.copy'),
          staysOnAction: true,
        }),
        () => {
          copy(written.text, t('common.copied'));
        },
        close,
      );
    },
  };
};
