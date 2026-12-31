/**
 * What a project's screen needs of its views (plan G1.V, views spec §2–§4, D-377): which view the address opens, what it shows,
 * whether it is changed from its own state, and the bar with every action on a view — made, saved, reset, renamed, copied,
 * shared, set as a default, moved and deleted with Undo. The screen draws the bar and the view; this decides.
 *
 * - **The address** names the view (`?view=list|board|<saved id>`); with none, the person's default, the project's, then List.
 *   A saved view the person cannot open (deleted, or someone's personal view, both 404 alike) opens the default, said once.
 * - **The state** is the view's own with the address's parameters over it (`view-state.ts`); clauses that name a status, a
 *   type or a person the project no longer holds are dropped and said once, and never make a view read as modified.
 * - **Rights**: a guest reads and keeps no view of their own (no saving, no default); an archived project's views only read.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ShippedViewKind } from './shipped-views';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { addressWith } from '../screen-address';
import { takeCarriedListDensity } from '../parts/density';
import { useWorkCopier, useWorkToast } from '../parts/work-toast';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenuChoice, WorkMenuItem, WorkMenuSeparator } from '../parts/work-menu';

import { NewView } from './new-view';
import { PROJECT_VIEWS, VIEW_PARAM, standardView } from './project-views';
import { knownFields } from './known-fields';
import { knownFilter, filterIn, type KnownValues } from './more-filters';
import {
  mayChange,
  mayDefaultForProject,
  mayReorder,
  mayShare,
  openingId,
  type BarView,
  type ViewRights,
} from './saved-views';
import { useProjectViews, useSavedViewWrites } from './saved-views-query';
import { useMadeView } from './use-made-view';
import { useViewMakes } from './use-view-makes';
import { useViewPlacing } from './use-view-placing';
import { useViewRefusals } from './use-view-refusals';
import { useViewSave } from './use-view-save';
import { isStandardId, nameOf } from './view-names';
import {
  MenuOwner,
  type AddMode,
  type BarChanges,
  type BarPart,
  type BarTab,
  type SavedState,
  type ViewBarProps,
} from './view-bar';
import { preloadView } from './view-chunks';
import {
  CLEARED_STATE,
  PLAIN_STATE,
  addressOf,
  isModified,
  stateIn,
  sharingParts,
  stateOfDefinition,
  type ViewState,
} from './view-state';

/** The parameters a view's address may hold beyond its state: which view, and the item open in the panel. */
const ITEM = 'item';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Where the once-only first-use hint is remembered as seen, per person. */
const HINT_SEEN = 'purlay.projects.viewsHintSeen';

export interface ViewBarInputs {
  readonly projectId: string;
  /** The items in no project: standard views alone, and no saved views asked for. */
  readonly noProject: boolean;
  readonly write: boolean;
  /**
   * Whether the line that says how a view is made is for this person: who may write the project, or, until the project is read,
   * a member (D-441). Nothing else is offered on it: what may be done waits for the project.
   */
  readonly hintFor: boolean;
  readonly leads: boolean;
  readonly search: string;
  readonly pathname: string;
  readonly navigate: (to: string, options?: { readonly replace?: boolean }) => void;
  /** What the project holds now, which a filter's ids are read against; null until the project is read. */
  readonly known: KnownValues | null;
  /** Moves the content out toward the view chosen, before the address changes. */
  /** A person's name by id: who shared a view. */
  readonly nameOfPerson: (userId: string) => string | null;
  readonly onLeave: (from: string, to: string, order: readonly string[]) => void;
}

export interface ViewBarModel {
  /** The view the address asks for waits on the saved views: the screen draws its skeleton meanwhile. */
  readonly pending: boolean;
  readonly kind: ShippedViewKind;
  readonly currentId: string;
  readonly state: ViewState;
  /** Shows another state of the current view (a filter, a grouping, a sort): written to the address over the view's own. */
  readonly change: (next: ViewState) => void;
  readonly bar: ViewBarProps;
  /** Modified · Reset · Save view for a phone, on their own line under the controls; null while nothing is changed. */
  readonly changes: BarChanges | null;
  /** Whether the line that says how a view is made stands under the bar: a project with no saved view, for who may make one. */
  readonly emptyHint: boolean;
}

const readSeen = (): ReadonlySet<string> => {
  try {
    return new Set(
      (window.localStorage.getItem(HINT_SEEN) ?? '').split(',').filter((id) => id !== ''),
    );
  } catch {
    return new Set();
  }
};
const markSeen = (userId: string): void => {
  try {
    window.localStorage.setItem(HINT_SEEN, [...readSeen(), userId].join(','));
  } catch {
    // A browser that keeps nothing shows the hint again next time: a hint, not a state that matters.
  }
};

