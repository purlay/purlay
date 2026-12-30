/**
 * Repeat (D-521): an item's window for having it made again on its days, opened from its menu and from its page's line. The item is
 * read first, since its row does not say whether it repeats: then it is set, changed by who may, or shown to who may not. A rhythm of
 * a later release says only that the item repeats.
 *
 * A chunk of its own, asked for when it is opened.
 */
import { useState } from 'react';
import type { ItemRepeat, ProjectDetail, SnapshotItem, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { LoadingStatus } from '../../../ui/skeleton';
import { useSession } from '../../session/session';
import type { ProjectItems } from '../item-templates/template-facts';
import { useProjectOverview } from '../overview-query';
import { WorkButton } from '../parts/work-button';
import { WorkDialogFrame, WorkDialogParts } from '../parts/work-dialog';
import { SkeletonBar, WorkError } from '../parts/work-states';
import { useLeadsProject } from '../project-work';
import { useDescribeWorkFailure } from '../projects-api';
import { useToday } from '../today';
import { useWorkspaceDays } from '../workspace-days';
import { RepeatEdit } from './repeat-edit';
import { Standing, WhatIsMade } from './repeat-parts';
import { makesOfCopy, makesOfItem } from './repeat-makes';
import { useRepeatOfItem, type RepeatOfOne } from './repeat-query';
import { dayWords, namedDay, rhythmWords } from './repeat-words';

/** Whether the person may change it: who set it, the lead of the project it is in, an owner or an admin. */
const useMayChange = (read: RepeatOfOne | undefined, project: ProjectDetail): boolean => {
  const { user } = useSession();
  const rows = useProjectOverview().data?.rows;
  const of = read === undefined || read.kind === 'none' ? undefined : read.of;
  // Its item may have been moved here since from the project it is in.
  const its =
    of === undefined || of.projectId === project.id
      ? project
      : rows?.find(({ projectId }) => projectId === of.projectId);
  const leads = useLeadsProject(its);
  return of === undefined || leads || of.setBy === user.id;
};

/** How it repeats, to read: for who may not change it. */
const AsItIs = ({
  repeat,
  people,
}: {
  readonly repeat: ItemRepeat;
  readonly people: readonly User[];
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const today = useToday();
  const setBy = people.find(({ id }) => id === repeat.setBy);
  // One that is over says its last day at the top.
  const over = repeat.pausedAt === null && repeat.nextOn === null;
  const lastDay = over ? null : repeat.endsOn;
  return (
    <>
      <Standing repeat={repeat} mayChange={false} />
      <div className="mt-3 rounded-row bg-surface-well px-4 py-3">
        <p className="m-0 text-row font-medium text-ink">
          {rhythmWords(t, locale, repeat.rule, repeat.startsOn)}
        </p>
        {repeat.nextOn === null ? null : (
          <p className="m-0 mt-1 text-control text-ink-secondary">
            {t('projects.itemRepeats.next', { days: dayWords(t, locale, repeat.nextOn, today) })}
          </p>
        )}
        {lastDay === null ? null : (
          <p className="m-0 mt-1 text-control text-ink-secondary">
            {t('projects.itemRepeats.lastDay', { day: namedDay(locale, lastDay, today) })}
          </p>
        )}
      </div>
      <p className="m-0 mt-3 text-control text-ink-secondary">
        {setBy === undefined
          ? null
          : `${t('projects.itemRepeats.setBy', { name: setBy.displayName })}. `}
        {t('projects.itemRepeats.notYours')}
      </p>
      <WhatIsMade makes={makesOfCopy(repeat.definition)} left={repeat.left} people={people} />
    </>
  );
};

const RepeatDialog = ({
  project,
  item,
  has,
  people,
  onClose,
}: {
  readonly project: ProjectDetail;
  readonly item: SnapshotItem;
  readonly has: ProjectItems;
  /** Everyone who may be named: the members, and those the project's answer tells. */
  readonly people: readonly User[];
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeWorkFailure();
  const { dayOf } = useWorkspaceDays();
  const { query, reads, nowRepeats } = useRepeatOfItem(item.id);
  const { data: read, error, refetch } = query;
  const mayChange = useMayChange(read, project);
  const [elsewhere, setElsewhere] = useState<string | null>(null);
  const [setHere, setSetHere] = useState<string | null>(null);

  let shown: React.ReactNode;
  if (read !== undefined && read.kind !== 'unreadable' && mayChange) {
    shown = (
      <RepeatEdit
        // Another form for another repeat, or for none: what was typed belongs to the one it was typed on. One set here while the
        // person wrote on is the same form still, the focus in it too.
        key={read.kind === 'one' && read.repeat.id !== setHere ? read.repeat.id : 'new'}
        projectId={read.kind === 'one' ? read.of.projectId : project.id}
        read={read}
        reads={reads}
        // The copy's title may be an older one, and what is said is about what the person sees.
        title={item.title}
        makes={
          read.kind === 'one'
            ? makesOfCopy(read.repeat.definition)
            : makesOfItem(item, has, dayOf(read.item.createdAt))
        }
        people={people}
        elsewhere={elsewhere}
        onSet={async (repeat) => {
          setSetHere(repeat.id);
          await nowRepeats(project.id, repeat);
        }}
        onElsewhere={setElsewhere}
        onClose={onClose}
      />
    );
  } else {
    shown = (
      <WorkDialogParts
        pinnedFooter="always"
        title={t('projects.itemRepeats.title')}
        description={item.title}
        footer={
          <WorkButton height="primary" phone="touch" onClick={onClose}>
            {t('common.close')}
          </WorkButton>
        }
      >
        {read === undefined ? (
          error === null ? (
            <LoadingStatus
              label={t('projects.itemRepeats.loading')}
              className="mt-5 flex min-h-30 flex-col gap-4"
            >
              <SkeletonBar className="w-24" />
              <SkeletonBar className="w-2/3" />
              <SkeletonBar className="w-full" />
              <SkeletonBar className="w-1/2" />
            </LoadingStatus>
          ) : (
            <WorkError
              as="h3"
              title={t('projects.itemRepeats.readFailed')}
              body={describe(error)}
              retryLabel={t('common.retry')}
              retryPhone="touch"
              onRetry={() => void refetch()}
              failure={error}
              className="mt-3"
            />
          )
        ) : read.kind === 'one' ? (
          <AsItIs repeat={read.repeat} people={people} />
        ) : (
          <p className="m-0 mt-3 text-control text-ink">{t('projects.itemRepeats.unreadable')}</p>
        )}
      </WorkDialogParts>
    );
  }
  return (
    <WorkDialogFrame narrow onClose={onClose} closeLabel={t('common.close')}>
      {shown}
    </WorkDialogFrame>
  );
};

export default RepeatDialog;
