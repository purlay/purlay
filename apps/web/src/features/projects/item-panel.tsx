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
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  itemKeyOf,
  type ProjectField,
  type SnapshotItem,
  type UpdateWorkItemRequest,
  type WorkItemPriority,
} from '@purlay/types';
import { codeOf, failureKey } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey, Translate } from '../../i18n/types';
import { Link } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { useReducedMotion } from '../../ui/reduced-motion';
import { Skeleton } from '../../ui/skeleton';
import { useWorkToast, requestDetail } from './parts/work-toast';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { NarrowPortContext, usePhone } from '../shell/narrow';
import { useWorkspace } from '../shell/workspace';
import { conflictOf, fieldsAsked, type ConflictField } from './conflict';
import {
  isValueField,
  placeKey,
  placeOfValueField,
  valueField,
  type ValueField,
  type ValuesPatch,
} from './fields/field-values';
import { fieldColumnOf } from './fields/field-text';
import { ItemFieldsInvite, ItemFieldsSection } from './fields/item-fields-section';
import { valueSave } from './views/cell-saves';
import { FollowButton } from './follow-button';
import type { ChangeGuard, ChangeOutcome } from './optimistic-change';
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
import { removeFromSnapshot } from './project-store';
import {
  allowedParents,
  branchOf,
  isContainer,
  deleteRefusalWords,
  linksOf,
  useUnlinkRights,
  moveRefusalWords,
  noContainerWords,
  placesInPlanOrder,
  refusalWords,
  statusOfKey,
  type Place,
} from './project-work';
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
import type { BlockedRefusal, PanelAsk, ProjectWork, WorkActions } from './views/project-views';
import { RefusalActions } from './views/row-parts';
import { ItemLinks } from './item-links';
import { ItemMentions } from './item-mentions';
import { BlockedChip, BlocksChip } from './parts/blocked-chip';
import { isApiError } from '../../data/errors';
import { WorkConfirmDialog } from './parts/work-dialog';
import { ItemMenu, ItemMenuOpener, useCopyItemLink } from './parts/item-menu';
import { tabRound } from './parts/phone-cycle';
import { typingAt } from './keys';
import { useMoveUnder } from './item-moves';
import { usePanelActions } from './palette-places';
import { useStatusMove } from './status-moves';
import { CONFLICT_TOAST_MS, Description } from './item-description';
import {
  DescriptionWaiting,
  PANEL_BODY,
  PANEL_FRAME,
  PANEL_HEAD,
  PanelBodyWaiting,
} from './parts/panel-waiting';
import {
  ChangedChip,
  DayField,
  EstimateField,
  Prop,
  TitleField,
  focusFell,
  propButtonClasses,
} from './item-fields';
import { timeWords } from './estimate';
import { SubItems, statusLook } from './item-sub-items';
import { useCloseOnEmptySpace } from './panel-outside';
import { CELL_EDITOR, DRAFT_ROW } from '../../ui/grid-focus';
import { useSingleKeys } from '../shortcuts/single-keys-context';

const ItemComments = lazy(() => import('./item-comments'));
const ItemIdea = lazy(() => import('./ideas/item-idea'));

/** The words for an item's own field another person changed; a project's field is named by its name (`fieldWord`). */
const FIELD_WORDS: Readonly<Record<Exclude<ConflictField, ValueField>, PlainKey>> = {
  title: 'projects.work.field.title',
  statusId: 'projects.work.field.status',
  assigneeId: 'projects.work.field.assignee',
  parentId: 'projects.work.field.place',
  startsOn: 'projects.work.field.start',
  dueOn: 'projects.work.field.due',
  estimateMinutes: 'projects.work.field.estimate',
  priority: 'projects.work.field.priority',
  labelRefs: 'projects.work.field.labels',
};

/** A field another person changed, in words: an item's own by its word, a project's field by its name (D-457). */
const fieldWord = (t: Translate, fields: readonly ProjectField[], field: ConflictField): string => {
  if (!isValueField(field)) return t(FIELD_WORDS[field]);
  return fields[placeOfValueField(field)]?.name ?? t('projects.work.field.fields');
};

