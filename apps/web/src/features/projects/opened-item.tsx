/**
 * The one item a link opened (`?item=`, from the find and from an assignment's notice), above the list of the items with no
 * project: asked for by its id, so it is shown wherever it stands — in a project, or far past the first page — drawn by the
 * list's own view, so it can be marked done, edited and deleted where it is, and focused on arrival.
 *
 * It says where the item belongs: no project, or the project's name from the overview's answer. A project that is not in that
 * answer is not in use (archived), which is said as that. An item that cannot be read is said as gone, with the way back to
 * the whole list, not as a failure to retry. A chunk of its own, loaded only for such an address.
 */
import { Suspense, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { WorkItem, WorkspaceMember } from '@purlay/types';
import { Icon } from '../../components/icon';
import { useProjectsApi } from './projects-api';
import { codeOf, failureKey, useDescribeFailure } from '../../data/failure';
import { failureInPlace } from '../../data/held-read';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { focusOnArrival } from '../../ui/ask-for-focus';
import { Button } from '../../ui/button';
import { ListSkeleton } from '../../ui/list-column';
import { useWorkspace } from '../shell/workspace';
import { useProjectOverview } from './overview-query';
import { InTheTrash, useTrashedItem } from './trash/trashed-item';
import { WorkError } from './parts/work-states';
import type { ItemView } from './views/item-views';
import { componentOf } from './views/view-chunks';

const NO_ARRIVAL = (): Record<string, never> => ({});

/** Rendered after the view inside its Suspense, so it runs once the row is in the page: the row takes focus, in view. */
const FocusRow = ({
  within,
  itemId,
}: {
  readonly within: React.RefObject<HTMLElement | null>;
  readonly itemId: string;
}): null => {
  useEffect(() => {
    const row = within.current?.querySelector<HTMLElement>('[data-item-row]');
    row?.scrollIntoView({ block: 'nearest' });
    focusOnArrival(row);
  }, [within, itemId]);
  return null;
};

/** Where the item belongs, in a line: no project, the project's name, or a project that is no longer in use. */
const WhereItIs = ({ item }: { readonly item: WorkItem }): React.JSX.Element => {
  const { t } = useI18n();
  const overview = useProjectOverview();
  if (item.projectId === null) return <>{t('projects.opened.noProject')}</>;
  if (overview.data === undefined) return <>{t('projects.opened.inProject.unknown')}</>;
  const project = overview.data.rows.find((row) => row.projectId === item.projectId);
  return (
    <>
      {project === undefined
        ? t('projects.opened.inProject.archived')
        : t('projects.opened.inProject', { name: project.name })}
    </>
  );
};

const OpenedItem = ({
  itemId,
  view,
  members,
  canDelete,
  heading,
  onClose,
  onInProject,
  retryTier,
}: {
  readonly itemId: string;
  readonly view: ItemView;
  readonly members: readonly WorkspaceMember[];
  readonly canDelete: (item: WorkItem) => boolean;
  readonly heading: React.RefObject<HTMLHeadingElement | null>;
  /** Back to the whole list: the address without the item. */
  readonly onClose: () => void;
  /** Told the item's project once it is read, when it is in one: where the screen marks it, or sends it on. */
  readonly onInProject?: (projectId: string) => void;
  /** Retry's tier where the item cannot be read: `secondary` where the page around it already shows its primary (D-441). */
  readonly retryTier: 'primary' | 'secondary';
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const describe = useDescribeFailure();
  const section = useRef<HTMLElement>(null);
  // Under the items' key, so every change to an item, here or in the list, reads it again.
  const item = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'one', itemId],
    queryFn: ({ signal }) => api.workItem(workspace.id, itemId, signal),
  });
  const View = componentOf(view);
  // Gone, the words are where focus goes, so a keyboard and a screen reader meet them, not the page's start.
  const goneNote = useRef<HTMLDivElement>(null);
  const gone = item.isError && failureKey(codeOf(item.error)) === 'failure.gone';
  const trashed = useTrashedItem(gone ? itemId : null);
  const said = gone && trashed !== 'looking';
  useEffect(() => {
    if (said) focusOnArrival(goneNote.current);
  }, [said]);
  const projectId = item.data?.projectId ?? null;
  const told = useRef(onInProject);
  useEffect(() => {
    told.current = onInProject;
  });
  useEffect(() => {
    if (projectId !== null) told.current?.(projectId);
  }, [projectId]);

  const close = (
    <Button variant="secondary" onClick={onClose}>
      {t('projects.opened.close')}
    </Button>
  );

  let body: React.JSX.Element;
  if (item.isPending || trashed === 'looking') {
    body = <ListSkeleton label={t('projects.opened.loading')} />;
  } else if (failureInPlace(item) || item.data === undefined) {
    body = gone ? (
      <div
        ref={goneNote}
        {...(trashed === null ? { role: 'status' } : {})}
        tabIndex={-1}
        className="flex flex-col items-start gap-3 px-4 py-3 outline-none"
      >
        {trashed === null ? (
          <>
            <p className="text-body text-ink">{t('projects.opened.gone')}</p>
            {close}
          </>
        ) : (
          <InTheTrash trashed={trashed} onClose={onClose} />
        )}
      </div>
    ) : (
      // In the marked section itself, not a card within it: the error every Projects view draws (D-441).
      <WorkError
        as="h3"
        title={t('projects.opened.error')}
        body={describe(item.error)}
        failure={item.error}
        retryTier={retryTier}
        retryLabel={t('common.retry')}
        onRetry={() => {
          void item.refetch();
        }}
      />
    );
  } else {
    body = (
      <>
        <Suspense fallback={<ListSkeleton label={t('projects.opened.loading')} />}>
          <View
            items={[item.data]}
            members={members}
            canDelete={canDelete}
            arrival={NO_ARRIVAL}
            label={t('projects.opened.title')}
            scope={`opened:${itemId}`}
            heading={heading}
          />
          <FocusRow within={section} itemId={itemId} />
        </Suspense>
        <div className="flex">{close}</div>
      </>
    );
  }

  return (
    <section
      ref={section}
      aria-labelledby="projects-opened-item"
      // Marked as what the person came for: an accent edge, kept while it is open, not a flash that a click would hide.
      className="flex flex-col gap-2 rounded-xl border-l-marker border-accent bg-accent-subtle p-3"
    >
      <h2 id="projects-opened-item" className="flex items-center gap-2 text-label text-ink">
        <Icon name="item-item" size="sm" />
        {t('projects.opened.title')}
        {item.data === undefined ? null : (
          <span className="min-w-0 truncate font-normal text-ink-muted">
            · <WhereItIs item={item.data} />
          </span>
        )}
      </h2>
      {body}
    </section>
  );
};

export default OpenedItem;
