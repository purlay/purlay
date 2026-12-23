/** What the item panel's description says of a save that did not land (`use-description-draft.ts`), each in the Projects toast. */
import { useQueryClient } from '@tanstack/react-query';
import { WORK_ITEM_BODY_MAX, type User, type WorkItem } from '@purlay/types';
import { isPersonHere, isPersonLast, watchPerson } from '../../data/person-here';
import { useI18n } from '../../i18n/i18n-provider';
import { useSession } from '../session/session';
import type { DescriptionText } from './description-editor';
import {
  ACTION_TOAST_MS,
  requestDetail,
  useWorkToast,
  type WorkToastInput,
} from './parts/work-toast';
import { useDescribeWorkFailure } from './projects-api';
import { characters } from './work-item-text';

/** What puts away each toast that holds a text which gave way to somebody else's, by item: a save of the description does. */
const offered = new Map<string, readonly (() => void)[]>();

/** How long the toast saying somebody else's change of a field stays: long enough to read it and reach Use mine. */
export const CONFLICT_TOAST_MS = 7000;

export const useDescriptionToasts = ({
  item: { id: itemId, title },
  itemKey,
  people,
  now,
}: {
  readonly item: WorkItem;
  /** The item's key, or none where its project has none. */
  readonly itemKey: string;
  readonly people: readonly User[];
  /** What the field holds as it is asked. */
  readonly now: () => DescriptionText | null;
}): {
  /** Over the limit, not sent: kept, with a way to copy it out of the page. */
  readonly tooLong: (written: DescriptionText) => void;
  /** Refused as stale until it was given up (#2490): kept, with a way to copy it out of the page. */
  readonly stale: (written: DescriptionText, failure: unknown) => void;
  readonly failed: (failure: unknown) => void;
  /** Somebody else's description is shown: who wrote it, and Use mine, until the person closes it or saves (#2490). */
  readonly theirs: (current: WorkItem, useMine: () => void) => void;
  /** The person's description landed: what was offered before it is not theirs to choose any more. */
  readonly saved: () => void;
} => {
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
  /** The same for a text that is nowhere else: taken away with a session that ends, and shown again when they are back. */
  const offer = (input: WorkToastInput): void => {
    if (!isPersonLast(client, userId)) return;
    let drawn: number | null = null;
    const hide = (): void => {
      const toast = drawn;
      drawn = null;
      if (toast !== null) dismiss(toast);
    };
    const end = (): void => {
      stopWatching();
      hide();
      const left = (offered.get(itemId) ?? []).filter((each) => each !== end);
      if (left.length === 0) offered.delete(itemId);
      else offered.set(itemId, left);
    };
    const draw = (): void => {
      const toast = show(input);
      drawn = toast;
      // Gone by its Close or its action, not hidden while they are away.
      whenGone(toast, () => {
        if (drawn === toast) end();
      });
    };
    const stopWatching = watchPerson(client, userId, { away: hide, back: draw, gone: end });
    offered.set(itemId, [...(offered.get(itemId) ?? []), end]);
    if (isPersonHere(client, userId)) draw();
  };
  const kept = (written: DescriptionText, message: string, failure?: unknown): void => {
    showTheirs({
      tone: 'error',
      message,
      ...requestDetail(t, failure),
      // One an item: a later one says what is kept now.
      tag: `description-kept:${itemId}`,
      durationMs: ACTION_TOAST_MS,
      actionLabel: t('projects.panel.description.copy'),
      onAction: (): void => {
        void navigator.clipboard.writeText((now() ?? written).text).catch(() => undefined);
      },
    });
  };
  return {
    tooLong: (written): void => {
      const count = characters(written.text);
      kept(
        written,
        t('projects.panel.description.tooLongKept', { max: WORK_ITEM_BODY_MAX, count }),
      );
    },
    stale: (written, failure): void => {
      kept(written, t('projects.panel.description.notSavedKept'), failure);
    },
    failed: (failure): void => {
      show({
        message: `${t('projects.items.updateFailed')} ${describe(failure)}`,
        ...requestDetail(t, failure),
      });
    },
    theirs: (current, useMine): void => {
      const by = people.find((person) => person.id === current.updatedBy);
      offer({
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
        onAction: useMine,
      });
    },
    saved: (): void => {
      for (const putAway of offered.get(itemId) ?? []) putAway();
    },
  };
};
