/** What the item panel's description says of a save that did not land (`use-description-draft.ts`), each in the Projects toast. */
import { useQueryClient } from '@tanstack/react-query';
import { WORK_ITEM_BODY_MAX, type User, type WorkItem } from '@purlay/types';
import { isPersonHere, isPersonLast, watchPerson } from '../../data/person-here';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import type { DescriptionTools } from './description-writer';
import {
  ACTION_TOAST_MS,
  requestDetail,
  useWorkToast,
  type WorkToastInput,
} from './parts/work-toast';
import { useDescribeWorkFailure } from './projects-api';
import type { UnsavedStore, UnsavedText } from './unsaved-descriptions';
import { characters } from './work-item-text';

/** How long the toast saying somebody else's change of a field stays: long enough to read it and reach Use mine. */
export const CONFLICT_TOAST_MS = 7000;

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
  /** Shows a toast whose action holds what the person wrote, while they are here. */
  const showTheirs = (input: WorkToastInput): void => {
    if (!isPersonHere(client, userId)) return;
    const toast = show(input);
    const putAway = (): void => {
      dismiss(toast);
    };
    whenGone(toast, watchPerson(client, userId, { away: putAway, gone: putAway }));
  };
  /** The text as it is now, wherever it is; each toast speaks of its own. */
  const textOf = (id: number): UnsavedText | undefined =>
    store.read().texts.find((each) => each.id === id);
  /**
   * Shows the offer of a text for as long as the text is offered: taken away with a session that ends by itself, and shown again
   * when they are back. Closed, the text is dropped.
   */
  const offer = (id: number, input: WorkToastInput, use: () => void, close: () => void): void => {
    if (!isPersonLast(client, userId)) return;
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
          // From here the text is not this toast's, which goes by itself.
          stop();
          drawn = null;
          use();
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
      if (textOf(id)?.state !== 'offered') end();
    });
    if (isPersonHere(client, userId)) draw();
  };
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
          .writeText((textOf(id)?.written ?? written).text)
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
    offer: ({ id, theirs }, use, close): void => {
      const by = people.find((person) => person.id === theirs?.updatedBy);
      offer(
        id,
        {
          // It waits, so it may stand beside another item's.
          title: itemKey === '' ? title : `${itemKey} · ${title}`,
          message: t('projects.panel.conflict', {
            name: by?.displayName ?? t('projects.comments.former'),
            fields: t('projects.work.field.description'),
          }),
          ...(by === undefined ? {} : { face: { name: by.displayName, username: by.username } }),
          // The only place the text is now, so no time takes it away.
          closeLabel: t('common.close'),
          actionLabel: t('projects.panel.useMine'),
        },
        use,
        close,
      );
    },
  };
};