export const useViewBar = ({
  projectId,
  noProject,
  write,
  hintFor,
  leads,
  search,
  pathname,
  navigate,
  known,
  nameOfPerson,
  onLeave,
}: ViewBarInputs): ViewBarModel => {
  const { t } = useI18n();
  const { user } = useSession();
  const { show } = useWorkToast();
  const copy = useWorkCopier();
  const query = useProjectViews(projectId, !noProject);
  const writes = useSavedViewWrites(projectId);
  const read = query.data;
  const rights = useMemo(
    (): ViewRights => ({ write, leads, me: user.id }),
    [write, leads, user.id],
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  const [adding, setAdding] = useState<AddMode | null>(null);
  const orderRef = useRef<readonly string[]>([]);
  const [hintSeen, setHintSeen] = useState(() => readSeen().has(user.id));

  const saved: SavedState = noProject
    ? 'none'
    : query.isPending
      ? 'loading'
      : query.isError && read === undefined
        ? 'failed'
        : 'ready';
  const views = useMemo(() => read?.views ?? [], [read]);
  const asked = new URLSearchParams(search).get(VIEW_PARAM);
  // What the project opened on with no view asked for is held while it stays open: setting or clearing a default, or
  // another person's project default read on the window's return, never moves the view on screen. A held saved view that
  // is gone is resolved again.
  const held = useRef<{ readonly projectId: string; readonly id: string } | null>(null);
  const stillOpens = (id: string): boolean =>
    isStandardId(id) || views.some((view) => view.id === id);
  if (read !== undefined && (held.current?.projectId !== projectId || !stillOpens(held.current.id)))
    held.current = { projectId, id: openingId(read) };
  const opening = held.current?.projectId === projectId ? held.current.id : openingId(read);
  const savedAsked = asked !== null && ID.test(asked);
  const askedView = savedAsked ? views.find((view) => view.id === asked) : undefined;
  // A saved view, or the default (which may be one), waits for the list rather than drawing List and jumping.
  const pending = saved === 'loading' && (savedAsked || asked === null);
  const unavailable = savedAsked && saved === 'ready' && askedView === undefined;
  const currentId =
    asked !== null && isStandardId(asked)
      ? asked
      : askedView !== undefined
        ? askedView.id
        : savedAsked
          ? standardView('list').id
          : opening;
  const current = views.find((view) => view.id === currentId);
  const kind: ShippedViewKind = current?.kind ?? (isStandardId(currentId) ? currentId : 'list');

  // The view's own state, its clauses read against what the project holds: a clause dropped is never a change.
  // A List's columns are its own (`cols=`, `w=`, D-433); a List view saved before the model keeps its new columns hidden.
  const list = kind === 'list';
  const baseRaw =
    current?.definition == null ? PLAIN_STATE : stateOfDefinition(current.definition, list);
  const shownRaw = stateIn(search, baseRaw, list);
  const knownOf = useCallback(
    (state: ViewState): { readonly state: ViewState; readonly dropped: boolean } => {
      if (known === null) return { state, dropped: false };
      // A field since deleted is passed over without a word (D-457 point 11); a status or a label gone is said.
      const fielded =
        known.fields === undefined || known.fields === null
          ? state
          : knownFields(state, known.fields);
      const kept = knownFilter(fielded.filter, known);
      return {
        state: kept.dropped ? { ...fielded, filter: kept.filter } : fielded,
        dropped: kept.dropped,
      };
    },
    [known],
  );
  const base = useStable(knownOf(baseRaw).state);
  const shownKnown = knownOf(shownRaw);
  const state = useStable(shownKnown.state);
  const modified = !pending && isModified(base, state, list);

  const go = useCallback(
    (changes: Readonly<Record<string, string | null>>, replace = false): void => {
      navigate(addressWith(pathname, search, changes), { replace });
    },
    [navigate, pathname, search],
  );
  const change = useCallback(
    (next: ViewState): void => {
      go(addressOf(base, next, list), true);
    },
    [go, base, list],
  );

  // A filter that names what the project no longer holds: said once, and the address put right where it named it.
  const saidDropped = useRef<string | null>(null);
  useEffect(() => {
    if (!shownKnown.dropped) {
      saidDropped.current = null;
      return;
    }
    if (saidDropped.current === currentId) return;
    saidDropped.current = currentId;
    show({ tone: 'error', message: t('projects.toolbar.filterDropped') });
    if (known !== null && knownFilter(filterIn(search), known).dropped)
      go(addressOf(base, state, list), true);
  }, [shownKnown.dropped, currentId, known, search, base, state, show, t, go, list]);

  // A view the person cannot open: the default instead, said once, its parameters gone with it.
  const openingName = nameOf(t, views, opening);
  useEffect(() => {
    if (!unavailable) return;
    show({ tone: 'error', message: t('projects.views.unavailable', { name: openingName }) });
    go({ [VIEW_PARAM]: null, ...CLEARED_STATE }, true);
  }, [unavailable, openingName, show, t, go]);

  // An address naming a view that is not one (an old or mistyped link) opens the default, as before.
  const unknown = asked !== null && !isStandardId(asked) && !savedAsked;
  useEffect(() => {
    if (unknown) go({ [VIEW_PARAM]: null }, true);
  }, [unknown, go]);

  // This device's old density becomes the standard List's, once (plan PR 5c, review N5): the first standard List shown after the
  // release carries it in its address, which is where that List keeps its density. A saved view, a Board and a link that names
  // a density are not it; nor is an address still being put right by the effects above, which would write over this one.
  const standardList = currentId === standardView('list').id;
  const namesDensity = new URLSearchParams(search).has('density');
  const addressSettled = !pending && !unavailable && !unknown && !shownKnown.dropped;
  useEffect(() => {
    if (!addressSettled || !standardList || namesDensity) return;
    const carried = takeCarriedListDensity();
    if (carried !== null) go({ density: carried }, true);
  }, [addressSettled, standardList, namesDensity, go]);

  // A tab's link is the view alone, so the item opened or closed in the panel draws no tab again (D-369); choosing a view
  // keeps the panel open on the item it shows.
  const hrefOf = useCallback(
    (id: string): string =>
      id === opening
        ? pathname
        : `${pathname}?${new URLSearchParams({ [VIEW_PARAM]: id }).toString()}`,
    [opening, pathname],
  );
  const latestSearch = useRef(search);
  latestSearch.current = search;
  const goTo = useCallback(
    (id: string): void => {
      onLeave(currentId, id, orderRef.current);
      const item = new URLSearchParams(latestSearch.current).get(ITEM);
      const to = hrefOf(id);
      navigate(item === null ? to : `${to}${to.includes('?') ? '&' : '?'}${ITEM}=${item}`);
    },
    [onLeave, currentId, navigate, hrefOf],
  );

  const viewOf = useCallback(
    (id: string): BarView | undefined => views.find((view) => view.id === id),
    [views],
  );
  const { failed, nameProblem } = useViewRefusals(views);
  const reset = useCallback((): void => {
    go(CLEARED_STATE, true);
  }, [go]);
  const { save, afterSave, settling } = useViewSave({
    current,
    currentId,
    state,
    writes,
    failed,
    go,
  });
  const { sayMade, finishRename } = useMadeView({ viewOf, writes, failed, setRenaming });
  const { create, duplicate, make } = useViewMakes({
    views,
    viewOf,
    state,
    writes,
    failed,
    goTo,
    setRenaming,
    sayMade,
  });
  const { setDefault, share, partIds, reorder, move, remove } = useViewPlacing({
    views,
    currentId,
    pathname,
    navigate,
    orderRef,
    writes,
    failed,
  });

  const tabs = useMemo(
    (): readonly BarTab[] => [
      ...PROJECT_VIEWS.map((view) => ({
        id: view.id,
        label: t(view.label),
        glyph: view.glyph,
        href: hrefOf(view.id),
        part: 'standard' as const,
      })),
      ...views.map((view) => ({
        id: view.id,
        label: view.name,
        glyph: standardView(view.kind).glyph,
        href: hrefOf(view.id),
        part: view.visibility,
      })),
    ],
    [views, t, hrefOf],
  );

  const sharedBy = useCallback(
    (userId: string | null): string => {
      const name = userId === null ? null : nameOfPerson(userId);
      return name === null
        ? t('projects.views.sharedWithProject')
        : t('projects.views.sharedBy', { name });
    },
    [nameOfPerson, t],
  );

  const menuOf = useCallback(
    (id: string): React.ReactNode => {
      const view = viewOf(id);
      const mine = read?.defaults.mine;
      const projects = read?.defaults.project;
      const isChoice = (choice: typeof mine): boolean =>
        choice != null && ('kind' in choice ? choice.kind === id : choice.viewId === id);
      const owner =
        view === undefined
          ? t('projects.views.standard')
          : view.visibility === 'personal'
            ? t('projects.views.onlyYou')
            : view.createdBy === user.id
              ? t('projects.views.sharedByYou')
              : sharedBy(view.createdBy);
      const changeable = view !== undefined && mayChange(view, rights);
      const ids = view === undefined ? [] : partIds(view.visibility);
      const at = view === undefined ? -1 : ids.indexOf(view.id);
      const ordering = view !== undefined && mayReorder(view.visibility, rights);
      // A view alone in its part has nowhere to go: no Move at all, rather than two that do nothing.
      const movable = ordering && at !== -1 && ids.length > 1;
      const forProject = mayDefaultForProject(view ?? (isStandardId(id) ? id : 'list'), rights);
      return (
        <>
          <MenuOwner
            words={owner}
            glyph={view === undefined ? 'layers' : view.visibility === 'shared' ? 'people' : 'lock'}
          />
          {changeable ? (
            <WorkMenuItem
              glyph="edit"
              shortcut="F2"
              onSelect={() => {
                setRenaming(id);
              }}
            >
              {t('projects.views.rename')}
            </WorkMenuItem>
          ) : view !== undefined && rights.write ? (
            <WorkMenuItem glyph="edit" disabled description={t('projects.views.whyChange')}>
              {t('projects.views.rename')}
            </WorkMenuItem>
          ) : null}
          {rights.write ? (
            <WorkMenuItem glyph="copy" onSelect={() => void duplicate(id)}>
              {t('projects.views.duplicate')}
            </WorkMenuItem>
          ) : null}
          <WorkMenuItem
            glyph="link"
            onSelect={() => {
              const params = new URLSearchParams({ [VIEW_PARAM]: id });
              copy(
                `${window.location.origin}${pathname}?${params.toString()}`,
                t('projects.views.linkCopied'),
              );
            }}
          >
            {t('projects.views.copyLink')}
          </WorkMenuItem>
          {rights.write ? (
            <>
              <WorkMenuSeparator />
              <WorkMenuChoice
                toggle
                mark={<WorkGlyph name="home" className="text-ink-tertiary" />}
                checked={isChoice(mine)}
                onSelect={() => {
                  setDefault('me', id, !isChoice(mine));
                }}
                description={t('projects.views.myDefaultHint')}
              >
                {t('projects.views.myDefault')}
              </WorkMenuChoice>
              {forProject ? (
                <WorkMenuChoice
                  toggle
                  mark={<WorkGlyph name="flag" className="text-ink-tertiary" />}
                  checked={isChoice(projects)}
                  onSelect={() => {
                    setDefault('project', id, !isChoice(projects));
                  }}
                  description={t('projects.views.projectDefaultHint')}
                >
                  {t('projects.views.projectDefault')}
                </WorkMenuChoice>
              ) : !rights.leads && view?.visibility !== 'personal' ? (
                // A personal view is never a project's default, whoever asks: nothing to explain there.
                <WorkMenuItem
                  glyph="flag"
                  disabled
                  description={t('projects.views.whyProjectDefault')}
                >
                  {t('projects.views.projectDefault')}
                </WorkMenuItem>
              ) : null}
            </>
          ) : null}
          {view !== undefined && mayShare(view, rights) ? (
            <WorkMenuItem
              glyph={view.visibility === 'personal' ? 'people' : 'lock'}
              onSelect={() => {
                share(view);
              }}
            >
              {t(
                view.visibility === 'personal' ? 'projects.views.share' : 'projects.views.unshare',
              )}
            </WorkMenuItem>
          ) : null}
          {movable ? (
            <>
              <WorkMenuSeparator />
              <WorkMenuItem
                glyph="arrow-left"
                disabled={at === 0}
                onSelect={() => {
                  move(view, -1);
                }}
              >
                {t('projects.views.moveLeft')}
              </WorkMenuItem>
              <WorkMenuItem
                glyph="arrow-right"
                disabled={at === ids.length - 1}
                onSelect={() => {
                  move(view, 1);
                }}
              >
                {t('projects.views.moveRight')}
              </WorkMenuItem>
            </>
          ) : view !== undefined && rights.write && !ordering ? (
            <>
              <WorkMenuSeparator />
              <WorkMenuItem glyph="move" disabled description={t('projects.views.whyOrder')}>
                {t('projects.views.move')}
              </WorkMenuItem>
            </>
          ) : null}
          {changeable ? (
            <>
              <WorkMenuSeparator />
              <WorkMenuItem
                glyph="trash"
                danger
                onSelect={() => {
                  remove(view);
                }}
              >
                {t('projects.views.delete')}
              </WorkMenuItem>
            </>
          ) : view !== undefined && rights.write ? (
            <>
              <WorkMenuSeparator />
              <WorkMenuItem glyph="trash" disabled description={t('projects.views.whyChange')}>
                {t('projects.views.delete')}
              </WorkMenuItem>
            </>
          ) : null}
        </>
      );
    },
    [
      viewOf,
      read,
      t,
      user.id,
      sharedBy,
      rights,
      partIds,
      duplicate,
      copy,
      pathname,
      setDefault,
      share,
      move,
      remove,
    ],
  );

  const mayAdd = rights.write && saved === 'ready';
  const changes = useMemo((): BarChanges | null => {
    if (!modified && settling === null) return null;
    // A view a later build saved with what this one cannot draw is never saved over: Save writes only what is shown (D-431).
    const ownable = current?.definition != null && !current.newer && mayChange(current, rights);
    return {
      onReset: reset,
      ...(current?.newer === true ? { newer: true } : {}),
      ...(ownable ? { onSave: save, afterSave } : {}),
      ...(mayAdd
        ? {
            onSaveAsNew: (): void => {
              setAdding('save');
            },
          }
        : {}),
    };
  }, [modified, settling, current, rights, reset, save, afterSave, mayAdd]);

  // The hint comes once, at the moment it answers something: the first time a person with no view of their own changes one,
  // so it never stands over the controls of somebody only reading the project.
  // While the project has only its standard views, the line under the bar says how a view of one's own is made (D-389), and
  // stays while a view is changed, so the controls never move under the pointer; the first-use note is then not needed.
  // While the saved views are read it stands already, as it will for most projects, so the toolbar and the view under it do
  // not drop by its line when they land (D-441); a project with views of its own then takes it away. Who may make one decides
  // it, and until the project is read that is a member (`hintFor`).
  const emptyHint = hintFor && (saved === 'loading' || (saved === 'ready' && views.length === 0));
  const firstUse =
    mayAdd &&
    modified &&
    !emptyHint &&
    !hintSeen &&
    !views.some((view) => view.createdBy === user.id);
  orderRef.current = tabs.map((tab) => tab.id);
  const { refetch } = query;
  // One object while nothing it shows changes: the screen draws again for an item's change, the bar does not (D-369).
  const bar = useMemo(
    (): ViewBarProps => ({
      tabs,
      currentId,
      changes,
      saved,
      onRetry: () => void refetch(),
      onChoose: goTo,
      onReach: (id): void => {
        void preloadView(standardView(viewOf(id)?.kind ?? (isStandardId(id) ? id : 'list')));
      },
      menuOf: saved === 'none' ? null : menuOf,
      newView: mayAdd
        ? (mode): React.ReactNode => (
            <NewView
              projectId={projectId}
              mode={mode}
              kinds={PROJECT_VIEWS}
              kind={kind}
              modified={modified}
              leads={rights.leads}
              problem={(ask) => nameProblem(ask.name, ask.visibility, ask.id)}
              onCreate={create}
              onClose={() => {
                setAdding(null);
              }}
            />
          )
        : null,
      adding,
      onAdding: setAdding,
      onMake: make,
      hint: firstUse
        ? {
            onDismiss: (): void => {
              markSeen(user.id);
              setHintSeen(true);
            },
          }
        : null,
      rename: {
        id: renaming,
        may: (id): boolean => {
          const view = viewOf(id);
          return view !== undefined && mayChange(view, rights);
        },
        start: setRenaming,
        problem: (id, name): string | null => {
          const view = viewOf(id);
          return view === undefined ? null : nameProblem(name, view.visibility, id);
        },
        finish: finishRename,
      },
      reorder: {
        may: (part: BarPart) => part !== 'standard' && mayReorder(part, rights),
        onReorder: (part, ids): void => {
          if (part !== 'standard') reorder(part, ids);
        },
      },
    }),
    [
      tabs,
      currentId,
      changes,
      saved,
      refetch,
      goTo,
      viewOf,
      menuOf,
      mayAdd,
      kind,
      modified,
      rights,
      nameProblem,
      create,
      adding,
      make,
      firstUse,
      user.id,
      renaming,
      finishRename,
      reorder,
    ],
  );

  return { pending, kind, currentId, state, change, bar, changes, emptyHint };
};

/**
 * The same object while its value is the same: what the screen memoises its toolbar on. A new value keeps each part that did
 * not change, so a new grouping leaves the sort, the columns and the filter the same objects, and the List sorts nothing again
 * for it (D-445).
 */
const useStable = <T extends object>(value: T): T => {
  const held = useRef(value);
  const key = JSON.stringify(value);
  const heldKey = useRef(key);
  if (heldKey.current !== key) {
    heldKey.current = key;
    held.current = sharingParts(held.current, value);
  }
  return held.current;
};
