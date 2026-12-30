/**
 * The project's items that repeat (D-521), opened from its menu: every member reads them all; who set one, the project's lead, an
 * owner and an admin change it, pause it, replace the copy it keeps and delete it. One being changed takes the list's place in the
 * same window. It needs no item: a repeat goes on when the one it was set on is finished, moved or deleted.
 *
 * A chunk of its own, asked for when it is opened.
 */
import { useMemo, useState } from 'react';
import type { ItemRepeat, ProjectDetail, User } from '@purlay/types';
import type { ListedRepeat } from '../../../data/endpoints/projects-item-repeats';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import type { ProjectItems } from '../item-templates/template-facts';
import { rowButton, useNameFocused } from '../parts/use-name-focused';
import { WorkButton } from '../parts/work-button';
import { WorkDialogFrame, WorkDialogParts } from '../parts/work-dialog';
import { WorkError, WorkState } from '../parts/work-states';
import { useWorkToast } from '../parts/work-toast';
import { isContainer, placesInPlanOrder, useWorkRights } from '../project-work';
import { useDescribeWorkFailure } from '../projects-api';
import { RepeatEdit } from './repeat-edit';
import { makesOfCopy } from './repeat-makes';
import { StandingNote } from './repeat-parts';
import { RepeatRow } from './repeat-row';
import { useListedReads, useRepeats, type ListedReads } from './repeats-query';
import { RepeatsSkeleton } from './repeats-skeleton';
import { ReplaceCopyDialog } from './replace-copy-dialog';
import { useRepeatOpening } from './use-repeat-opening';

const NO_REPEATS: readonly ListedRepeat[] = [];
/** The rows a window shows at once; what could not be made further down is said over them too. */
const ROWS_IN_SIGHT = 4;

const couldNotBeMade = ({ refusal, pausedAt }: ListedRepeat): boolean =>
  refusal !== null && pausedAt === null;

