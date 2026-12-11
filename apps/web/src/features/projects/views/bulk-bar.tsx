/**
 * The List's bar for the chosen items (`tree-view.tsx`, design §6.34): how many, their status, their assignee, their priority
 * (addendum Q1), their due date, where they go, deleting them, letting them go. Each change is one per item, paced to the server's writes (`bulk-changes.ts`),
 * said once with one Undo; what is refused is listed with its reason, the rest kept. Escape lets the chosen rows go.
 *
 * - **A branch moves whole** (r3 M7): a sub-item chosen with the item above it goes with it, not on its own; a move's Undo puts
 *   each back in its place among its siblings, one after another (r3 M8).
 * - **Delete is offered as the item menu offers it** (r3 M16): only where every chosen item is the person's to delete, a stage
 *   only to its lead or an admin.
 * - **The toasts stand above the bar** while it is shown (r3 M2), so what a change says never covers the next control.
 */
import { Fragment, useMemo, useState } from 'react';
import type { ProjectStatus, SnapshotItem, WorkItemPriority } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Face } from '../parts/face';
import {
  DOT_TEXT,
  PRIORITIES_MOST_FIRST,
  PriorityGlyph,
  hueOfTone,
  priorityKey,
  priorityOfKey,
} from '../parts/pill';
import { StatusGlyph } from '../../../ui/status-glyph';
import { useSession } from '../../session/session';
import { shortDay } from '../health-words';
import { useCanDelete } from '../item-change';
import { assignableMembers } from '../parts/person-picker';
import { PlacePicker } from '../parts/place-picker';
import { BulkDuePicker } from '../parts/bulk-due-picker';
import { BAR_ACTION, OPEN_PRESSED, SelectionBar } from '../parts/selection-bar';
import { WorkButton } from '../parts/work-button';
import { WorkMenu, WorkMenuChoice, WorkMenuLabel, WorkMenuSeparator } from '../parts/work-menu';
import {
  allowedParents,
  branchOf,
  isContainer,
  noContainerWords,
  placesInPlanOrder,
  stageType,
  statusOfKey,
  type Place,
} from '../project-work';
import { outermostChosen, useBulkChange, type BulkBack, type BulkStep } from './bulk-changes';
import { inManualOrder, placeAfter, siblingBefore } from './manual-order';
import type { ProjectWork, WorkActions } from './project-views';

/** Nothing is chosen in the Move picker: the chosen items may sit in many places. */
const NOWHERE = '';

