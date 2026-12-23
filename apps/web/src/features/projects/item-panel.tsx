/**
 * An item, in the project's right panel (design §6.10; approved design, 2026-11-30): 540px over the work area, no dimming
 * behind it, sliding in from the window's edge; full width on a phone. Its head says where it is (stage › parent › its key),
 * Follow, Copy link, More and Close; then its title, its properties (status, assignee, due, start, estimate, priority,
 * stage), its description, its sub-items with how many are done, and its activity: its making and its comments.
 *
 * - **Every edit is shown at once** (`optimistic-change.ts`), and a refusal is said here with the reason.
 * - **Somebody else's change is said**: when an answer shows another person changed a field while this panel showed an older
 *   value, the field says "Changed by …" and a toast offers **Use mine**, which sends back the value that was shown.
 * - **On a phone it is a dialog**: it covers the page, so Tab goes round inside it until it closes (r2 M3).
 * - **Escape closes it**, focus going back to the item's row or card; in a comment that holds words, the first Escape leaves
 *   the field for the panel's heading, and the words are kept for the item until they are sent (r2 M2).
 *
 * A chunk of its own: the project screen asks for it the first time an item is opened.
 */
import { Suspense, lazy, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { itemKeyOf, type WorkItemPriority } from '@purlay/types';
import { codeOf, failureKey } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { useReducedMotion } from '../../ui/reduced-motion';
import { Skeleton } from '../../ui/skeleton';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { NarrowPortContext, usePhone } from '../shell/narrow';
import { useWorkspace } from '../shell/workspace';
import { placeKey, valueField } from './fields/field-values';
import { fieldColumnOf } from './fields/field-text';
import { ItemFieldsInvite, ItemFieldsSection } from './fields/item-fields-section';
import { valueSave } from './views/cell-saves';
import { FollowButton } from './follow-button';
import { ItemDeleteDialog } from './item-delete-dialog';
import { MovedAway, useMoveToProject } from './item-move-to-project';
import { focusAfterClosing, typingInList } from './panel-focus';
import { useItemEdits } from './use-item-edits';
import { useItemPlaces } from './use-item-places';
import { usePanelRefusal } from './use-panel-refusal';
import { useProjectOverview } from './overview-query';
import { DOT_TEXT, PILL_HOVER, PRIORITIES_MOST_FIRST, PriorityMark, pillLook } from './parts/pill';
import { StatusGlyph } from '../../ui/status-glyph';
import { Face } from './parts/face';
import { BAND_PRESS, WorkIconButton } from './parts/work-button';
import { WorkGlyph } from './parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuSub,
} from './parts/work-menu';
import { daysFrom } from './health-words';
import { ancestorsOf, isContainer, statusOfKey, useUnlinkRights } from './project-work';
import { PlacePicker } from './parts/place-picker';
import {
  knownPeople,
  useCanEditProjects,
  useDescribeWorkFailure,
  useProjectsApi,
} from './projects-api';
import { PersonPicker } from './parts/person-picker';
import { STATUS_PILL } from './views/done-moment';
import type { ListDrag } from './views/manual-order';
import type { PanelAsk, ProjectWork, WorkActions } from './views/project-views';
import { RefusalActions } from './views/row-parts';
import { ItemLinks } from './item-links';
import { ItemMentions } from './item-mentions';
import { BlockedChip, BlocksChip } from './parts/blocked-chip';
import { ItemMenu, ItemMenuOpener, useCopyItemLink } from './parts/item-menu';
import { tabRound } from './parts/phone-cycle';
import { typingAt } from './keys';
import { useMoveUnder } from './item-moves';
import { usePanelActions } from './palette-places';
import { useStatusMove } from './status-moves';
import { Description } from './item-description';
import {
  DescriptionWaiting,
  PANEL_BODY,
  PANEL_FRAME,
  PANEL_HEAD,
  PanelBodyWaiting,
} from './parts/panel-waiting';
import { DayField, EstimateField, Prop, TitleField, propButtonClasses } from './item-fields';
import { timeWords } from './estimate';
import { SubItems, statusLook } from './item-sub-items';
import { useCloseOnEmptySpace } from './panel-outside';
import { useSingleKeys } from '../shortcuts/single-keys-context';

