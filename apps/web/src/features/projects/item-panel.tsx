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
 * This file is the panel's frame: how it opens, closes and gives the focus back, and what it holds. Its edits are
 * `use-item-edits.tsx`'s, its head `item-panel-head.tsx`'s, its properties `item-properties.tsx`'s.
 *
 * A chunk of its own: the project screen asks for it the first time an item is opened.
 */
import { Suspense, lazy, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { itemKeyOf } from '@purlay/types';
import { codeOf, failureKey } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';
import { useReducedMotion } from '../../ui/reduced-motion';
import { Skeleton } from '../../ui/skeleton';
import { useSession } from '../session/session';
import { NarrowPortContext, usePhone } from '../shell/narrow';
import { useWorkspace } from '../shell/workspace';
import { fieldColumnOf } from './fields/field-text';
import { placeKey, valueField } from './fields/field-values';
import { ItemFieldsInvite, ItemFieldsSection } from './fields/item-fields-section';
import { ItemDeleteDialog } from './item-delete-dialog';
import { Description } from './item-description';
import { TitleField } from './item-fields';
import { ItemLinks } from './item-links';
import { ItemMentions } from './item-mentions';
import { useMoveToProject } from './item-move-to-project';
import { useItemMove } from './moves-under-way';
import { useMoveUnder } from './item-moves';
import { ItemMore, ItemPanelHead, ItemPlaceLine, useNeighbours } from './item-panel-head';
import {
  AssigneeProperty,
  DayProperties,
  EstimateProperty,
  PriorityProperty,
  StageProperty,
  StatusProperty,
} from './item-properties';
import { SubItems } from './item-sub-items';
import { typingAt } from './keys';
import { useProjectOverview } from './overview-query';
import { usePanelActions } from './palette-places';
import { focusAfterClosing, typingInList } from './panel-focus';
import { useCloseOnEmptySpace } from './panel-outside';
import { useCopyItemLink } from './parts/item-menu';
import {
  DescriptionWaiting,
  PANEL_BODY,
  PANEL_FRAME,
  PanelBodyWaiting,
} from './parts/panel-waiting';
import { tabRound } from './parts/phone-cycle';
import { WorkGlyph } from './parts/work-glyph';
import { ancestorsOf, isContainer, useUnlinkRights } from './project-work';
import {
  knownPeople,
  useCanEditProjects,
  useDescribeWorkFailure,
  useProjectsApi,
} from './projects-api';
import { useStatusMove } from './status-moves';
import { useItemEdits } from './use-item-edits';
import { useItemPlaces } from './use-item-places';
import { usePanelRefusal } from './use-panel-refusal';
import { valueSave } from './views/cell-saves';
import { STATUS_PILL } from './views/done-moment';
import type { ListDrag } from './views/manual-order';
import type { PanelAsk, ProjectWork, WorkActions } from './views/project-views';
import { RefusalActions } from './views/row-parts';

const ItemComments = lazy(() => import('./item-comments'));
const ItemIdea = lazy(() => import('./ideas/item-idea'));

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
  const neighbours = useNeighbours(itemId, work.items, actions.stepItem);
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const refusal = usePanelRefusal();
  // One on its way to another project is held as it was: the items may be read again without it before the move is answered.
  const move = useItemMove(work.project.id, itemId);
  const row =
    work.items.find((each) => each.id === itemId) ??
    (move?.state === 'moving' ? move.row : undefined);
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
  useEffect(() => {
    // A List field holds it when the panel's code came after the person went on to type there: a cell's field a double-click's
    // second press opened (#2014), or the add line opened right after the click (#2039). Taken, the field would save the words
    // typed so far and the rest would fall to the panel's keys.
    if (!typingInList()) heading.current?.focus({ preventScroll: true });
    edits.forgetConflict();
    refusal.unsay();
  }, [itemId]);

  const ancestors = row === undefined ? [] : ancestorsOf(work.items, row);
  const closeTo = (candidates: readonly string[]): void => {
    onClose();
    void focusAfterClosing(actions.focusItem, candidates);
  };
  /** Its ancestors, nearest first: where focus goes when its own row is folded away. */
  const upward = (): readonly string[] => ancestors.map((each) => each.id).reverse();
  const finish = (): void => {
    closeTo(upward());
  };
  /** The item was deleted: focus goes to the row that takes its place, else to its parent's. */
  const closeAsDeleted = (siblings: readonly string[]): void => {
    closeTo([...siblings, ...upward()]);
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
    if (!statusOpen) edits.end('statusId');
  }, [statusOpen]);

  const moveTo = useMoveToProject(work, row, actions.focusItem);
  /** A status set here, said with its Undo as everywhere (`status-moves.ts`); a refusal is said here. */
  const moveStatus = useStatusMove(
    work,
    actions,
    (item, shown, request, then) => {
      edits.change(item, shown, request, () => {
        then?.('accepted');
      });
    },
    () => panel.current?.querySelector<HTMLElement>(STATUS_PILL),
  );
  /** A move under another item (or out of every stage, `null`), said as every move is; a refusal is said here. */
  const moveUnder = useMoveUnder(work, actions, (item, shown, request, accepted) => {
    edits.change(item, shown, request, accepted);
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

  const gone = full.isError && failureKey(codeOf(full.error)) === 'failure.gone';
  // The stage is the top of its branch when that is a stage; a stage itself has none above it, and a task in no stage none.
  const top = ancestors[0];
  const stage = top !== undefined && isContainer(work.project, top) ? top : undefined;

  let body: React.ReactNode;
  if (row === undefined) {
    body =
      gone || full.data !== undefined ? (
        <p role="status" className="m-0 text-row text-ink-tertiary">
          {t('projects.opened.gone')}
        </p>
      ) : (
        <PanelBodyWaiting readOnly={!canEdit} />
      );
  } else {
    const key = itemKeyOf(work.project.key, row.number);
    const property = { work, item: row, canEdit, edits };
    body = (
      <>
        {canEdit ? (
          <TitleField
            item={row}
            onBegin={() => {
              edits.begin('title');
            }}
            onEnd={() => {
              edits.end('title');
            }}
            onChange={(title) => {
              edits.change(row, { title }, { title });
            }}
          />
        ) : (
          <p className="m-0 text-panel-title text-ink">{row.title}</p>
        )}
        {edits.changedBy('title')}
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
          <StatusProperty
            {...property}
            open={statusOpen}
            onOpenChange={setStatusOpen}
            onMove={moveStatus}
          />
          <AssigneeProperty {...property} people={people} />
          <DayProperties
            {...property}
            dueAsked={ask?.what === 'due' ? ask.at : undefined}
            onRefused={refusal.say}
          />
          <EstimateProperty {...property} />
          <PriorityProperty {...property} />
          <StageProperty
            {...property}
            stage={stage}
            changeable={
              canEdit && places.staged && !isContainer(work.project, row) && ancestors.length <= 1
            }
            places={places}
            onMove={moveUnder}
          />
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
            edits.begin(valueField(placeKey(place)));
          }}
          onEnd={(_field, place) => {
            edits.end(valueField(placeKey(place)));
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
            if (save !== null) edits.change(row, save.shown, save.sent);
          }}
          after={(_field, place) => edits.changedBy(valueField(placeKey(place)))}
        />
        {full.data !== undefined ? (
          <Description
            // One field for the item while the panel shows it: the person's own saves and the reads after them flow into it
            // rather than making it again, which dropped what was typed while a save was out (audit F3).
            key={full.data.id}
            item={full.data}
            changes={work.changes}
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
          onDeleted={closeAsDeleted}
        />
      </>
    );
  }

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
      <ItemPanelHead
        itemId={itemId}
        work={work}
        row={row}
        actions={actions}
        neighbours={neighbours}
        place={
          <ItemPlaceLine
            itemId={itemId}
            work={work}
            row={row}
            stage={stage}
            parent={ancestors.length > 1 ? ancestors.at(-1) : undefined}
            heading={heading}
            onOpen={actions.open}
          />
        }
        more={
          row === undefined ? null : (
            <ItemMore
              work={work}
              actions={actions}
              item={row}
              order={order}
              canEdit={canEdit}
              edits={edits}
              places={places}
              projects={(overview.data?.rows ?? []).filter(
                (each) => each.projectId !== work.project.id,
              )}
              onMoveUnder={moveUnder}
              onMoveTo={moveTo}
              onCopyLink={link}
              onDelete={() => {
                setAsking(true);
              }}
            />
          )
        }
        onCopyLink={link}
        onClose={close}
      />
      <div className={PANEL_BODY}>{body}</div>
    </aside>
  );
};

export default ItemPanel;
