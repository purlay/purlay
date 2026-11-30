/**
 * An item, in the project's right panel (design §6.10; D-366): the thread panel's place (`w-thread`), sliding in from its edge,
 * drawn at once from the project's snapshot and its details as they arrive. Where it is (its ancestors), its title, status,
 * assignee, due day, what it is under — offering only places the rules allow — and the project it is in; its details as text;
 * its sub-items with Add sub-item where a level is left; who last changed it; its comments, and Follow.
 *
 * - **Every edit is shown at once** through the project's change (`item-change.ts`), and a refusal is said here with the reason.
 * - **Escape closes it**, focus going back to the item's row or card; on a narrow window it covers the view, with Back.
 *
 * A chunk of its own: the project screen asks for it the first time an item is opened.
 */
import { Suspense, lazy, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  WORK_ITEM_BODY_MAX,
  WORK_ITEM_DEPTH_MAX,
  type SnapshotItem,
  type WorkItem,
} from '@purlay/types';
import { Icon } from '../../components/icon';
import { codeOf, failureKey, useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { ConfirmDialog } from '../../ui/confirm-dialog';
import { DateField } from '../../ui/date-field';
import { IconButton } from '../../ui/icon-button';
import { movementClass } from '../../ui/motion';
import { useReducedMotion } from '../../ui/reduced-motion';
import { Select } from '../../ui/select';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { useToast } from '../../ui/toast';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useWorkspace } from '../shell/workspace';
import { FollowButton } from './follow-button';
import { useCanDelete } from './item-change';
import { useProjectOverview } from './overview-query';
import { patchSnapshot, removeFromSnapshot, snapshotItemOf } from './project-store';
import { allowedParents, branchOf, isContainer, refusalWords } from './project-work';
import { useProjectsApi } from './projects-api';
import { bodyProblem, characters, titleProblem } from './work-item-text';
import type { ProjectWork } from './views/project-views';
import { StatusMenu, glyphOf } from './views/row-parts';

const ItemComments = lazy(() => import('./item-comments'));