const ItemComments = lazy(() => import('./item-comments'));
const ItemIdea = lazy(() => import('./ideas/item-idea'));

/**
 * More's Move under…, offered where the item may go under another item. A component of its own so the places are asked for
 * only when the menu draws its entries, not every time the panel draws.
 */
const MoveUnderOpener = ({
  anywhere,
  onOpen,
}: {
  readonly anywhere: () => boolean;
  readonly onOpen: () => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (!anywhere()) return null;
  return (
    <ItemMenuOpener glyph="sub" onOpen={onOpen}>
      {t('projects.panel.moveUnder')}
    </ItemMenuOpener>
  );
};

const ItemPanel = ({
  itemId,
  work,
  actions,
  onClose,
  order,
  ask = null,
  slideIn = true,
}: {
  readonly itemId: string;
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly onClose: () => void;
  /** Whether the view shows the manual order the menu's Move up and Move down change (`listDrag`, G9.6 W2). */
  readonly order: ListDrag;
  /** What the panel was asked to open on (the item menu's Change due date, Add sub-item), and when: each ask opens it once. */
  readonly ask?: { readonly what: PanelAsk; readonly at: number } | null;
  /** Slides in as it opens; `false` for one that came with the address, its waiting shape already in its place. */
  readonly slideIn?: boolean;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  // J and K are single keys: their caps go with them while they are off (D-453).
  const { shown } = useSingleKeys();
  const { workspace, access } = useWorkspace();
  const api = useProjectsApi();
  const describe = useDescribeWorkFailure();
  const reduced = useReducedMotion();
  const phone = usePhone(useContext(NarrowPortContext));
  // A guest, or anyone in an archived project, sees the item without what would change it (the server refuses a guest).
  const canEdit = useCanEditProjects() && work.project.archivedAt === null;
  const { user } = useSession();
  const heading = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  // Its neighbours in the view's order, read once the view has drawn (it sets the step), and again as the items change.
  const [{ previousId, nextId }, setNeighbours] = useState<{
    readonly previousId: string | null;
    readonly nextId: string | null;
  }>({ previousId: null, nextId: null });
  useEffect(() => {
    const step = actions.stepItem?.current;
    setNeighbours({
      previousId: step?.(itemId, -1) ?? null,
      nextId: step?.(itemId, 1) ?? null,
    });
  }, [actions.stepItem, itemId, work.items]);
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const refusal = usePanelRefusal();
  const row = work.items.find((each) => each.id === itemId);
  const full = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'one', itemId],
    queryFn: ({ signal }) => api.workItem(workspace.id, itemId, signal),
  });
  const overview = useProjectOverview();
  const unlink = useUnlinkRights();
  // Everyone the panel may name: the members, and the people the project's answer tells, whom a guest's members list lacks.
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? [],
    [work.members, work.project.people],
  );
  const edits = useItemEdits({ itemId, row, work, people, unlink, refusal });
  const { begin, end, change, changedBy } = edits;
  useEffect(() => {
    // A List field holds it when the panel's code came after the person went on to type there: a cell's field a double-click's
    // second press opened (#2014), or the add line opened right after the click (#2039). Taken, the field would save the words
    // typed so far and the rest would fall to the panel's keys.
    if (!typingInList()) heading.current?.focus({ preventScroll: true });
    edits.forgetConflict();
    refusal.unsay();
  }, [itemId]);

  const closeTo = (candidates: readonly string[]): void => {
    onClose();
    void focusAfterClosing(actions.focusItem, candidates);
  };
  /** Its ancestors, nearest first: where focus goes when its own row is folded away. */
  const upward = (): readonly string[] =>
    row === undefined
      ? []
      : ancestorsOf(work.items, row)
          .map((each) => each.id)
          .reverse();
  const finish = (): void => {
    closeTo(upward());
  };
  const close = (): void => {
    if (reduced) finish();
    else setLeaving(true);
  };
  // Beside the page, a click on the view's empty space closes it; on a phone it covers the page and has no outside.
  useCloseOnEmptySpace(panel, !phone, close);
  const places = useItemPlaces(work, row);
  // The status menu is closed by a number key as by a press: its edit is over when it is shut, whichever way.
  useEffect(() => {
    if (!statusOpen) end('statusId');
  }, [statusOpen]);

  const { moved, moveTo } = useMoveToProject(work, row);

  const gone = full.isError && failureKey(codeOf(full.error)) === 'failure.gone';
  const ancestors = row === undefined ? [] : ancestorsOf(work.items, row);
  // The stage is the top of its branch when that is a stage; a stage itself has none above it, and a task in no stage none.
  const top = ancestors[0];
  const stage = top !== undefined && isContainer(work.project, top) ? top : undefined;
  const parent = ancestors.length > 1 ? ancestors.at(-1) : undefined;
  const key = row === undefined ? '' : itemKeyOf(work.project.key, row.number);

  let body: React.ReactNode;
  if (moved !== null) {
    body = <MovedAway moved={moved} />;
  } else if (row === undefined) {
    body =
      gone || full.data !== undefined ? (
        <p role="status" className="m-0 text-row text-ink-tertiary">
          {t('projects.opened.gone')}
        </p>
      ) : (
        <PanelBodyWaiting readOnly={!canEdit} />
      );
  } else {
    const look = statusLook(work, row.statusId);
    const assignee = people.find((person) => person.id === row.assigneeId);
    const overdue =
      row.state !== 'done' && row.dueOn !== null && row.dueOn < work.today
        ? daysFrom(row.dueOn, work.today)
        : 0;
    const children = work.items.filter((each) => each.parentId === row.id);
    const childEstimates = children.flatMap((child) =>
      child.estimateMinutes === null ? [] : [child.estimateMinutes],
    );
    const statuses = work.project.statuses;
    const choose = (statusId: string): void => {
      const chosen = statuses.find((each) => each.id === statusId);
      if (chosen === undefined || chosen.id === row.statusId) return;
      moveStatus(row, chosen);
    };
    const priority = row.priority;
    const assigneeWords =
      assignee === undefined ? (
        <span className="text-ink-tertiary">
          {row.assigneeId === null
            ? t('projects.items.nobody')
            : t('projects.items.assignedFormer')}
        </span>
      ) : (
        <>
          <Face name={assignee.displayName} username={assignee.username} size="sm" />
          {assignee.displayName}
        </>
      );
    body = (
      <>
        {canEdit ? (
          <TitleField
            item={row}
            onBegin={() => {
              begin('title');
            }}
            onEnd={() => {
              end('title');
            }}
            onChange={(title) => {
              change(row, { title }, { title });
            }}
          />
        ) : (
          <p className="m-0 text-panel-title text-ink">{row.title}</p>
        )}
        {changedBy('title')}
        {refusal.words !== null && (
          <p
            role="alert"
            className="mt-2 flex items-start gap-2 rounded-row bg-pill-red-bg px-3 py-2 text-note text-pill-red-ink"
          >
            <WorkGlyph name="lock" className="mt-hair" />
            <span className="min-w-0 flex-1">{refusal.words}</span>
            {refusal.blocked === null ? null : (
              <RefusalActions itemId={row.id} refusal={refusal.blocked} actions={actions} />
            )}
          </p>
        )}
        <dl className="mt-4 mb-0 flex flex-col gap-0-5 text-control">
          <Prop glyph="task" label={t('projects.panel.status')}>
            {canEdit ? (
              <WorkMenu
                label={t('projects.panel.status')}
                open={statusOpen}
                onOpenChange={(open) => {
                  if (open) begin('statusId');
                  setStatusOpen(open);
                }}
                // On the menu itself, so a number key reaches it however it was opened: a click focuses the menu, not
                // a choice.
                onKeyDown={(event) => {
                  const chosen = statusOfKey(statuses, event.key);
                  if (chosen !== undefined) {
                    event.preventDefault();
                    choose(chosen.id);
                    setStatusOpen(false);
                  }
                }}
                trigger={
                  <button
                    type="button"
                    data-status-pill={look.shape}
                    aria-label={t('projects.work.statusOf', {
                      title: row.title,
                      status: look.name,
                    })}
                    className={cn(
                      pillLook(look.hue, 'md'),
                      PILL_HOVER,
                      // 24 drawn, pressed over a control's 32 round it, a finger's 44 on a phone.
                      BAND_PRESS,
                      'after:inset-x-0',
                    )}
                  >
                    <StatusGlyph shape={look.shape} />
                    {look.name}
                  </button>
                }
              >
                <>
                  <WorkMenuLabel>{t('projects.panel.status')}</WorkMenuLabel>
                  {statuses.map((each, at) => {
                    const shape = statusLook(work, each.id);
                    return (
                      <WorkMenuChoice
                        key={each.id}
                        checked={each.id === row.statusId}
                        {...(at < 9 ? { shortcut: String(at + 1) } : {})}
                        mark={
                          <span className={DOT_TEXT[shape.hue]}>
                            <StatusGlyph shape={shape.shape} size="sm" />
                          </span>
                        }
                        onSelect={() => {
                          choose(each.id);
                        }}
                      >
                        {each.name}
                      </WorkMenuChoice>
                    );
                  })}
                </>
              </WorkMenu>
            ) : (
              <span className={pillLook(look.hue, 'md')}>
                <StatusGlyph shape={look.shape} />
                {look.name}
              </span>
            )}
            {/* What it waits on, beside its status (G2 design §3.2); the Dependencies below name them. */}
            {(work.blockedBy.get(row.id)?.count ?? 0) > 0 ? (
              <BlockedChip
                itemId={row.id}
                count={work.blockedBy.get(row.id)?.count ?? 0}
                className="ml-2"
              />
            ) : null}
            {(work.blocks.get(row.id) ?? 0) > 0 ? (
              <BlocksChip count={work.blocks.get(row.id) ?? 0} className="ml-2" />
            ) : null}
            {changedBy('statusId')}
          </Prop>
          <Prop glyph="user" label={t('projects.panel.assignee')}>
            {canEdit ? (
              <PersonPicker
                label={t('projects.panel.assignee')}
                members={work.members}
                meId={user.id}
                leadId={work.project.leadId}
                value={row.assigneeId}
                people={people}
                onOpen={() => {
                  begin('assigneeId');
                }}
                onClose={() => {
                  end('assigneeId');
                }}
                onChange={(assigneeId) => {
                  if (assigneeId !== row.assigneeId) change(row, { assigneeId }, { assigneeId });
                }}
                trigger={
                  <button type="button" className={propButtonClasses}>
                    {assigneeWords}
                  </button>
                }
              />
            ) : (
              <span className="inline-flex items-center gap-2">{assigneeWords}</span>
            )}
            {changedBy('assigneeId')}
          </Prop>
          <Prop glyph="calendar" label={t('projects.panel.due')}>
            <DayField
              label={t('projects.panel.due')}
              day={row.dueOn}
              today={work.today}
              min={row.startsOn ?? undefined}
              range={{ from: row.startsOn, to: row.dueOn }}
              refusal={t('projects.panel.startAfterDue')}
              {...(ask?.what === 'due' ? { asked: ask.at } : {})}
              readOnly={!canEdit}
              late={overdue > 0}
              after={
                overdue > 0 ? (
                  <span className="font-normal text-ink-tertiary">
                    {t('projects.panel.overdueDays', { count: overdue })}
                  </span>
                ) : null
              }
              onBegin={() => {
                begin('dueOn');
              }}
              onEnd={() => {
                end('dueOn');
              }}
              onChange={(dueOn) => {
                if (dueOn !== null && row.startsOn !== null && dueOn < row.startsOn) {
                  refusal.say(t('projects.panel.startAfterDue'));
                  return;
                }
                change(row, { dueOn }, { dueOn });
              }}
            />
            {changedBy('dueOn')}
          </Prop>
          <Prop glyph="calendar" label={t('projects.panel.start')}>
            <DayField
              label={t('projects.panel.start')}
              day={row.startsOn}
              today={work.today}
              max={row.dueOn ?? undefined}
              range={{ from: row.startsOn, to: row.dueOn }}
              refusal={t('projects.panel.startAfterDue')}
              readOnly={!canEdit}
              late={false}
              after={null}
              onBegin={() => {
                begin('startsOn');
              }}
              onEnd={() => {
                end('startsOn');
              }}
              onChange={(startsOn) => {
                if (startsOn !== null && row.dueOn !== null && startsOn > row.dueOn) {
                  refusal.say(t('projects.panel.startAfterDue'));
                  return;
                }
                change(row, { startsOn }, { startsOn });
              }}
            />
            {changedBy('startsOn')}
          </Prop>
          <Prop glyph="clock" label={t('projects.panel.estimate')}>
            <EstimateField
              minutes={row.estimateMinutes}
              readOnly={!canEdit}
              after={
                childEstimates.length > 0 ? (
                  <span className="text-ink-tertiary">
                    {t('projects.panel.subItemsAdd', {
                      time: timeWords(
                        t,
                        childEstimates.reduce((sum, each) => sum + each, 0),
                      ),
                    })}
                  </span>
                ) : null
              }
              onBegin={() => {
                begin('estimateMinutes');
              }}
              onEnd={() => {
                end('estimateMinutes');
              }}
              onChange={(estimateMinutes) => {
                change(row, { estimateMinutes }, { estimateMinutes });
              }}
            />
            {changedBy('estimateMinutes')}
          </Prop>
          <Prop glyph="signal" label={t('projects.panel.priority')}>
            {canEdit ? (
              <WorkMenu
                label={t('projects.panel.priority')}
                onOpenChange={(open) => {
                  if (open) begin('priority');
                  else end('priority');
                }}
                trigger={
                  <button type="button" className={propButtonClasses}>
                    <PriorityMark priority={priority} label={t(`projects.priority.${priority}`)} />
                    {priority === 'none' && (
                      <VisuallyHidden>{t('projects.priority.none')}</VisuallyHidden>
                    )}
                  </button>
                }
              >
                {PRIORITIES_MOST_FIRST.map((each: WorkItemPriority) => (
                  <WorkMenuChoice
                    key={each}
                    checked={priority === each}
                    onSelect={() => {
                      if (each !== priority) change(row, { priority: each }, { priority: each });
                    }}
                  >
                    {t(`projects.priority.${each}`)}
                  </WorkMenuChoice>
                ))}
              </WorkMenu>
            ) : (
              <span className="inline-flex items-center">
                <PriorityMark priority={priority} label={t(`projects.priority.${priority}`)} />
                {priority === 'none' && (
                  <VisuallyHidden>{t('projects.priority.none')}</VisuallyHidden>
                )}
              </span>
            )}
            {changedBy('priority')}
          </Prop>
          <Prop glyph="flag" label={t('projects.panel.stage')}>
            {canEdit &&
            places.staged &&
            !isContainer(work.project, row) &&
            ancestors.length <= 1 ? (
              <PlacePicker
                label={t('projects.panel.stage')}
                projectKey={work.project.key}
                places={places.listed.filter((place) => place.stage)}
                onOpenChange={(open) => {
                  if (open) {
                    places.ask();
                    begin('parentId');
                  } else end('parentId');
                }}
                outLabel={places.outLabel}
                value={stage?.id ?? null}
                onChange={(parentId) => {
                  if (parentId === row.parentId) return;
                  moveUnder(row, parentId === null ? null : (places.placeById(parentId) ?? null));
                }}
                trigger={
                  <button
                    type="button"
                    aria-label={`${t('projects.panel.stage')}: ${stage?.title ?? t('projects.place.noneShort')}`}
                    className={propButtonClasses}
                  >
                    {stage === undefined ? (
                      <span className="text-ink-tertiary">—</span>
                    ) : (
                      <span className="inline-flex h-pill items-center rounded-pill bg-surface-well pr-2-25 pl-2 text-pill whitespace-nowrap text-ink-secondary">
                        {stage.title}
                      </span>
                    )}
                  </button>
                }
              />
            ) : stage === undefined ? (
              <span className="text-ink-tertiary">—</span>
            ) : (
              <span className="inline-flex h-pill items-center rounded-pill bg-surface-well pr-2-25 pl-2 text-pill whitespace-nowrap text-ink-secondary">
                {stage.title}
              </span>
            )}
          </Prop>
          {/* The idea it came from (#2192): a guest never sees Fikirler, so is not asked. */}
          {access.kind === 'guest' ? null : (
            <Suspense fallback={null}>
              <ItemIdea itemId={row.id} />
            </Suspense>
          )}
        </dl>
        <ItemFieldsSection
          item={row}
          itemKey={key}
          fields={work.fields}
          canEdit={canEdit}
          members={work.members}
          people={people}
          me={user.id}
          leadId={work.project.leadId}
          today={work.today}
          onBegin={(_field, place) => {
            begin(valueField(placeKey(place)));
          }}
          onEnd={(_field, place) => {
            end(valueField(placeKey(place)));
          }}
          onChange={(field, value) => {
            const save = valueSave(
              t,
              locale,
              row,
              { column: fieldColumnOf(field), value },
              work.fields,
              people,
            );
            if (save !== null) change(row, save.shown, save.sent);
          }}
          after={(_field, place) => changedBy(valueField(placeKey(place)))}
        />
        {full.data !== undefined ? (
          <Description
            // One field for the item while the panel shows it: the person's own saves and the reads after them flow into it
            // rather than making it again, which dropped what was typed while a save was out (audit F3).
            key={full.data.id}
            item={full.data}
            people={people}
            readOnly={!canEdit}
            onEscape={close}
          />
        ) : full.isError && !gone ? (
          <p className="mt-8 text-meta text-pill-red-ink">{describe(full.error)}</p>
        ) : (
          <DescriptionWaiting readOnly={!canEdit} />
        )}
        <ItemFieldsInvite fields={work.fields} />
        <SubItems
          work={work}
          item={row}
          people={people}
          canEdit={canEdit}
          onOpen={actions.open}
          {...(ask?.what === 'sub-item' ? { asked: ask.at } : {})}
        />
        <ItemLinks work={work} item={row} canEdit={canEdit} actions={actions} />
        <ItemMentions itemId={row.id} itemKey={key === '' ? null : key} people={people} />
        <section aria-labelledby={`activity-${row.id}`} className="mt-8">
          <div className="mb-3 flex items-center gap-2">
            <h3 id={`activity-${row.id}`} className="m-0 text-row font-semibold text-ink">
              {t('projects.panel.activity')}
            </h3>
          </div>
          <Suspense fallback={<Skeleton />}>
            <ItemComments
              itemId={row.id}
              onLeave={() => {
                heading.current?.focus({ preventScroll: true });
              }}
              archived={work.project.archivedAt !== null}
              members={work.members}
              people={people}
              created={
                full.data === undefined
                  ? null
                  : { by: full.data.createdBy, at: full.data.createdAt }
              }
            />
          </Suspense>
        </section>
        <ItemDeleteDialog
          work={work}
          item={row}
          open={asking}
          onOpenChange={setAsking}
          onDeleted={(siblings) => {
            closeTo([...siblings, ...upward()]);
          }}
        />
      </>
    );
  }

  const others = (overview.data?.rows ?? []).filter((each) => each.projectId !== work.project.id);
  const holds = row !== undefined && work.items.some((each) => each.parentId === row.id);
  /** A status set here, said with its Undo as everywhere (`status-moves.ts`); a refusal is said here. */
  const moveStatus = useStatusMove(
    work,
    actions,
    (item, shown, request, then) => {
      change(item, shown, request, () => {
        then?.('accepted');
      });
    },
    () => panel.current?.querySelector<HTMLElement>(STATUS_PILL),
  );
  /** A move under another item (or out of every stage, `null`), said as every move is; a refusal is said here. */
  const moveUnder = useMoveUnder(work, actions, (item, shown, request, accepted) => {
    change(item, shown, request, accepted);
  });
  const copyLink = useCopyItemLink(work.project.id);
  const link = (): void => {
    copyLink(itemId);
  };
  // The palette offers what the More menu does, for the open item (D-420).
  usePanelActions({
    work,
    actions,
    item: row,
    me: user.id,
    order,
    moveUnder,
    askDelete: () => {
      setAsking(true);
    },
  });

  return (
    <aside
      ref={panel}
      aria-labelledby={`panel-${itemId}`}
      data-item-panel=""
      // On a phone it covers the page: a dialog, and the page under it out of reach (r2 M3). Beside the page it is not.
      {...(phone ? { role: 'dialog', 'aria-modal': true } : {})}
      // A tip the keyboard left showing (More's, Close's) is the newest layer, so Radix gives it the Escape and the panel stayed
      // open; one Escape closes both, as in a dialog (`work-dialog.tsx`). A menu or a list the panel opened keeps its own, and
      // so does a field being typed in (a comment's first Escape leaves it), under a tip the pointer merely rests on.
      onKeyDownCapture={(event) => {
        if (
          event.key === 'Escape' &&
          !event.nativeEvent.isComposing &&
          event.target instanceof HTMLElement &&
          !typingAt(event.target) &&
          event.currentTarget.contains(event.target) &&
          document.querySelector('[role="menu"], [role="listbox"]') === null &&
          document.querySelector('[role="tooltip"]') !== null
        )
          close();
      }}
      onKeyDown={(event) => {
        // On a phone Tab goes round the panel and the toasts beside it (`phone-cycle.ts`).
        if (phone) tabRound(event, event.currentTarget);
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing)
          return;
        event.preventDefault();
        close();
      }}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) finish();
      }}
      className={cn(
        PANEL_FRAME,
        // It slides in when a person opens it; one that came with the address stands where its waiting shape stood (D-441).
        !reduced && (leaving ? 'animate-work-panel-out' : slideIn && 'animate-work-panel-in'),
      )}
    >
      <div className={PANEL_HEAD}>
        <div
          ref={heading}
          id={`panel-${itemId}`}
          tabIndex={-1}
          className="flex min-w-0 items-center gap-1 text-control font-normal text-ink-tertiary outline-none"
        >
          <VisuallyHidden>{row?.title ?? t('projects.panel.label')}</VisuallyHidden>
          {stage !== undefined && (
            <>
              <WorkGlyph name="flag" size="xs" className="max-phone:hidden" />
              <button
                type="button"
                onClick={() => {
                  actions.open(stage.id);
                }}
                className="-my-1 min-w-0 truncate py-1 hover:text-ink max-phone:hidden"
              >
                {stage.title}
              </button>
            </>
          )}
          {parent !== undefined && (
            <>
              <WorkGlyph name="chevron-right" size="xs" className="max-phone:hidden" />
              <button
                type="button"
                onClick={() => {
                  actions.open(parent.id);
                }}
                className="relative shrink-0 tabular-nums after:absolute after:-inset-x-0-5 after:-inset-y-1 hover:text-ink max-phone:hidden"
              >
                {itemKeyOf(work.project.key, parent.number)}
              </button>
            </>
          )}
          {row !== undefined && (
            <>
              {stage !== undefined && (
                <WorkGlyph name="chevron-right" size="xs" className="max-phone:hidden" />
              )}
              <span aria-hidden="true" className="shrink-0 text-ink-secondary tabular-nums">
                {key}
              </span>
            </>
          )}
        </div>
        <span className="flex-1" />
        {/* Following is a read (a guest follows too), but nothing of an archived project is followed (D-371). */}
        {row !== undefined && work.project.archivedAt === null && <FollowButton itemId={row.id} />}
        <WorkIconButton glyph="link" label={t('projects.list.copyLink')} onClick={link} />
        {row !== undefined && (
          <PlacePicker
            label={t('projects.panel.moveUnder')}
            projectKey={work.project.key}
            places={places.listed}
            outLabel={places.outLabel}
            value={row.parentId}
            open={places.placing}
            onOpenChange={(open) => {
              if (open) begin('parentId');
              else end('parentId');
              places.setPlacing(open);
            }}
            onChange={(parentId) => {
              if (parentId === row.parentId) return;
              moveUnder(row, parentId === null ? null : (places.placeById(parentId) ?? null));
            }}
            trigger={
              <ItemMenu
                work={work}
                actions={actions}
                item={row}
                place="panel"
                me={user.id}
                order={order}
                label={t('projects.panel.more')}
                trigger={<WorkIconButton glyph="more" label={t('projects.panel.more')} />}
                onCopyLink={link}
                onMove={(parent) => {
                  moveUnder(row, parent);
                }}
                onDelete={() => {
                  setAsking(true);
                }}
              >
                {/* Under another item, where the shared Move to stage… lists the stages alone. */}
                {canEdit && places.staged && (
                  <MoveUnderOpener
                    anywhere={places.anywhere}
                    onOpen={() => {
                      begin('parentId');
                      places.setPlacing(true);
                    }}
                  />
                )}
                {canEdit && !holds && others.length > 0 && (
                  <WorkMenuSub glyph="arrow-right" label={t('projects.panel.moveToProjectMenu')}>
                    {others.map((each) => (
                      <WorkMenuItem
                        key={each.projectId}
                        onSelect={() => {
                          moveTo(each);
                        }}
                      >
                        {each.name}
                      </WorkMenuItem>
                    ))}
                  </WorkMenuSub>
                )}
              </ItemMenu>
            }
          />
        )}
        {/* The previous and the next item in the view's order, as K and J walk them; disabled at the ends (addendum Q7). */}
        <WorkIconButton
          glyph="chevron-up"
          label={t('projects.panel.prev')}
          shortcut={shown('K')}
          disabled={previousId === null}
          onClick={() => {
            const previous = actions.stepItem?.current?.(itemId, -1) ?? null;
            if (previous !== null) actions.open(previous);
          }}
        />
        <WorkIconButton
          glyph="chevron"
          label={t('projects.panel.next')}
          shortcut={shown('J')}
          disabled={nextId === null}
          onClick={() => {
            const next = actions.stepItem?.current?.(itemId, 1) ?? null;
            if (next !== null) actions.open(next);
          }}
        />
        <WorkIconButton
          glyph="close"
          label={t('projects.panel.close')}
          shortcut="Esc"
          onClick={close}
        />
      </div>
      <div className={PANEL_BODY}>{body}</div>
    </aside>
  );
};

export default ItemPanel;
