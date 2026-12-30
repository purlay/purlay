/**
 * Remind me (D-522): the person's own reminders on an item and one more, opened from the item's menu and from its page's line. On an
 * item that is finished or in an archived project nothing can be set, and those it has can be taken away.
 *
 * A chunk of its own, asked for when it is opened.
 */
import { useRef, useState } from 'react';
import type { ItemReminder } from '@purlay/types';
import { ITEM_REMINDERS_PER_ITEM_MAX } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { LoadingStatus } from '../../../ui/skeleton';
import { WorkButton } from '../parts/work-button';
import { WorkDialogFrame, WorkDialogParts } from '../parts/work-dialog';
import { SkeletonBar, WorkError } from '../parts/work-states';
import { useDescribeWorkFailure } from '../projects-api';
import { useWorkspaceDays } from '../workspace-days';
import { RemindForm } from './remind-form';
import { momentsByDue, sleeps, workspaceClockWords, type RemindedItem } from './reminder-words';
import { SetReminders } from './set-reminders';
import { useItemReminders, useSaying } from './use-item-reminders';

/** Why there is nothing to choose, or null where there is. */
const useShut = (item: RemindedItem, set: readonly ItemReminder[]): string | null => {
  const { t } = useI18n();
  if (item.archived) return t('projects.itemReminders.archived');
  if (sleeps(item)) return t('projects.itemReminders.finished');
  return set.length >= ITEM_REMINDERS_PER_ITEM_MAX
    ? t('projects.itemReminders.limit.item', { max: ITEM_REMINDERS_PER_ITEM_MAX })
    : null;
};

const Read = ({
  item,
  set,
  onClose,
}: {
  readonly item: RemindedItem;
  readonly set: readonly ItemReminder[];
  readonly onClose: () => void;
}): React.JSX.Element => {
  const saying = useSaying();
  const { t } = saying;
  const heading = useRef<HTMLHeadingElement>(null);
  // From the press of Set until it is refused the window stays as it was pressed: with the fifth there would be no form left to close it.
  const [held, setHeld] = useState<readonly ItemReminder[] | null>(null);
  const shown = held ?? set;
  const shut = useShut(item, shown);
  const { format: workspace } = useWorkspaceDays();
  const standing = (
    <SetReminders
      item={item}
      set={shown}
      saying={saying}
      onRemoved={() => {
        heading.current?.focus({ preventScroll: true });
      }}
    />
  );
  if (shut === null)
    return (
      <RemindForm
        item={item}
        set={shown}
        saying={saying}
        titleRef={heading}
        hold={(holding) => {
          setHeld(holding ? set : null);
        }}
        onClose={onClose}
      >
        {standing}
      </RemindForm>
    );
  return (
    <WorkDialogParts
      titleRef={heading}
      title={t('projects.itemReminders.title')}
      description={item.title}
      footer={
        <WorkButton height="primary" phone="touch" onClick={onClose}>
          {t('common.close')}
        </WorkButton>
      }
    >
      {standing}
      <p className="m-0 mt-5 text-control text-ink-secondary">
        {[shut, workspaceClockWords(saying, workspace, momentsByDue(shown))]
          .filter((words) => words !== null)
          .join(' ')}
      </p>
    </WorkDialogParts>
  );
};

const RemindDialog = ({
  item,
  onClose,
}: {
  readonly item: RemindedItem;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeWorkFailure();
  const { data, error, refetch } = useItemReminders(item);
  return (
    <WorkDialogFrame narrow onClose={onClose} closeLabel={t('common.close')}>
      {data === undefined ? (
        <WorkDialogParts
          title={t('projects.itemReminders.title')}
          description={item.title}
          footer={
            <WorkButton height="primary" phone="touch" onClick={onClose}>
              {t('common.close')}
            </WorkButton>
          }
        >
          {error === null ? (
            <LoadingStatus
              label={t('projects.itemReminders.loading')}
              className="mt-5 flex min-h-30 flex-col gap-4"
            >
              <SkeletonBar className="w-2/3" />
              <SkeletonBar className="w-1/2" />
              <SkeletonBar className="w-2/3" />
              <SkeletonBar className="w-1/2" />
            </LoadingStatus>
          ) : (
            <WorkError
              as="h3"
              title={t('projects.itemReminders.readFailed')}
              body={describe(error)}
              retryLabel={t('common.retry')}
              retryPhone="touch"
              onRetry={() => void refetch()}
              failure={error}
              className="mt-3"
            />
          )}
        </WorkDialogParts>
      ) : (
        <Read item={item} set={data} onClose={onClose} />
      )}
    </WorkDialogFrame>
  );
};

export default RemindDialog;