/** A labelled line of the panel's fields: the name on the left, the control on the right; stacked on a narrow window. */
const Field = ({
  label,
  htmlFor,
  children,
}: {
  readonly label: string;
  readonly htmlFor?: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div className="grid grid-cols-3 items-center gap-3 max-narrow:grid-cols-1 max-narrow:gap-1">
    {htmlFor === undefined ? (
      <span className="text-caption text-ink-muted">{label}</span>
    ) : (
      <label htmlFor={htmlFor} className="text-caption text-ink-muted">
        {label}
      </label>
    )}
    <div className="col-span-2 flex min-w-0 items-center max-narrow:col-span-1">{children}</div>
  </div>
);

/** The ancestors of an item, top first. */
const ancestorsOf = (items: readonly SnapshotItem[], item: SnapshotItem): SnapshotItem[] => {
  const chain: SnapshotItem[] = [];
  for (
    let parent = items.find((each) => each.id === item.parentId);
    parent !== undefined;
    parent = items.find((each) => each.id === parent?.parentId)
  )
    chain.unshift(parent);
  return chain;
};

/** The title, changed in place: Enter or leaving the field saves it, Escape puts it back. */
const TitleField = ({
  work,
  item,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [title, setTitle] = useState(item.title);
  useEffect(() => {
    setTitle(item.title);
  }, [item.title]);
  const problem = titleProblem(title);
  const save = (): void => {
    if (problem !== null || title.trim() === item.title) {
      if (problem !== null) setTitle(item.title);
      return;
    }
    work.change(item, { title: title.trim() }, { title: title.trim() });
  };
  return (
    <label className="block">
      <VisuallyHidden>{t('projects.items.editTitle')}</VisuallyHidden>
      <textarea
        rows={1}
        value={title}
        onChange={(event) => {
          setTitle(event.target.value.replace(/[\r\n]+/g, ' '));
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape' && title !== item.title) {
            event.stopPropagation();
            setTitle(item.title);
          }
        }}
        className="field-sizing-content w-full resize-none rounded-md bg-transparent px-1 py-1 text-title font-semibold text-ink outline-none hover:bg-surface-200 focus:bg-surface-200"
      />
    </label>
  );
};

/** The details, as text: saved by its button, not on every key. */
const Details = ({ item }: { readonly item: WorkItem }): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const id = useId();
  const [body, setBody] = useState(item.body);
  const [busy, setBusy] = useState(false);
  const tooLong = bodyProblem(body) === 'tooLong';
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-caption text-ink-muted">
        {t('projects.items.editBody')}
      </label>
      <textarea
        id={id}
        rows={4}
        value={body}
        aria-invalid={tooLong ? true : undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          setBody(event.target.value);
        }}
        className={cn(
          'field-sizing-content w-full resize-y rounded-md border-hairline bg-table-page px-3 py-2 text-body text-ink',
          tooLong ? 'border-danger' : 'border-table-border focus:border-border-strong',
        )}
      />
      <div className="flex items-center justify-between gap-2">
        <p
          id={`${id}-hint`}
          className={cn('text-caption', tooLong ? 'text-table-danger-text' : 'text-ink-muted')}
        >
          {tooLong
            ? t('projects.items.body.tooLong', { max: WORK_ITEM_BODY_MAX, count: characters(body) })
            : t('projects.items.editBodyHint', { max: format.number(WORK_ITEM_BODY_MAX) })}
        </p>
        {body !== item.body && (
          <Button
            variant="secondary"
            busy={busy}
            disabled={tooLong}
            onClick={() => {
              setBusy(true);
              api
                .updateWorkItem(workspace.id, item.id, { body })
                .then(async () => {
                  await client.invalidateQueries({
                    queryKey: [...keys.workItems(workspace.id), 'one', item.id],
                  });
                })
                .catch((failure: unknown) => {
                  show({ message: `${t('projects.items.updateFailed')} ${describe(failure)}` });
                })
                .finally(() => {
                  setBusy(false);
                });
            }}
          >
            {t('projects.panel.saveDetails')}
          </Button>
        )}
      </div>
    </div>
  );
};

