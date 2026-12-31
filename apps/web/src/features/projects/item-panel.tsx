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
import { askForFocus } from '../../ui/ask-for-focus';
import { cn } from '../../ui/cn';
import { useReducedMotion } from '../../ui/reduced-motion';
import { Skeleton } from '../../ui/skeleton';
import { useSession } from '../session/session';
import { NarrowPortContext, usePhone } from '../shell/narrow';
import { useWorkspace } from '../shell/workspace';
import { placeKey, valueField } from './fields/field-values';
import { ItemFieldsInvite, ItemFieldsSection } from './fields/item-fields-section';
import { LabelsProperty } from './labels/labels-property';
import { useDeleteItem } from './use-delete-item';
import { Description } from './item-description';
import { TitleField } from './item-fields';
import { ItemLinks } from './item-links';
import { ItemMentions } from './item-mentions';
import { ItemWindowLines } from './item-window-lines';
import { useMoveToProject } from './item-move-to-project';
import { useRowOrMoving } from './moves-under-way';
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
  fieldRoomOf,
} from './parts/panel-waiting';
import { useOnceEntered } from './parts/use-entered';
import { tabRound } from '../../ui/toast-round';
import { WorkGlyph } from './parts/work-glyph';
import { ancestorsOf, isContainer, useUnlinkRights } from './project-work';
import {
  fieldPeople,
  knownPeople,
  useCanEditProjects,
  useDescribeWorkFailure,
  useProjectsApi,
} from './projects-api';
import { useStatusMove } from './status-moves';
import { useItemEdits } from './use-item-edits';
import { useItemPlaces } from './use-item-places';
import { usePanelRefusal } from './use-panel-refusal';
import { usePanelValueSave } from './fields/use-panel-value-save';
import { fieldSave } from './views/cell-saves';
import { STATUS_PILL } from './views/done-moment';
import type { ListDrag } from './views/manual-order';
import type { PanelAsk, ProjectWork, WorkActions } from './views/project-views';
import { makingOf } from './item-created';
import { RefusalActions } from './views/row-parts';

const ItemComments = lazy(() => import('./item-comments'));
const ItemIdea = lazy(() => import('./ideas/item-idea'));

/** What the panel was asked to open on, and when: each ask opens it once. */
type Ask = { readonly what: PanelAsk; readonly at: number } | null;

/** When the panel was asked to open on `what`; not at all where it was asked for something else, or for nothing. */
const askedFor = (ask: Ask, what: PanelAsk): number | undefined =>
  ask?.what === what ? ask.at : undefined;

