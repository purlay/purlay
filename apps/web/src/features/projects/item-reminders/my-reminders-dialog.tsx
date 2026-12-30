/**
 * All of the person's reminders on items (D-522), opened from My work: the soonest first, each with its item, when it comes and its
 * Remove. Those on finished items are a press away: they are not told, and they count towards what a person may keep.
 *
 * A chunk of its own, asked for when it is opened.
 */
import { useEffect, useRef, useState } from 'react';
import { ITEM_REMINDERS_PER_WORKSPACE_MAX, type MyItemReminder } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { projectItemHref, NO_PROJECT_ID } from '../../../router/project-addresses';
import { useRoute } from '../../../router/router-provider';
import { LoadingStatus } from '../../../ui/skeleton';
import { useWorkspace } from '../../shell/workspace';
import { useProjectOverview } from '../overview-query';
import { segmentLook } from '../parts/density-switch';
import { SegmentTrack } from '../parts/segment-track';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkDialogFrame, WorkDialogParts } from '../parts/work-dialog';
import { FieldError, intoSight } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { SkeletonBar, WorkError, WorkState } from '../parts/work-states';
import { useWorkToast } from '../parts/work-toast';
import { useDescribeWorkFailure } from '../projects-api';
import { useWorkspaceDays } from '../workspace-days';
import {
  askedWords,
  listedWords,
  momentsByDue,
  workspaceClockWords,
  type Saying,
} from './reminder-words';
import {
  useMyItemReminders,
  useRemoveReminder,
  useSaying,
  type ListedItems,
} from './use-item-reminders';

const WHICH = [
  { items: 'open', words: 'projects.itemReminders.mine.onOpen' },
  { items: 'finished', words: 'projects.itemReminders.mine.onFinished' },
] as const;

const WAITING_NAMES = ['w-54/100', 'w-72/100', 'w-46/100'] as const;

const Waiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <LoadingStatus
      label={t('projects.itemReminders.loading')}
      className="mt-4 border-t-hairline border-table-divider"
    >
      {WAITING_NAMES.map((name) => (
        <span
          key={name}
          aria-hidden="true"
          className="flex min-h-14 items-center gap-3 border-b-hairline border-table-divider py-2"
        >
          <SkeletonBar className="size-4 shrink-0 rounded-sm" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <SkeletonBar className={name} />
            <SkeletonBar className="w-20" />
          </span>
        </span>
      ))}
    </LoadingStatus>
  );
};

const ReminderRow = ({
  reminder,
  projectName,
  finished,
  saying,
  busy,
  refusal,
  onOpen,
  onRemove,
}: {
  readonly reminder: MyItemReminder;
  /** Null where it is in no project, or in one that is not in use. */
  readonly projectName: string | null;
  readonly finished: boolean;
  readonly saying: Saying;
  readonly busy: boolean;
  /** Why it was not taken away. */
  readonly refusal: string | null;
  /** Null for an item in the trash, which has no page to open. */
  readonly onOpen: (() => void) | null;
  readonly onRemove: () => void;
}): React.JSX.Element => {
  const { t } = saying;
  const title = reminder.item?.title ?? t('projects.itemReminders.mine.trashed');
  const asked = askedWords(saying, reminder);
  return (
    <li data-reminder={reminder.id} className="border-b-hairline border-table-divider py-2">
      <div className="flex min-h-10 items-center gap-3">
        <WorkGlyph name="reminder" className="shrink-0 text-ink-tertiary" />
        <span className="flex min-w-0 flex-1 flex-col">
          {onOpen === null ? (
            <span className="text-row font-medium text-ink-secondary">{title}</span>
          ) : (
            <button
              type="button"
              onClick={onOpen}
              className="relative rounded-sm text-left text-row font-medium text-ink wrap-anywhere hover:underline max-phone:after:absolute max-phone:after:inset-x-0 max-phone:after:top-1/2 max-phone:after:h-touch max-phone:after:-translate-y-1/2"
            >
              {title}
            </button>
          )}
          <span className="text-control text-ink-secondary tabular-nums">
            {finished ? asked : listedWords(saying, reminder, reminder.item?.dueOn ?? null)}
          </span>
          {projectName === null ? null : (
            <span className="truncate text-control text-ink-tertiary">{projectName}</span>
          )}
        </span>
        <WorkIconButton
          glyph="close"
          glyphSize="sm"
          label={t('projects.itemReminders.mine.removeOf', { title, reminder: asked })}
          data-remove=""
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) onRemove();
          }}
        />
      </div>
      {refusal === null ? null : (
        <div ref={intoSight}>
          <FieldError>{refusal}</FieldError>
        </div>
      )}
    </li>
  );
};