/** Its sub-items, each opening in the panel, and a field to add one where a level is left. */
const Children = ({
  work,
  item,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { show } = useToast();
  const describe = useDescribeFailure();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const children = work.items.filter((each) => each.parentId === item.id);
  const canAdd =
    item.depth < WORK_ITEM_DEPTH_MAX && item.state === 'open' && work.project.archivedAt === null;
  return (
    <section aria-labelledby={`children-${item.id}`} className="flex flex-col gap-2">
      <h3 id={`children-${item.id}`} className="text-caption font-semibold text-ink-muted">
        {t('projects.panel.children')}
      </h3>
      {children.length === 0 ? (
        <p className="text-caption text-ink-muted">{t('projects.panel.noChildren')}</p>
      ) : (
        <ul className="flex flex-col rounded-lg border-hairline border-table-border">
          {children.map((child) => (
            <li
              key={child.id}
              className="flex items-center gap-2 px-2 py-1 not-first:border-t-hairline not-first:border-table-border"
            >
              <Icon name={glyphOf(work, child)} size="sm" />
              <button
                type="button"
                onClick={() => {
                  work.open(child.id);
                }}
                className={cn(
                  'min-w-0 flex-1 truncate text-left text-body hover:underline',
                  child.state === 'done' ? 'text-ink-muted line-through' : 'text-ink',
                )}
              >
                {child.title}
              </button>
              <StatusMenu work={work} item={child} tabIndex={0} />
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || titleProblem(title) !== null) return;
            setBusy(true);
            api
              .createWorkItem(workspace.id, {
                title: title.trim(),
                projectId: work.project.id,
                parentId: item.id,
              })
              .then(async (made) => {
                setTitle('');
                const row = snapshotItemOf(made);
                if (row !== null) patchSnapshot(client, workspace.id, work.project.id, row);
                await client.invalidateQueries({
                  queryKey: [...keys.workItems(workspace.id), 'overview'],
                });
              })
              .catch((failure: unknown) => {
                show({
                  message: `${t('projects.items.new.failed')} ${refusalWords(t, describe, failure, work.project, work.items, item)}`,
                });
              })
              .finally(() => {
                setBusy(false);
              });
          }}
        >
          <label className="min-w-0 flex-1">
            <VisuallyHidden>{t('projects.panel.addChild')}</VisuallyHidden>
            <input
              value={title}
              autoComplete="off"
              placeholder={t('projects.panel.addChild.placeholder')}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
              className="h-control w-full rounded-md border-hairline border-table-border bg-table-page px-2 text-body text-ink placeholder:text-ink-placeholder focus:border-border-strong max-narrow:h-touch"
            />
          </label>
          <Button
            type="submit"
            variant="secondary"
            glyph="add"
            busy={busy}
            disabled={title.trim() === ''}
          >
            {t('projects.panel.addChild')}
          </Button>
        </form>
      )}
    </section>
  );
};

/** Moves an item with no sub-items to another project in use; the answer says what it became there. */
const MoveToProject = ({
  work,
  item,
  onMoved,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly onMoved: (words: string, projectId: string, name: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useToast();
  const id = useId();
  const overview = useProjectOverview();
  const others = (overview.data?.rows ?? []).filter((row) => row.projectId !== work.project.id);
  const holds = work.items.some((each) => each.parentId === item.id);
  return (
    <Field label={t('projects.panel.moveToProject')} htmlFor={id}>
      {holds ? (
        <span className="text-caption text-ink-muted">
          {t('projects.panel.moveToProject.hasChildren')}
        </span>
      ) : (
        <Select
          id={id}
          value=""
          className="w-full"
          onChange={(event) => {
            const to = others.find((row) => row.projectId === event.target.value);
            if (to === undefined) return;
            void (async (): Promise<void> => {
              try {
                const moved = await api.updateWorkItem(workspace.id, item.id, {
                  projectId: to.projectId,
                });
                removeFromSnapshot(client, workspace.id, work.project.id, item.id);
                const there = await api.project(workspace.id, to.projectId);
                onMoved(
                  t('projects.panel.moved', {
                    project: to.name,
                    type: there.types.find((type) => type.id === moved.typeId)?.name ?? '',
                    status:
                      there.statuses.find((status) => status.id === moved.statusId)?.name ?? '',
                  }),
                  to.projectId,
                  to.name,
                );
                await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
              } catch (failure) {
                show({ message: `${t('projects.items.updateFailed')} ${describe(failure)}` });
              }
            })();
          }}
        >
          <option value="">{t('projects.panel.moveToProject.choose')}</option>
          {others.map((row) => (
            <option key={row.projectId} value={row.projectId}>
              {row.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
};

const ItemPanel = ({
  itemId,
  work,
  onClose,
}: {
  readonly itemId: string;
  readonly work: ProjectWork;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const reduced = useReducedMotion();
  const canDelete = useCanDelete();
  const { show } = useToast();
  const heading = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [moved, setMoved] = useState<{ words: string; projectId: string; name: string } | null>(
    null,
  );
  const parentId = useId();
  const assigneeId = useId();
  const row = work.items.find((each) => each.id === itemId);
  const full = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'one', itemId],
    queryFn: ({ signal }) => api.workItem(workspace.id, itemId, signal),
  });
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [itemId]);

  const close = (): void => {
    if (reduced) onClose();
    else setLeaving(true);
  };
  const parents = useMemo(
    () => (row === undefined ? [] : allowedParents(work.project, work.items, row)),
    [row, work.project, work.items],
  );
  const changer =
    row?.updatedBy == null
      ? undefined
      : work.members.find((member) => member.user.id === row.updatedBy)?.user;
  const noted = row === undefined ? undefined : work.notes.get(row.id);
  const gone = full.isError && failureKey(codeOf(full.error)) === 'failure.gone';

  let body: React.ReactNode;
  if (moved !== null) {
    body = (
      <div role="status" className="flex flex-col items-start gap-3">
        <p className="text-body text-ink">{moved.words}</p>
        <Link
          to="project"
          params={{ slug: workspace.slug, projectId: moved.projectId }}
          className="text-label text-accent-text hover:underline"
        >
          {t('projects.panel.openProject', { project: moved.name })}
        </Link>
      </div>
    );
  } else if (row === undefined) {
    body =
      gone || full.data !== undefined ? (
        <p role="status" className="text-body text-ink-muted">
          {t('projects.opened.gone')}
        </p>
      ) : (
        <LoadingStatus label={t('projects.opened.loading')} className="flex flex-col gap-2">
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      );
  } else {
    const ancestors = ancestorsOf(work.items, row);
    const type = work.project.types.find((each) => each.id === row.typeId);
    const branch = branchOf(work.items, row.id).size - 1;
    body = (
      <>
        {ancestors.length > 0 && (
          <nav aria-label={t('projects.panel.breadcrumb')}>
            <ol className="flex min-w-0 flex-wrap items-center gap-1 text-caption text-ink-muted">
              {ancestors.map((ancestor) => (
                <li key={ancestor.id} className="flex min-w-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      work.open(ancestor.id);
                    }}
                    className="truncate hover:text-ink hover:underline"
                  >
                    {ancestor.title}
                  </button>
                  <span aria-hidden="true">›</span>
                </li>
              ))}
            </ol>
          </nav>
        )}
        <TitleField work={work} item={row} />
        {noted !== undefined && (
          <p
            role={noted.refused ? 'alert' : 'status'}
            className={cn(
              'flex items-start gap-2 rounded-md px-2 py-1 text-caption',
              noted.refused ? 'bg-danger-subtle text-danger-text' : 'bg-table-group text-ink-muted',
            )}
          >
            <Icon name={noted.refused ? 'failed' : 'info'} size="sm" />
            {noted.words}
          </p>
        )}
        <div className="flex flex-col gap-3">
          <Field label={t('projects.panel.status')}>
            <StatusMenu work={work} item={row} tabIndex={0} />
          </Field>
          <Field label={t('projects.panel.type')}>
            <span className="inline-flex items-center gap-2 text-body text-ink">
              <Icon name={glyphOf(work, row)} size="sm" />
              {type?.name}
            </span>
          </Field>
          <Field label={t('projects.items.editAssignee')} htmlFor={assigneeId}>
            <Select
              id={assigneeId}
              className="w-full"
              value={row.assigneeId ?? ''}
              onChange={(event) => {
                const assignee = event.target.value === '' ? null : event.target.value;
                work.change(row, { assigneeId: assignee }, { assigneeId: assignee });
              }}
            >
              <option value="">{t('projects.items.nobody')}</option>
              {row.assigneeId !== null &&
                !work.members.some((member) => member.user.id === row.assigneeId) && (
                  <option value={row.assigneeId}>{t('projects.items.assignedFormer')}</option>
                )}
              {work.members.map((member) => (
                <option key={member.user.id} value={member.user.id}>
                  {member.user.displayName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('projects.panel.due')}>
            <div className="w-full">
              <DateField
                label={t('projects.panel.due')}
                value={row.dueOn ?? ''}
                onChange={(day) => {
                  const dueOn = day === '' ? null : day;
                  if (dueOn !== row.dueOn) work.change(row, { dueOn }, { dueOn });
                }}
              />
            </div>
          </Field>
          {row.startsOn !== null && (
            <Field label={t('projects.panel.start')}>
              <span className="text-body text-ink tabular-nums">{row.startsOn}</span>
            </Field>
          )}
          <Field label={t('projects.panel.parent')} htmlFor={parentId}>
            <Select
              id={parentId}
              className="w-full"
              value={row.parentId ?? ''}
              disabled={isContainer(work.project, row)}
              onChange={(event) => {
                const parent = event.target.value === '' ? null : event.target.value;
                work.change(row, { parentId: parent }, { parentId: parent });
              }}
            >
              <option value="">{t('projects.panel.parent.none')}</option>
              {parents.map((parent) => (
                <option key={parent.id} value={parent.id}>
                  {`${'· '.repeat(parent.depth - 1)}${parent.title}`}
                </option>
              ))}
            </Select>
          </Field>
          <MoveToProject
            work={work}
            item={row}
            onMoved={(words, projectId, name) => {
              setMoved({ words, projectId, name });
            }}
          />
        </div>
        {full.data !== undefined ? (
          <Details key={full.data.updatedAt} item={full.data} />
        ) : full.isError && !gone ? (
          <p className="text-caption text-table-danger-text">{describe(full.error)}</p>
        ) : (
          <Skeleton />
        )}
        <Children work={work} item={row} />
        <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted">
          <span className="flex items-center gap-2">
            {changer !== undefined &&
              t('projects.panel.lastChanged', { name: changer.displayName })}
          </span>
          {full.data !== undefined && canDelete(full.data) && (
            <Button
              variant="dangerQuiet"
              glyph="delete"
              onClick={() => {
                setAsking(true);
              }}
            >
              {t('projects.items.delete')}
            </Button>
          )}
        </div>
        <Suspense fallback={<Skeleton />}>
          <ItemComments itemId={row.id} members={work.members} />
        </Suspense>
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={t('projects.items.deleteTitle')}
          description={
            branch === 0
              ? t('projects.items.deleteBody', { title: row.title })
              : t('projects.panel.deleteBranch', { title: row.title, count: branch })
          }
          confirmLabel={t('projects.items.delete')}
          confirmGlyph="delete"
          onConfirm={() => {
            const ids = [...branchOf(work.items, row.id)];
            void api
              .deleteWorkItem(workspace.id, row.id)
              .then(async () => {
                for (const id of ids) removeFromSnapshot(client, workspace.id, work.project.id, id);
                onClose();
                await client.invalidateQueries({
                  queryKey: [...keys.workItems(workspace.id), 'overview'],
                });
              })
              .catch((failure: unknown) => {
                show({ message: `${t('projects.items.deleteFailed')} ${describe(failure)}` });
              });
          }}
        />
      </>
    );
  }

  return (
    <aside
      aria-labelledby={`panel-${itemId}`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing)
          return;
        event.preventDefault();
        close();
      }}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) onClose();
      }}
      className={cn(
        'flex w-thread shrink-0 flex-col border-l-hairline border-table-border bg-table-surface max-narrow:absolute max-narrow:inset-0 max-narrow:z-sticky max-narrow:w-full max-narrow:border-transparent',
        movementClass(leaving ? 'panel-out' : 'panel-in', reduced),
      )}
    >
      <div className="flex h-header shrink-0 items-center gap-2 border-b-hairline border-table-border px-3">
        <span className="narrow:hidden">
          <IconButton label={t('projects.panel.back')} glyph="back" onClick={close} />
        </span>
        <div
          ref={heading}
          id={`panel-${itemId}`}
          tabIndex={-1}
          className="flex min-w-0 flex-1 items-center gap-2 text-label text-ink-muted outline-none"
        >
          <Icon name={row === undefined ? 'item-item' : glyphOf(work, row)} size="sm" />
          <span className="truncate">{row?.title ?? t('projects.panel.label')}</span>
        </div>
        {row !== undefined && <FollowButton itemId={row.id} />}
        <span className="max-narrow:hidden">
          <IconButton label={t('projects.panel.close')} glyph="close" onClick={close} />
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4 max-narrow:px-4">
        {body}
      </div>
    </aside>
  );
};

export default ItemPanel;