const ItemPanel = ({
  itemId,
  work,
  actions,
  onClose,
  order,
  ask: asked = null,
  slideIn = true,
}: {
  readonly itemId: string;
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly onClose: () => void;
  /** Whether the view shows the manual order the menu's Move up and Move down change (`listDrag`, G9.6 W2). */
  readonly order: ListDrag;
  /** What the panel was asked to open on (the item menu's Change due date, Add sub-item, a field's key), and when: each ask opens it once. */
  readonly ask?: Ask;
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
  const panel = useRef<HTMLDivElement>(null);
  // What it was asked to open on waits until it stands in its place; the focus is on its heading meanwhile.
  const ask = useOnceEntered(panel, asked);
  const neighbours = useNeighbours(itemId, work.items, actions.view);
  const [leaving, setLeaving] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const refusal = usePanelRefusal();
  const row = useRowOrMoving(work.project.id, work.items, itemId);
  const full = useQuery({
    queryKey: keys.workItem(workspace.id, itemId),
    queryFn: ({ signal }) => api.workItem(workspace.id, itemId, signal),
  });
  const overview = useProjectOverview();
  const unlink = useUnlinkRights();
  // Everyone the panel may name: the members, and the people the project's answer tells, whom a guest's members list lacks.
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? [],
    [work.members, work.project.people],
  );
  const edits = useItemEdits({ itemId, row, work, actions, people, unlink, refusal });
  const saveValue = usePanelValueSave({ row, work, people, edits });
  useEffect(() => {
    // A List field holds it when the panel's code came after the person went on to type there: a cell's field a double-click's
    // second press opened (#2014), or the add line opened right after the click (#2039). Taken, the field would save the words
    // typed so far and the rest would fall to the panel's keys.
    askForFocus(heading.current, () => {
      if (!typingInList()) heading.current?.focus({ preventScroll: true });
    });
    edits.forgetConflict();
    refusal.unsay();
  }, [itemId]);

  const ancestors = row === undefined ? [] : ancestorsOf(work.items, row);
  const finish = (): void => {
    onClose();
    // Its ancestors, nearest first: where focus goes when its own row is folded away.
    void focusAfterClosing(actions.view, ancestors.map((each) => each.id).reverse());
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

  const moveTo = useMoveToProject(work, row, actions.view);
  const pillNow = (): HTMLElement | null | undefined =>
    panel.current?.querySelector<HTMLElement>(STATUS_PILL);
  /** A status set here, said with its Undo as everywhere (`status-moves.ts`); a refusal is said here. */
  const moveStatus = useStatusMove(
    work,
    actions,
    (item, shown, request, then) => {
      edits.change(item, shown, request, {
        accepted: then,
      });
    },
    pillNow,
  );
  /** A move under another item (or out of every stage, `null`), said as every move is; a refusal is said here. */
  const moveUnder = useMoveUnder(work, actions, (item, shown, request, accepted) => {
    edits.change(item, shown, request, { accepted });
  });
  const copyLink = useCopyItemLink(work.project.id);
  const link = (): void => {
    copyLink(itemId);
  };
  const deleteItem = useDeleteItem(work, actions.view);
  // The palette offers what the More menu does, for the open item (D-420).
  usePanelActions({
    work,
    actions,
    item: row,
    me: user.id,
    order,
    moveUnder,
    onDelete: () => {
      if (row !== undefined) void deleteItem(row);
    },
    placeOf: pillNow,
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
        <PanelBodyWaiting readOnly={!canEdit} fields={fieldRoomOf(work.project)} />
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
              edits.save(row, (now) =>
                fieldSave(t, locale, now, { column: 'title', title }, work.labels),
              );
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
            asked={askedFor(ask, 'status')}
          />
          <AssigneeProperty {...property} people={people} asked={askedFor(ask, 'assignee')} />
          <DayProperties {...property} dueAsked={askedFor(ask, 'due')} onRefused={refusal.say} />
          <EstimateProperty {...property} asked={askedFor(ask, 'estimate')} />
          <PriorityProperty {...property} asked={askedFor(ask, 'priority')} />
          <LabelsProperty {...property} asked={askedFor(ask, 'labels')} />
          <StageProperty
            {...property}
            stage={stage}
            changeable={
              canEdit && places.staged && !isContainer(work.project, row) && ancestors.length <= 1
            }
            places={places}
            onMove={moveUnder}
          />
          <ItemWindowLines {...{ row, work, actions, canEdit }} read={full.data} />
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
          valuePeople={fieldPeople(work.members, work.project)}
          me={user.id}
          leadId={work.project.leadId}
          today={work.today}
          onBegin={(_field, place) => {
            edits.begin(valueField(placeKey(place)));
          }}
          onEnd={(_field, place) => {
            edits.end(valueField(placeKey(place)));
          }}
          onChange={saveValue}
          after={(_field, place) => edits.changedBy(valueField(placeKey(place)))}
        />
        {full.data !== undefined ? (
          <Description
            // One field for the item while the panel shows it: the person's own saves and the reads after them flow into it
            // rather than making it again, which dropped what was typed while a save was out (audit F3). Made again for
            // another person on the page, who never finds the last one's draft in it.
            key={`${user.id}.${full.data.id}`}
            item={full.data}
            itemKey={key}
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
              created={makingOf(full.data)}
            />
          </Suspense>
        </section>
      </>
    );
  }

  return (
    <div
      ref={panel}
      aria-labelledby={`panel-${itemId}`}
      data-item-panel=""
      // On a phone it covers the page: a dialog, and the page under it out of reach (r2 M3). Beside the page it is
      // complementary content, as an `aside` is: a `div` because an `aside` may not be given the dialog's role, and one
      // element so that a window's width changing keeps what is typed in it.
      {...(phone ? { role: 'dialog', 'aria-modal': true } : { role: 'complementary' })}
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
        // On a phone Tab goes round the panel and the toasts beside it (`ui/toast-round`).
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
                void deleteItem(row);
              }}
            />
          )
        }
        onCopyLink={link}
        onClose={close}
      />
      <div className={PANEL_BODY}>{body}</div>
    </div>
  );
};

export default ItemPanel;