interface Refusal {
  readonly reminder: MyItemReminder;
  readonly words: string;
}

interface Removal {
  /** One is on its way: a second waits for it. */
  readonly busy: boolean;
  /** The last that was refused, until another is asked for. */
  readonly refusal: Refusal | null;
  readonly takeAway: (reminder: MyItemReminder, shown: readonly MyItemReminder[]) => Promise<void>;
}

/** Whether the row that goes takes the focus with it: it is on it, or on nothing a person chose. */
const focusGoesWith = (row: Element | null, dialog: Element | null): boolean => {
  const { activeElement } = document;
  return (
    activeElement === null ||
    activeElement === document.body ||
    activeElement === dialog ||
    row?.contains(activeElement) === true
  );
};

/**
 * Taking one away, held over the list and not in it: the answer may come with the other list on screen, or with the window closed, and
 * is said there. The focus moves only where the row took it along.
 */
const useRemoval = (title: React.RefObject<HTMLHeadingElement | null>, t: Saying['t']): Removal => {
  const { show } = useWorkToast();
  const remove = useRemoveReminder();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return (): void => {
      open.current = false;
    };
  }, []);

  const rowOf = (dialog: Element | null, reminderId: string | undefined): Element | null =>
    reminderId === undefined
      ? null
      : (dialog?.querySelector(`[data-reminder="${reminderId}"]`) ?? null);
  const takeAway: Removal['takeAway'] = async (reminder, shown) => {
    const dialog = title.current?.closest('[role="dialog"]') ?? null;
    const row = rowOf(dialog, reminder.id);
    const at = shown.indexOf(reminder);
    const takesItsPlace = shown[at + 1] ?? shown[at - 1];
    setBusy(true);
    setRefusal(null);
    const words = await remove(reminder);
    setBusy(false);
    if (words !== null) {
      if (open.current) setRefusal({ reminder, words });
      else show({ tone: 'error', message: words });
      return;
    }
    if (focusGoesWith(row, dialog)) {
      const next = rowOf(dialog, takesItsPlace?.id)?.querySelector<HTMLElement>('[data-remove]');
      (next ?? title.current)?.focus({ preventScroll: next == null });
    }
    show({ glyph: 'reminder', message: t('projects.itemReminders.done.removed') });
  };
  return { busy, refusal, takeAway };
};