/** Where focus goes when the item's own row is not on screen to take it: the view's tab stop, a row or a card. */
const VIEW_TAB_STOP =
  '[data-screen="project"] [role="row"][tabindex="0"], [data-screen="project"] [data-board-column] [tabindex="0"]';

/** Focus fell to the page, or is still in the panel that is closing: nothing that stays holds it. */
const focusLost = (): boolean =>
  focusFell() || document.activeElement?.closest('[data-item-panel]') !== null;

/**
 * The focus is where the List is being typed in: a cell's editor (`cell-editor.tsx`) or its add line (`tree-add-item.tsx`, whose
 * form is marked `data-draft-row`). Both save what they hold when the focus leaves them.
 */
const typingInList = (): boolean =>
  (document.activeElement?.closest(`[${CELL_EDITOR}], [${DRAFT_ROW}]`) ?? null) !== null;

/** The ancestors of an item, top first. */
const ancestorsOf = (items: readonly SnapshotItem[], item: SnapshotItem): SnapshotItem[] => {
  const chain: SnapshotItem[] = [];
  let parentId = item.parentId;
  while (parentId !== null) {
    const parent = items.find((each) => each.id === parentId);
    if (parent === undefined) break;
    chain.unshift(parent);
    parentId = parent.parentId;
  }
  return chain;
};

const NO_PLACES: readonly Place[] = [];

/** Where an item may go: the items it may go under, and the same as a picker lists them. */
interface Placing {
  readonly parents: readonly SnapshotItem[];
  readonly places: readonly Place[];
}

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

/** What a change made in the panel shows on the item's row before its answer. */
type Shown = Partial<
  Pick<
    SnapshotItem,
    | 'title'
    | 'statusId'
    | 'state'
    | 'assigneeId'
    | 'dueOn'
    | 'startsOn'
    | 'estimateMinutes'
    | 'priority'
    | 'parentId'
  >
> & {
  /** The project's fields it sets, by their places (D-457). */
  readonly values?: ValuesPatch;
};

