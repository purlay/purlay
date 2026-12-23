/** What the item panel's description says of a save that did not land (`use-description-draft.ts`), each in the Projects toast. */
import { WORK_ITEM_BODY_MAX, type User, type WorkItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import type { DescriptionText } from './description-editor';
import { ACTION_TOAST_MS, requestDetail, useWorkToast } from './parts/work-toast';
import { useDescribeWorkFailure } from './projects-api';
import { characters } from './work-item-text';

/** How long the toast saying somebody else's change stays: long enough to read it and reach Use mine. */
export const CONFLICT_TOAST_MS = 7000;

export const useDescriptionToasts = (
  itemId: string,
  people: readonly User[],
): {
  /** Over the limit, not sent: kept, with a way to copy it out of the page. */
  readonly tooLong: (written: DescriptionText) => void;
  /** Refused as stale until it was given up (#2490): kept, with a way to copy it out of the page. */
  readonly stale: (written: DescriptionText, failure: unknown) => void;
  readonly failed: (failure: unknown) => void;
  /** Somebody else's description is shown: who wrote it, and Use mine. */
  readonly theirs: (current: WorkItem, useMine: () => void) => void;
} => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();
  const kept = (written: DescriptionText, message: string, failure?: unknown): void => {
    show({
      tone: 'error',
      message,
      ...requestDetail(t, failure),
      // One an item: a later one says what is kept now.
      tag: `description-kept:${itemId}`,
      durationMs: ACTION_TOAST_MS,
      actionLabel: t('projects.panel.description.copy'),
      onAction: (): void => {
        void navigator.clipboard.writeText(written.text).catch(() => undefined);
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
      show({
        message: t('projects.panel.conflict', {
          name: by?.displayName ?? t('projects.comments.former'),
          fields: t('projects.work.field.description'),
        }),
        ...(by === undefined ? {} : { face: { name: by.displayName, username: by.username } }),
        durationMs: CONFLICT_TOAST_MS,
        actionLabel: t('projects.panel.useMine'),
        onAction: useMine,
      });
    },
  };
};