const RemindersList = ({
  items,
  reminders,
  removal: { busy, refusal, takeAway },
  saying,
  onClose,
}: {
  readonly items: ListedItems;
  readonly reminders: readonly MyItemReminder[];
  readonly removal: Removal;
  readonly saying: Saying;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { navigate } = useRoute();
  const { workspace } = useWorkspace();
  const overview = useProjectOverview();
  return (
    <ul
      role="list"
      className="m-0 mt-4 flex list-none flex-col border-t-hairline border-table-divider p-0"
    >
      {reminders.map((reminder) => {
        const { item, itemId } = reminder;
        return (
          <ReminderRow
            key={reminder.id}
            reminder={reminder}
            projectName={
              overview.data?.rows.find(({ projectId }) => projectId === item?.projectId)?.name ??
              null
            }
            finished={items === 'finished'}
            saying={saying}
            busy={busy}
            refusal={refusal?.reminder.id === reminder.id ? refusal.words : null}
            onOpen={
              item === null
                ? null
                : (): void => {
                    onClose();
                    navigate(
                      projectItemHref(workspace.slug, item.projectId ?? NO_PROJECT_ID, itemId),
                    );
                  }
            }
            onRemove={() => {
              void takeAway(reminder, reminders);
            }}
          />
        );
      })}
    </ul>
  );
};

/** Over the list: a removal refused whose row is in the other list, a reading that failed, and that there may be more. */
const Notices = ({
  reminders,
  refusal,
  failure,
  saying: { t },
  onRetry,
}: {
  readonly reminders: readonly MyItemReminder[];
  readonly refusal: Refusal | null;
  /** Why what is shown could not be read again, in words. */
  readonly failure: string | null;
  readonly saying: Saying;
  readonly onRetry: () => void;
}): React.JSX.Element => (
  <>
    {refusal === null || reminders.some(({ id }) => id === refusal.reminder.id) ? null : (
      <div ref={intoSight} className="mt-3">
        <FieldError>
          {t('projects.itemReminders.mine.refusedOf', {
            title: refusal.reminder.item?.title ?? t('projects.itemReminders.mine.trashed'),
            why: refusal.words,
          })}
        </FieldError>
      </div>
    )}
    {failure === null ? null : (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <FieldError>{`${t('projects.itemReminders.mine.mayBeOld')} ${failure}`}</FieldError>
        <WorkButton glyph="refresh" phone="touch" onClick={onRetry}>
          {t('common.retry')}
        </WorkButton>
      </div>
    )}
    {reminders.length < ITEM_REMINDERS_PER_WORKSPACE_MAX ? null : (
      <p className="m-0 mt-3 text-control text-ink-secondary">
        {t('projects.itemReminders.mine.first', { max: ITEM_REMINDERS_PER_WORKSPACE_MAX })}
      </p>
    )}
  </>
);

const MyRemindersDialog = ({ onClose }: { readonly onClose: () => void }): React.JSX.Element => {
  const saying = useSaying();
  const { t } = saying;
  const { format: workspace } = useWorkspaceDays();
  const describe = useDescribeWorkFailure();
  const [items, setItems] = useState<ListedItems>('open');
  const { data, error, refetch } = useMyItemReminders(items);
  const title = useRef<HTMLHeadingElement>(null);
  const open = items === 'open';
  const removal = useRemoval(title, t);
  const listed = data ?? [];

  const clock = workspaceClockWords(saying, workspace, momentsByDue(listed));

  let body: React.ReactNode;
  // None listed and the last reading failed: that there are none is not known.
  if (listed.length === 0 && (data === undefined || error !== null))
    body =
      error === null ? (
        <Waiting />
      ) : (
        <WorkError
          as="h3"
          className="py-6"
          title={t('projects.itemReminders.readFailed')}
          body={describe(error)}
          failure={error}
          retryLabel={t('common.retry')}
          retryPhone="touch"
          onRetry={() => void refetch()}
        />
      );
  else if (listed.length === 0)
    body = (
      <WorkState
        as="h3"
        glyph="reminder"
        className="py-6"
        title={t(
          open ? 'projects.itemReminders.mine.none' : 'projects.itemReminders.mine.noneFinished',
        )}
        body={open ? t('projects.itemReminders.mine.noneHow') : ''}
      />
    );
  else
    body = (
      <RemindersList
        key={items}
        items={items}
        reminders={listed}
        removal={removal}
        saying={saying}
        onClose={onClose}
      />
    );

  return (
    <WorkDialogFrame narrow onClose={onClose} closeLabel={t('common.close')}>
      <WorkDialogParts
        pinnedFooter="always"
        titleRef={title}
        title={t('projects.itemReminders.mine.title')}
        description={t(
          open ? 'projects.itemReminders.mine.about' : 'projects.itemReminders.mine.aboutFinished',
        )}
        footer={
          <WorkButton height="primary" phone="touch" onClick={onClose}>
            {t('common.close')}
          </WorkButton>
        }
      >
        <SegmentTrack
          chosen={items}
          role="group"
          aria-label={t('projects.itemReminders.mine.which')}
          className="mt-4"
        >
          {WHICH.map((each) => (
            <button
              key={each.items}
              type="button"
              aria-pressed={items === each.items}
              onClick={() => {
                setItems(each.items);
              }}
              className={segmentLook(items === each.items, 'control', 'touch')}
            >
              {t(each.words)}
            </button>
          ))}
        </SegmentTrack>
        <Notices
          reminders={listed}
          refusal={removal.refusal}
          failure={error === null || listed.length === 0 ? null : describe(error)}
          saying={saying}
          onRetry={() => void refetch()}
        />
        {body}
        {clock === null ? null : (
          <p className="m-0 mt-4 text-control text-ink-secondary">{clock}</p>
        )}
      </WorkDialogParts>
    </WorkDialogFrame>
  );
};

export default MyRemindersDialog;