/** What stands in the list's place where there is none: read, not read, or empty with how one is set. */
const NoRepeats = ({
  read,
}: {
  readonly read: ReturnType<typeof useRepeats>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeWorkFailure();
  if (read.isError)
    return (
      <WorkError
        as="h3"
        className="py-6"
        title={t('projects.itemRepeats.list.failed')}
        body={describe(read.error)}
        failure={read.error}
        retryLabel={t('common.retry')}
        retryPhone="touch"
        onRetry={() => {
          void read.refetch();
        }}
      />
    );
  if (read.data === undefined) return <RepeatsSkeleton />;
  return (
    <WorkState
      as="h3"
      glyph="repeat"
      className="py-6"
      title={t('projects.itemRepeats.list.none')}
      body={t('projects.itemRepeats.list.noneHow')}
    />
  );
};

/** One of them in the list's place, held as it was read and as each write answers it. */
const ListedEdit = ({
  projectId,
  opened,
  reads,
  people,
  onBack,
}: {
  readonly projectId: string;
  readonly opened: ItemRepeat;
  readonly reads: ListedReads;
  readonly people: readonly User[];
  readonly onBack: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const [repeat, setRepeat] = useState(opened);
  const { id, title } = repeat;
  const listed = reads.readsOf(id);
  return (
    <RepeatEdit
      projectId={projectId}
      read={{ kind: 'one', repeat }}
      reads={{
        ...listed,
        readAgain: async (): Promise<ItemRepeat | null> => {
          const now = await listed.readAgain();
          if (now !== null) setRepeat(now);
          return now;
        },
        hold: async (now): Promise<void> => {
          setRepeat(now);
          await listed.hold(now);
        },
      }}
      title={title}
      makes={makesOfCopy(repeat.definition)}
      people={people}
      onElsewhere={() => {
        show({ tone: 'error', message: t('projects.itemRepeats.list.gone', { title }) });
        onBack();
      }}
      note={
        <WorkButton tier="ghost" height="primary" phone="touch" glyph="arrow-left" onClick={onBack}>
          {t('projects.itemRepeats.list.back')}
        </WorkButton>
      }
      onClose={onBack}
    />
  );
};

const RepeatsDialog = ({
  project,
  has,
  people,
  onClose,
}: {
  readonly project: ProjectDetail;
  /** Every item of the project, for a copy to be replaced with, with its labels and fields. */
  readonly has: ProjectItems;
  /** Everyone who may be named: the members, and those the project's answer tells. */
  readonly people: readonly User[];
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const { show } = useWorkToast();
  const rights = useWorkRights(project);
  const read = useRepeats(project.id);
  const reads = useListedReads(project.id);
  const repeats = read.data?.repeats ?? NO_REPEATS;
  const [edited, setEdited] = useState<ItemRepeat | null>(null);
  const { reading, replacing, open, notReplaced } = useRepeatOpening(reads, setEdited);
  const title = useNameFocused(edited?.id ?? null);
  // One that holds others is made for its gatekeeper alone, so it is offered to nobody else.
  const itemPlaces = useMemo(() => {
    const offered = rights.containers
      ? has.items
      : has.items.filter((item) => !isContainer(project, item));
    return placesInPlanOrder(project, has.items, offered);
  }, [project, has.items, rights.containers]);

  const mayChange = ({ setBy }: ListedRepeat): boolean =>
    rights.edit && (rights.containers || setBy === user.id);
  const note =
    project.archivedAt !== null
      ? t('projects.work.refused.archived')
      : repeats.every(mayChange)
        ? null
        : t('projects.itemRepeats.list.whoChanges');
  const notMade = repeats.filter(couldNotBeMade).length;
  const goHome = (): void => {
    title.current?.focus();
  };
  return (
    <>
      {/* The same window, so nothing of it moves and closing gives the focus back to what opened it. */}
      <WorkDialogFrame narrow onClose={onClose} closeLabel={t('common.close')}>
        {edited !== null ? (
          <ListedEdit
            key={edited.id}
            projectId={project.id}
            opened={edited}
            reads={reads}
            people={people}
            onBack={() => {
              setEdited(null);
            }}
          />
        ) : (
          <WorkDialogParts
            pinnedFooter="always"
            titleRef={title}
            title={t('projects.itemRepeats.list.title')}
            description={repeats.length === 0 ? '' : t('projects.itemRepeats.list.about')}
            note={note}
            footer={
              <WorkButton height="primary" phone="touch" onClick={onClose}>
                {t('common.close')}
              </WorkButton>
            }
          >
            {repeats.length === 0 ? (
              <NoRepeats read={read} />
            ) : (
              <>
                {!repeats.slice(ROWS_IN_SIGHT).some(couldNotBeMade) ? null : (
                  <StandingNote glyph="alert">
                    {t('projects.itemRepeats.list.notMade', { count: notMade })}
                  </StandingNote>
                )}
                <ul
                  role="list"
                  className="m-0 mt-4 flex list-none flex-col border-t-hairline border-table-divider p-0"
                >
                  {repeats.map((repeat) => (
                    <RepeatRow
                      key={repeat.id}
                      projectId={project.id}
                      projectKey={project.key}
                      repeat={repeat}
                      people={people}
                      mayChange={mayChange(repeat)}
                      reading={reading === repeat.id}
                      itemPlaces={itemPlaces}
                      reads={reads}
                      onEdit={() => {
                        void open(repeat, null);
                      }}
                      onReplace={(itemId) => {
                        const item = has.items.find(({ id }) => id === itemId);
                        if (item === undefined) return;
                        // The picker goes with the press: what opens next gives the focus back to the row.
                        rowButton(title.current, repeat.id)?.focus();
                        void open(repeat, item);
                      }}
                      goHome={goHome}
                    />
                  ))}
                </ul>
              </>
            )}
          </WorkDialogParts>
        )}
      </WorkDialogFrame>
      {replacing === null ? null : (
        <ReplaceCopyDialog
          key={replacing.repeat.id}
          project={project}
          repeat={replacing.repeat}
          item={replacing.by}
          described={replacing.described}
          itemMadeAt={replacing.itemMadeAt}
          has={has}
          people={people}
          reads={reads.readsOf(replacing.repeat.id)}
          onGone={() => {
            show({
              tone: 'error',
              message: t('projects.itemRepeats.list.gone', { title: replacing.repeat.title }),
            });
            notReplaced();
          }}
          onClose={notReplaced}
        />
      )}
    </>
  );
};

export default RepeatsDialog;