interface Conflict {
  readonly itemId: string;
  readonly fields: readonly ConflictField[];
  readonly by: { readonly name: string; readonly username: string };
}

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
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const reduced = useReducedMotion();
  const phone = usePhone(useContext(NarrowPortContext));
  // A guest, or anyone in an archived project, sees the item without what would change it (the server refuses a guest).
  const canEdit = useCanEditProjects() && work.project.archivedAt === null;
  const { user } = useSession();
  const { show } = useWorkToast();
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
  const [refusal, setRefusal] = useState<string | null>(null);
  // A refused finish over open blockers: its banner offers Open and, for the one who may, Finish anyway… (G2 design §3.2).
  const [blockedRefusal, setBlockedRefusal] = useState<BlockedRefusal | null>(null);
  // Whether the refusal said is the connection's: once it is back, the words are no longer true and go (as a row's, G0a B6).
  const offline = useRef(false);
  useEffect(() => {
    const back = (): void => {
      if (!offline.current) return;
      offline.current = false;
      setRefusal(null);
    };
    window.addEventListener('online', back);
    return (): void => {
      window.removeEventListener('online', back);
    };
  }, []);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [moved, setMoved] = useState<{ words: string; projectId: string; name: string } | null>(
    null,
  );
  const row = work.items.find((each) => each.id === itemId);
  const full = useQuery({
    queryKey: [...keys.workItems(workspace.id), 'one', itemId],
    queryFn: ({ signal }) => api.workItem(workspace.id, itemId, signal),
  });
  const overview = useProjectOverview();
  const unlink = useUnlinkRights();
  const changes = work.changes;
  // Everyone the panel may name: the members, and the people the project's answer tells, whom a guest's members list lacks.
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? [],
    [work.members, work.project.people],
  );
  useEffect(() => {
    // A List field holds it when the panel's code came after the person went on to type there: a cell's field a double-click's
    // second press opened (#2014), or the add line opened right after the click (#2039). Taken, the field would save the words
    // typed so far and the rest would fall to the panel's keys.
    if (!typingInList()) heading.current?.focus({ preventScroll: true });
    setConflict(null);
    setRefusal(null);
  }, [itemId]);

  /**
   * Closes the panel, then makes sure focus is somewhere: the screen gives it to the item's row; when that row is not on
   * screen (its parent folded) or no longer exists, it goes to the first of `candidates` that is, then to the view's own tab
   * stop.
   */
  const closeTo = (candidates: readonly string[]): void => {
    onClose();
    // A view draws, scrolls to and focuses a row a frame after it is asked: each candidate is given that frame to take it.
    const frame = (): Promise<void> =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      });
    void (async (): Promise<void> => {
      await frame();
      for (const candidate of candidates) {
        if (!focusLost()) return;
        actions.focusItem.current?.(candidate);
        await frame();
      }
      if (focusLost()) document.querySelector<HTMLElement>(VIEW_TAB_STOP)?.focus();
    })();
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
  // Where the item may go, worked out the first time something asks (a picker opening, More's Move under…), as the item menu and
  // the bulk bar do: two walks of every item, done on each opening of the panel for pickers that were closed.
  const placesOf = useMemo(() => {
    let made: Placing | null = null;
    return (): Placing => {
      if (made !== null) return made;
      const parents =
        row === undefined || work.noProject !== undefined
          ? []
          : allowedParents(work.project, work.items, row);
      made = { parents, places: placesInPlanOrder(work.project, work.items, parents) };
      return made;
    };
  }, [row, work.project, work.items, work.noProject]);
  // A project with stages calls the way out of them No stage; one without, the top of the project.
  const staged = work.project.types.some((type) => type.contains);
  const outLabel = staged
    ? noContainerWords(
        t,
        locale,
        work.project.types.find((type) => type.contains),
      )
    : t('projects.panel.parent.none');
  const [placing, setPlacing] = useState(false);
  // Once a picker has opened, its places stay worked out: a list emptied as it closes would shrink during its closing motion.
  const [placesAsked, setPlacesAsked] = useState(false);
  if (placing && !placesAsked) setPlacesAsked(true);
  const shownPlaces = placesAsked ? placesOf().places : NO_PLACES;
  const placeById = (id: string): SnapshotItem | undefined =>
    placesOf().places.find((place) => place.item.id === id)?.item;

  // The item as the person saw it when they began each field's edit (a field focused, a menu or picker opened): its change is
  // sent against that, not against the snapshot as it is when the change leaves, which a write landed since would have updated
  // (#1980). Taken by the change, so a change sent again (a conflict's, Use mine) is sent against the item as it then is; and
  // let go when the field closes without one, so a change that was no part of that edit is never sent against it.
  const begun = useRef(new Map<ConflictField, SnapshotItem>());
  const begin = (field: ConflictField): void => {
    if (row !== undefined) begun.current.set(field, row);
  };
  const end = (field: ConflictField): void => {
    begun.current.delete(field);
  };
  const takeBegun = (
    item: SnapshotItem,
    request: UpdateWorkItemRequest,
    shown: Shown,
  ): SnapshotItem | undefined => {
    const fields = fieldsAsked(request, shown);
    const seen = fields
      .map((field) => begun.current.get(field))
      .find((each) => each?.id === item.id);
    for (const field of fields) begun.current.delete(field);
    return seen;
  };
  // The status menu is closed by a number key as by a press: its edit is over when it is shut, whichever way.
  useEffect(() => {
    if (!statusOpen) end('statusId');
  }, [statusOpen]);

  /**
   * A change made here: shown at once and sent against the item as this panel showed it. A refusal is said in the panel. A
   * write somebody else made since is never overwritten unseen: the server refuses the change, the panel shows their values
   * with "Changed by …" on each field they changed and a toast naming those fields; where the person had changed the same
   * field, the toast offers Use mine, which sends the person's value again against the item as it now is. A change that
   * touched none of their fields is sent again at once.
   */
  const change = (
    item: SnapshotItem,
    shown: Shown,
    request: UpdateWorkItemRequest,
    accepted?: () => void,
  ): void => {
    setRefusal(null);
    setBlockedRefusal(null);
    offline.current = false;
    const seen = takeBegun(item, request, shown);
    const guard: ChangeGuard = seen === undefined ? 'now' : { seen };
    void changes.change(item.id, shown, request, guard).then((outcome: ChangeOutcome) => {
      if (outcome.kind === 'settled') accepted?.();
      if (outcome.kind === 'refused') {
        setRefusal(
          refusalWords(t, describe, outcome.failure, work.project, work.items, item, {
            ...linksOf(work),
            unlink,
          }),
        );
        if (isApiError(outcome.failure) && outcome.failure.blocked !== null)
          setBlockedRefusal({ ...outcome.failure.blocked, shown, request });
        offline.current = failureKey(codeOf(outcome.failure)) === 'failure.network';
      } else if (outcome.kind === 'conflict') {
        const { theirs, both } = conflictOf(outcome.shown, outcome.current, request, shown);
        if (both.length === 0) change(outcome.current, shown, request, accepted);
        if (theirs.length > 0)
          said(outcome.current, theirs, both.length === 0 ? null : { shown, request });
      }
      // A finish or a reopen can change the project's health: the overview, which the header and sidebar read, is asked again.
      void client.invalidateQueries({ queryKey: [...keys.workItems(workspace.id), 'overview'] });
    });
  };

  /** Another person's write, said: who, on each field they changed, and Use mine when the person's change was refused. */
  const said = (
    current: SnapshotItem,
    theirs: readonly ConflictField[],
    mine: { readonly shown: Shown; readonly request: UpdateWorkItemRequest } | null,
  ): void => {
    const by = people.find((person) => person.id === current.updatedBy);
    const name = by?.displayName ?? t('projects.comments.former');
    setConflict({
      itemId: current.id,
      fields: theirs,
      by: { name, username: by?.username ?? name },
    });
    show({
      message: t('projects.panel.conflict', {
        name,
        fields: new Intl.ListFormat(locale, { type: 'conjunction' }).format(
          theirs.map((field) => fieldWord(t, work.fields, field)),
        ),
      }),
      ...(by === undefined ? {} : { face: { name: by.displayName, username: by.username } }),
      durationMs: CONFLICT_TOAST_MS,
      ...(mine === null
        ? {}
        : {
            actionLabel: t('projects.panel.useMine'),
            onAction: (): void => {
              setConflict(null);
              // Sent against the item as the snapshot now holds it, their write included.
              change(current, mine.shown, mine.request);
            },
          }),
    });
  };

  const changedBy = (field: ConflictField): React.JSX.Element | null =>
    conflict !== null && conflict.itemId === itemId && conflict.fields.includes(field) ? (
      <ChangedChip name={conflict.by.name} username={conflict.by.username} />
    ) : null;

  const gone = full.isError && failureKey(codeOf(full.error)) === 'failure.gone';
  const ancestors = row === undefined ? [] : ancestorsOf(work.items, row);
  // The stage is the top of its branch when that is a stage; a stage itself has none above it, and a task in no stage none.
  const top = ancestors[0];
  const stage = top !== undefined && isContainer(work.project, top) ? top : undefined;
  const parent = ancestors.length > 1 ? ancestors.at(-1) : undefined;
  const key = row === undefined ? '' : itemKeyOf(work.project.key, row.number);

  let body: React.ReactNode;
  if (moved !== null) {
    body = (
      <div role="status" className="flex flex-col items-start gap-3">
        <p className="m-0 text-row text-ink">{moved.words}</p>
        <Link
          to="project"
          params={{ slug: workspace.slug, projectId: moved.projectId }}
          className="text-control text-accent-text hover:underline"
        >
          {t('projects.panel.openProject', { project: moved.name })}
        </Link>
      </div>
    );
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
    const branch = branchOf(work.items, row.id).size - 1;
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
        {refusal !== null && (
          <p
            role="alert"
            className="mt-2 flex items-start gap-2 rounded-row bg-pill-red-bg px-3 py-2 text-note text-pill-red-ink"
          >
            <WorkGlyph name="lock" className="mt-hair" />
            <span className="min-w-0 flex-1">{refusal}</span>
            {blockedRefusal === null ? null : (
              <RefusalActions itemId={row.id} refusal={blockedRefusal} actions={actions} />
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
                  setRefusal(t('projects.panel.startAfterDue'));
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
                  setRefusal(t('projects.panel.startAfterDue'));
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
            {canEdit && staged && !isContainer(work.project, row) && ancestors.length <= 1 ? (
              <PlacePicker
                label={t('projects.panel.stage')}
                projectKey={work.project.key}
                places={shownPlaces.filter((place) => place.stage)}
                onOpenChange={(open) => {
                  if (open) {
                    setPlacesAsked(true);
                    begin('parentId');
                  } else end('parentId');
                }}
                outLabel={outLabel}
                value={stage?.id ?? null}
                onChange={(parentId) => {
                  if (parentId === row.parentId) return;
                  moveUnder(row, parentId === null ? null : (placeById(parentId) ?? null));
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
        <WorkConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={t('projects.items.deleteTitle')}
          description={
            branch === 0
              ? t('projects.items.deleteBody', { title: row.title })
              : t('projects.panel.deleteBranch', { title: row.title, count: branch })
          }
          confirmLabel={t('projects.items.delete')}
          confirmGlyph="trash"
          onConfirm={() => {
            const ids = [...branchOf(work.items, row.id)];
            // Focus goes to the row that takes its place: the next of its siblings, else the one before, else its parent.
            // In the order they were made, as the List draws them by default.
            const siblings = work.items
              .filter((each) => each.parentId === row.parentId)
              .toSorted((a, b) => a.number - b.number);
            const at = siblings.findIndex((each) => each.id === row.id);
            const after = [siblings[at + 1], siblings[at - 1]].flatMap((each) =>
              each === undefined ? [] : [each.id],
            );
            void api
              .deleteWorkItem(workspace.id, row.id)
              .then(async () => {
                for (const id of ids) removeFromSnapshot(client, workspace.id, work.project.id, id);
                closeTo([...after, ...upward()]);
                await client.invalidateQueries({
                  queryKey: [...keys.workItems(workspace.id), 'overview'],
                });
              })
              .catch((failure: unknown) => {
                show({
                  message: `${t('projects.items.deleteFailed')} ${deleteRefusalWords(t, describe, failure, work.project, row, linksOf(work))}`,
                  ...requestDetail(t, failure),
                });
              });
          }}
        />
      </>
    );
  }

  const others = (overview.data?.rows ?? []).filter((each) => each.projectId !== work.project.id);
  const holds = row !== undefined && work.items.some((each) => each.parentId === row.id);
  const moveTo = (to: { readonly projectId: string; readonly name: string }): void => {
    if (row === undefined) return;
    void (async (): Promise<void> => {
      try {
        const done = await api.updateWorkItem(workspace.id, row.id, { projectId: to.projectId });
        removeFromSnapshot(client, workspace.id, work.project.id, row.id);
        const there = await api.project(workspace.id, to.projectId);
        setMoved({
          words: t('projects.panel.moved', {
            project: to.name,
            type: there.types.find((type) => type.id === done.typeId)?.name ?? '',
            status: there.statuses.find((status) => status.id === done.statusId)?.name ?? '',
          }),
          projectId: to.projectId,
          name: to.name,
        });
        await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      } catch (failure) {
        show({
          message: `${t('projects.items.updateFailed')} ${moveRefusalWords(t, describe, failure, work.project, row, linksOf(work))}`,
          ...requestDetail(t, failure),
        });
      }
    })();
  };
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
            places={shownPlaces}
            outLabel={outLabel}
            value={row.parentId}
            open={placing}
            onOpenChange={(open) => {
              if (open) begin('parentId');
              else end('parentId');
              setPlacing(open);
            }}
            onChange={(parentId) => {
              if (parentId === row.parentId) return;
              moveUnder(row, parentId === null ? null : (placeById(parentId) ?? null));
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
                {canEdit && staged && (
                  <MoveUnderOpener
                    anywhere={() => placesOf().parents.length > 0}
                    onOpen={() => {
                      begin('parentId');
                      setPlacing(true);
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