export const BulkBar = ({
  work,
  actions,
  selected,
  onClear,
  onDelete,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly selected: ReadonlySet<string>;
  readonly onClear: () => void;
  readonly onDelete: () => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { user } = useSession();
  const all = work.allItems ?? work.items;
  const items = all.filter((item) => selected.has(item.id));
  const bulk = useBulkChange(work, actions);
  const canDelete = useCanDelete();
  // As the item menu offers it: every chosen item the person's to delete, and a stage only to its lead or an admin.
  const mayDelete = items.every(
    (item) => canDelete(item) && (work.rights.containers || !isContainer(work.project, item)),
  );
  const [statusOpen, setStatusOpen] = useState(false);
  const setStatus = (status: ProjectStatus): void => {
    void bulk(
      items,
      (item): BulkStep =>
        item.statusId === status.id
          ? { kind: 'skip' }
          : {
              kind: 'change',
              shown: { statusId: status.id, state: status.category },
              request: { status: status.id },
              back: {
                shown: { statusId: item.statusId, state: item.state },
                request: { status: item.statusId },
              },
            },
      (count) => t('projects.bulk.moved', { count, status: status.name }),
    );
  };
  const setDue = (day: string | null): void => {
    void bulk(
      items,
      (item): BulkStep =>
        item.dueOn === day
          ? { kind: 'skip' }
          : day !== null && item.startsOn !== null && day < item.startsOn
            ? { kind: 'refuse', reason: t('projects.bulk.startsAfter') }
            : {
                kind: 'change',
                shown: { dueOn: day },
                request: { dueOn: day },
                back: { shown: { dueOn: item.dueOn }, request: { dueOn: item.dueOn } },
              },
      (count) =>
        day === null
          ? t('projects.bulk.undated', { count })
          : t('projects.bulk.dated', { count, date: shortDay(locale, day) }),
    );
  };
  const [priorityOpen, setPriorityOpen] = useState(false);
  const setPriority = (priority: WorkItemPriority): void => {
    void bulk(
      items,
      (item): BulkStep =>
        item.priority === priority
          ? { kind: 'skip' }
          : {
              kind: 'change',
              shown: { priority },
              request: { priority },
              back: { shown: { priority: item.priority }, request: { priority: item.priority } },
            },
      (count) =>
        priority === 'none'
          ? t('projects.bulk.unprioritized', { count })
          : t('projects.bulk.prioritized', {
              count,
              priority: t(`projects.priority.${priority}`),
            }),
    );
  };
  const staged = stageType(work.project) !== undefined;
  const outLabel = staged
    ? noContainerWords(t, locale, stageType(work.project))
    : t('projects.panel.parent.none');
  const [placing, setPlacing] = useState(false);
  // Every place some chosen item may go, in the plan's order; each item is held to its own rules when it is moved.
  const places = useMemo((): readonly Place[] => {
    if (!placing) return [];
    const may = new Map<string, SnapshotItem>();
    for (const item of all.filter((each) => selected.has(each.id)))
      for (const parent of allowedParents(work.project, all, item)) may.set(parent.id, parent);
    return placesInPlanOrder(work.project, all, [...may.values()]);
  }, [placing, all, selected, work.project]);
  const moveUnder = (parentId: string | null): void => {
    const parent = parentId === null ? null : (all.find((each) => each.id === parentId) ?? null);
    const placeWords = parent === null ? outLabel : parent.title;
    // A stage stays where it is, so what is under a chosen stage moves on its own; under a chosen item, it goes with that item.
    const branchHeads = new Set(
      items.filter((item) => !isContainer(work.project, item)).map((item) => item.id),
    );
    const heads = new Set(outermostChosen(all, branchHeads).map((item) => item.id));
    const moved = inManualOrder(
      items.filter((item) => heads.has(item.id) || isContainer(work.project, item)),
    );
    void bulk(
      moved,
      (item): BulkStep => {
        if (item.parentId === parentId) return { kind: 'skip' };
        if (isContainer(work.project, item))
          return { kind: 'refuse', reason: t('projects.bulk.stageStays') };
        if (parent !== null && !allowedParents(work.project, all, item).includes(parent))
          return {
            kind: 'refuse',
            reason: branchOf(all, item.id).has(parent.id)
              ? t('projects.bulk.underItself')
              : parent.state === 'done'
                ? t('projects.bulk.placeDone')
                : t('projects.bulk.tooDeep'),
          };
        const was = item.parentId;
        const before = siblingBefore(all, item);
        return {
          kind: 'change',
          shown: { parentId },
          request: { parentId },
          // Back after the sibling it followed. One moved with it is put back first, as Undo goes in this order, and is followed
          // at once (the items shown may not have it back yet); one that could not be put back is not asked for, which the
          // server would refuse, and the place is worked out from the items as they are.
          back: (itemsNow, putBack): BulkBack => {
            const place =
              before !== null && putBack.has(before)
                ? { after: before, rank: null }
                : placeAfter(itemsNow, item.id, was, before);
            return {
              shown: { parentId: was, ...(place.rank === null ? {} : { rank: place.rank }) },
              request: {
                parentId: was,
                ...(place.after === undefined ? {} : { after: place.after }),
              },
            };
          },
        };
      },
      (count) => t('projects.bulk.movedUnder', { count, place: placeWords }),
      { undoInOrder: true },
    ).then(() => {
      if (parentId !== null) actions.revealItem?.current?.(moved[0]?.id ?? parentId);
    });
  };
  return (
    <SelectionBar count={selected.size} label={t('projects.list.bulk')} onClear={onClear}>
      <WorkMenu
        side="top"
        open={statusOpen}
        onOpenChange={setStatusOpen}
        label={t('projects.work.status')}
        onKeyDown={(event) => {
          // A status's number chooses it, as the menu shows beside each and as a row's menu does.
          const status = statusOfKey(work.project.statuses, event.key);
          if (status === undefined) return;
          event.preventDefault();
          setStatus(status);
          setStatusOpen(false);
        }}
        trigger={
          <WorkButton
            tier="ghost"
            glyph="task"
            phone="touch"
            className={cn(OPEN_PRESSED, BAR_ACTION)}
          >
            {t('projects.list.column.status')}
          </WorkButton>
        }
      >
        <WorkMenuLabel>{t('projects.work.status')}</WorkMenuLabel>
        {work.project.statuses.map((status, at) => (
          <WorkMenuChoice
            key={status.id}
            checked={items.every((item) => item.statusId === status.id)}
            shortcut={String(at + 1)}
            mark={
              <span className={DOT_TEXT[hueOfTone(status.tone)]}>
                <StatusGlyph shape={status.glyph} size="sm" />
              </span>
            }
            onSelect={() => {
              setStatus(status);
            }}
          >
            {status.name}
          </WorkMenuChoice>
        ))}
      </WorkMenu>
      <WorkMenu
        side="top"
        label={t('projects.list.column.assignee')}
        trigger={
          <WorkButton
            tier="ghost"
            glyph="user"
            phone="touch"
            className={cn(OPEN_PRESSED, BAR_ACTION)}
          >
            {t('projects.list.column.assignee')}
          </WorkButton>
        }
      >
        {/* The people an item may be given to, as every picker lists them: the person first, then by name (r5 Coord 4). */}
        {assignableMembers(work.members, user.id).map((member) => (
          <WorkMenuChoice
            key={member.user.id}
            checked={items.every((item) => item.assigneeId === member.user.id)}
            mark={<Face name={member.user.displayName} username={member.user.username} size="xs" />}
            onSelect={() => {
              void bulk(
                items,
                (item): BulkStep =>
                  item.assigneeId === member.user.id
                    ? { kind: 'skip' }
                    : {
                        kind: 'change',
                        shown: { assigneeId: member.user.id },
                        request: { assigneeId: member.user.id },
                        back: {
                          shown: { assigneeId: item.assigneeId },
                          request: { assigneeId: item.assigneeId },
                        },
                      },
                (count) => t('projects.bulk.assigned', { count, name: member.user.displayName }),
              );
            }}
          >
            {member.user.displayName}
          </WorkMenuChoice>
        ))}
      </WorkMenu>
      <WorkMenu
        side="top"
        open={priorityOpen}
        onOpenChange={setPriorityOpen}
        label={t('projects.list.column.priority')}
        onKeyDown={(event) => {
          // A priority's key chooses it, as the menu shows beside each: 1 urgent to 4 low, 0 none.
          const priority = priorityOfKey(event.key);
          if (priority === undefined) return;
          event.preventDefault();
          setPriority(priority);
          setPriorityOpen(false);
        }}
        trigger={
          // Folds away on a phone with Due date and Move (addendum Q1).
          <WorkButton tier="ghost" glyph="signal" className={cn(OPEN_PRESSED, 'max-phone:hidden')}>
            {t('projects.list.column.priority')}
          </WorkButton>
        }
      >
        {PRIORITIES_MOST_FIRST.map((priority) => (
          <Fragment key={priority}>
            {priority === 'none' ? <WorkMenuSeparator /> : null}
            <WorkMenuChoice
              checked={items.every((item) => item.priority === priority)}
              shortcut={priorityKey(priority)}
              mark={
                <span className="inline-grid w-4 shrink-0 place-items-center">
                  <PriorityGlyph priority={priority} />
                </span>
              }
              onSelect={() => {
                setPriority(priority);
              }}
            >
              {t(`projects.priority.${priority}`)}
            </WorkMenuChoice>
          </Fragment>
        ))}
      </WorkMenu>
      <BulkDuePicker onDue={setDue} className="max-phone:hidden" />
      {work.noProject === undefined ? (
        <PlacePicker
          label={t('projects.bulk.move')}
          projectKey={work.project.key}
          places={places}
          outLabel={outLabel}
          value={NOWHERE}
          onOpenChange={setPlacing}
          onChange={moveUnder}
          trigger={
            <WorkButton
              tier="ghost"
              glyph="arrow-right"
              className={cn(OPEN_PRESSED, 'max-phone:hidden')}
            >
              {t('projects.bulk.move')}
            </WorkButton>
          }
        />
      ) : null}
      {mayDelete ? (
        <WorkButton tier="quiet" glyph="trash" onClick={onDelete} className="max-phone:hidden">
          {t('projects.list.delete')}
        </WorkButton>
      ) : null}
    </SelectionBar>
  );
};
