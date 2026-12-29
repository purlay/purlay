/**
 * Fikirler, the place of ideas in Projects (D-450, D-451, D-452; approved design): its head with New idea (C), the tabs
 * Bekleyen and Kararlar, the filters (kind, source) and the order, the tab's ideas in their groups, the open idea's panel and
 * the capture dialog. Everything that is on the screen is on its address (`?tab`, `?sort`, `?kind`, `?source`, `?idea`,
 * `?new=idea`), so a notice, a link or Back opens what it names. A guest has no such place: the address says it is not theirs.
 *
 * Its single keys follow the place (D-452): C captures anywhere on the screen; a digit on a row is a step of its score; in the
 * panel J and K walk the list, Y, S and H open the decision. Never while typing, never with a modifier (`keys.ts`).
 */
import type { Idea, IdeaLevel } from '@purlay/types';
import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useMembers } from '../../../data/queries';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { useRoute } from '../../../router/router-provider';
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { cn } from '../../../ui/cn';
import { isNowhere } from '../../../ui/focus-home';
import { NarrowPortContext, usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { ideaKeyFrom, typingAt, type IdeaKeyPlace } from '../keys';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { WorkButton } from '../parts/work-button';
import { PageHead } from '../../../ui/page-head';
import { WorkPage } from '../parts/work-page';
import { SkeletonBar, SkeletonRows, WorkError, WorkState } from '../parts/work-states';
import { IdeaCapture } from './idea-capture';
import type { DecisionValue } from './idea-decision';
import { IdeaPanel } from './idea-panel';
import { IdeaFilters, IdeaTabs } from './ideas-controls';
import { IdeasList } from './ideas-list';
import { useIdeaActions } from './ideas-actions';
import { useDecidesIdeas, useSeesIdeas } from './ideas-api';
import {
  draftOf,
  completeScore,
  groupsOf,
  ideasSearch,
  isFiltered,
  isListTab,
  neighbourOf,
  onTab,
  readIdeasAddress,
  rowOrder,
  stepFrom,
  stepOfDigit,
  withStep,
  type IdeaTab,
  type IdeasAddress,
  type ScoreAxis,
} from './ideas-model';
import { useIdeaList } from './ideas-queries';
import { lifecycleGroupsOf, lifecycleOrder } from './lifecycle-model';

/** Each its own chunk: the road when its tab opens, the review when a session does. */
const LifecycleView = lazy(() => import('./lifecycle-view'));
const ReviewSession = lazy(() => import('./review-session'));

/** Its own chunk: the pickers and the preview load when an idea is turned into work, not with the list. */
const ConvertDialog = lazy(() => import('./convert-dialog'));

/** The open panel's heading, where the focus lands when the convert dialog is done (spec §6). */
const focusPanelHeading = (): void => {
  const heading = document.querySelector('[data-idea-panel]')?.getAttribute('aria-labelledby');
  if (heading !== null && heading !== undefined) document.getElementById(heading)?.focus();
};

/** Where a key landed: an idea's row, the open panel (or nowhere, while it is open), or the screen. */
const keyPlaceOf = (
  target: EventTarget | null,
  open: boolean,
): { readonly place: IdeaKeyPlace; readonly ideaId: string | null } => {
  const element = target instanceof Element ? target : null;
  const row = element?.closest<HTMLElement>('[data-idea-row]');
  if (row !== null && row !== undefined && row === element)
    return { place: 'row', ideaId: row.dataset['ideaRow'] ?? null };
  if (
    open &&
    (element === null || element === document.body || element.closest('[data-idea-panel]') !== null)
  )
    return { place: 'panel', ideaId: null };
  return { place: 'screen', ideaId: null };
};

const focusRow = (ideaId: string): boolean => {
  const row = document.querySelector<HTMLElement>(`[data-idea-row="${CSS.escape(ideaId)}"]`);
  focusOnArrival(row);
  return row !== null;
};

const IdeasScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const sees = useSeesIdeas();
  if (sees) return <IdeasPlace />;
  return (
    <WorkPage title={t('projects.ideas.title')}>
      <PageHead title={t('projects.ideas.title')} />
      <WorkState
        className="mt-6"
        glyph="lock"
        title={t('projects.ideas.guest.title')}
        body={t('projects.ideas.guest.body')}
      />
    </WorkPage>
  );
};

export default IdeasScreen;

const IdeasPlace = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { pathname, search, navigate } = useRoute();
  const address = useMemo(() => readIdeasAddress(search), [search]);
  const go = useCallback(
    (next: IdeasAddress, replace = false): void => {
      navigate(`${pathname}${ideasSearch(next)}`, { replace });
    },
    [navigate, pathname],
  );
  const list = useIdeaList(address);
  const members = useMembers(workspace.id).data;
  const describe = useDescribeFailure();
  const decides = useDecidesIdeas();
  const actions = useIdeaActions();
  const singleKeys = useSingleKeys();
  const phone = usePhone(useContext(NarrowPortContext));
  const ideas = useMemo(() => list.data?.pages.flatMap((page) => page.data) ?? [], [list.data]);
  const listTab = isListTab(address.tab) ? address.tab : null;
  const groups = useMemo(
    () => (listTab === null ? [] : groupsOf(listTab, ideas)),
    [listTab, ideas],
  );
  const road = useMemo(() => (listTab === null ? lifecycleGroupsOf(ideas) : []), [listTab, ideas]);
  const order = useMemo(
    () => (listTab === null ? lifecycleOrder(road) : rowOrder(groups)),
    [listTab, road, groups],
  );
  // The idea it was asked on goes with it: J, K or another row never carry a step to an idea nobody pressed a digit on.
  const [askedStep, setAskedStep] = useState<{
    readonly ideaId: string;
    readonly axis: ScoreAxis;
    readonly level: IdeaLevel;
  } | null>(null);
  const [askedDecision, setAskedDecision] = useState<DecisionValue | null>(null);
  const [focusNext, setFocusNext] = useState<string | null>(null);
  const newIdea = useRef<HTMLButtonElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  /** Where the person is now, null once they have left: what is answered late reads this, not where it was asked from. */
  const addressNow = useRef<IdeasAddress | null>(address);
  useLayoutEffect(() => {
    addressNow.current = address;
    return (): void => {
      addressNow.current = null;
    };
  }, [address]);

  const open = useCallback(
    (ideaId: string): void => {
      go({ ...address, ideaId, capture: false, convert: false });
    },
    [go, address],
  );
  const capture = useCallback((): void => {
    go({ ...address, capture: true });
  }, [go, address]);

  // A row asked to take the focus (the panel closed, a decision moved on, an Undo brought one back): once it is drawn.
  useEffect(() => {
    if (focusNext === null || !order.includes(focusNext)) return;
    if (focusRow(focusNext)) setFocusNext(null);
  }, [focusNext, order]);

  // The screen's single keys (D-452); while a review covers it, the session's card takes its own (`review-session.tsx`).
  const reviewing = address.review;
  useEffect(() => {
    if (reviewing) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      // The convert dialog over the screen takes no single key: Y on its shape card is not a decision.
      if (address.convert || typingAt(event.target)) return;
      const { place, ideaId } = keyPlaceOf(event.target, address.ideaId !== null);
      const asked = ideaKeyFrom(event, place, singleKeys.allowed);
      if (asked === null) return;
      if (asked.kind === 'capture') {
        event.preventDefault();
        capture();
        return;
      }
      if (asked.kind === 'score') {
        const step = stepOfDigit(asked.digit);
        if (step === null) return;
        if (place === 'panel' && address.ideaId !== null) {
          // In the open panel the step goes to its evaluation, which sends the score once all three are chosen.
          event.preventDefault();
          setAskedStep({ ideaId: address.ideaId, ...step });
          return;
        }
        const idea = ideas.find((each) => each.id === ideaId);
        if (idea === undefined || idea.state.status === 'merged') return;
        event.preventDefault();
        const complete = completeScore(withStep(draftOf(idea), step.axis, step.level));
        if (complete !== null) {
          void actions.score(idea, complete);
          return;
        }
        // Not scored yet: its panel opens with the step chosen, for the other two.
        setAskedStep({ ideaId: idea.id, ...step });
        open(idea.id);
        return;
      }
      const current = address.ideaId;
      if (current === null) return;
      if (asked.kind === 'step') {
        event.preventDefault();
        const next = stepFrom(order, current, asked.by);
        if (next !== null) open(next);
        return;
      }
      if (!decides) return;
      event.preventDefault();
      setAskedDecision(asked.value);
    };
    document.addEventListener('keydown', onKeyDown);
    return (): void => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [
    reviewing,
    address.ideaId,
    address.convert,
    ideas,
    order,
    decides,
    actions,
    capture,
    open,
    singleKeys.allowed,
  ]);

  /**
   * Where the focus goes when the panel gives it up: the row asked for when it is drawn; else (an idea opened from a notice
   * that this tab does not list, the last idea decided) the first row, or New idea when there is none. Never the body.
   */
  const focusAfter = (ideaId: string | null, leaving: string | null = null): void => {
    if (ideaId !== null && order.includes(ideaId)) {
      setFocusNext(ideaId);
      return;
    }
    setFocusNext(null);
    // Never the idea that is leaving the tab: its row is still drawn until the list is read again, then gone with the focus.
    const fallback = order.find((each) => each !== ideaId && each !== leaving);
    requestAnimationFrame(() => {
      if (fallback !== undefined && focusRow(fallback)) return;
      newIdea.current?.focus();
    });
  };

  const closePanel = (): void => {
    const was = address.ideaId;
    setAskedStep(null);
    go({ ...address, ideaId: null });
    focusAfter(was);
  };

  const review = (): void => {
    go({ ...address, review: true, ideaId: null, capture: false });
  };
  const endReview = (next: IdeasAddress): void => {
    go(next);
    // The session gave the focus up: the button that opened it takes it back, never the body.
    requestAnimationFrame(() => {
      if (
        !(document.activeElement instanceof HTMLElement) ||
        document.activeElement === document.body
      )
        reviewButton.current?.focus();
    });
  };

  const head = (
    <PageHead
      title={t('projects.ideas.title')}
      actions={
        <>
          <WorkButton
            ref={reviewButton}
            height="primary"
            glyph="review"
            press="grown"
            onClick={review}
          >
            {t('projects.ideas.review.open')}
          </WorkButton>
          <WorkButton
            ref={newIdea}
            tier="primary"
            height="primary"
            glyph="plus"
            press="grown"
            aria-keyshortcuts={singleKeys.shown('C')}
            onClick={capture}
          >
            {t('projects.ideas.new')}
          </WorkButton>
        </>
      }
    />
  );

  const more = list.hasNextPage
    ? {
        loading: list.isFetchingNextPage,
        onMore: (): void => {
          void list.fetchNextPage();
        },
      }
    : null;
  // The panel open beside the road at a desk: the road gives it its room, and its rows say their stage in words (S9).
  const beside = listTab === null && address.ideaId !== null && !phone;

  let body: React.ReactNode;
  if (list.isPending) body = <IdeasWaiting />;
  else if (list.isError && ideas.length === 0)
    body = (
      <WorkError
        className="mt-4"
        title={t('projects.ideas.error.title')}
        body={describe(list.error)}
        retryLabel={t('common.retry')}
        failure={list.error}
        onRetry={() => void list.refetch()}
      />
    );
  else if (listTab === null ? road.length === 0 : groups.length === 0)
    body = (
      <IdeasEmpty
        tab={address.tab}
        filtered={isFiltered(address)}
        onCapture={capture}
        onClear={(): void => {
          go({ ...address, kind: null, source: null }, true);
        }}
      />
    );
  else if (listTab === null)
    body = (
      <Suspense fallback={<IdeasWaiting />}>
        <LifecycleView
          ideas={ideas}
          groups={road}
          address={address}
          slug={workspace.slug}
          beside={beside}
          whole={!list.hasNextPage}
          more={more}
        />
      </Suspense>
    );
  else
    body = (
      <IdeasList
        groups={groups}
        address={address}
        slug={workspace.slug}
        members={members}
        whole={!list.hasNextPage}
        more={more}
      />
    );

  return (
    <WorkPage
      title={t('projects.ideas.title')}
      overlays={
        address.review ? (
          <Suspense fallback={null}>
            <ReviewSession
              members={members}
              onClose={() => {
                endReview({ ...address, review: false });
              }}
              onToDecided={() => {
                endReview(onTab(address, 'decided'));
              }}
            />
          </Suspense>
        ) : address.ideaId === null ? null : (
          <IdeaPanel
            key="idea-panel"
            ideaId={address.ideaId}
            members={members}
            stepFrom={(by) =>
              address.ideaId === null ? null : stepFrom(order, address.ideaId, by)
            }
            onOpen={open}
            onClose={closePanel}
            onDecided={(idea: Idea) => {
              // Decided from Bekleyen, it leaves the tab: the focus goes on to the next idea; in Kararlar it stays.
              // Answered late, it moves nobody who is no longer at this idea: gone from Ideas, on another idea, back on the
              // list, in a review or writing a new one (#2248, #2270).
              const now = addressNow.current;
              if (now?.tab !== 'awaiting' || now.review || now.capture) return;
              if (now.ideaId !== null && now.ideaId !== idea.id) return;
              // Back on the list, only a focus on the row that leaves, or nowhere at all, goes on to the next one.
              const focus = document.activeElement;
              const free =
                focus === document.body || focus?.getAttribute('data-idea-row') === idea.id;
              if (now.ideaId === null && !free) return;
              setAskedStep(null);
              if (now.ideaId !== null) go({ ...now, ideaId: null });
              focusAfter(neighbourOf(order, idea.id), idea.id);
            }}
            onUndone={(idea: Idea) => {
              setFocusNext(idea.id);
            }}
            askedStep={askedStep?.ideaId === address.ideaId ? askedStep : null}
            onAskedStepDone={() => {
              setAskedStep(null);
            }}
            askedDecision={askedDecision}
            onAskedDone={() => {
              setAskedDecision(null);
            }}
            onConvert={() => {
              go({ ...address, convert: true });
            }}
          />
        )
      }
    >
      {/* Beside the panel the road keeps clear of it, so no row runs under it. */}
      <div style={beside ? { marginRight: 'var(--size-item-panel)' } : undefined}>
        {head}
        <IdeaTabs address={address} />
        {/* Fikirden ürüne is every idea on its road: no filter, no order to choose. */}
        {listTab === null ? null : (
          <IdeaFilters
            address={address}
            onChange={(next) => {
              go(next, true);
            }}
          />
        )}
        {body}
      </div>
      {address.capture ? (
        <IdeaCapture
          onClose={() => {
            go({ ...address, capture: false }, true);
            // Opened by C with the focus nowhere, the dialog has nothing to give it back to: New idea takes it.
            requestAnimationFrame(() => {
              if (isNowhere()) newIdea.current?.focus();
            });
          }}
          onOpen={(idea) => {
            open(idea.id);
          }}
        />
      ) : null}
      {address.convert && address.ideaId !== null ? (
        <Suspense fallback={null}>
          <ConvertDialog
            ideaId={address.ideaId}
            onClose={() => {
              go({ ...address, convert: false }, true);
            }}
            onConverted={() => {
              go({ ...address, convert: false }, true);
            }}
            returnFocus={focusPanelHeading}
          />
        </Suspense>
      ) : null}
    </WorkPage>
  );
};

/** The list while it is read: its frame, the column names' band, a group's heading and rows, where they will stand. */
const IdeasWaiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      className={cn(
        TABLE_FRAME,
        'mt-4 max-phone:-mx-4 max-phone:rounded-none max-phone:border-x-transparent',
      )}
    >
      <div aria-hidden="true" className={cn('h-9 max-phone:hidden', TABLE_HEAD)} />
      <div aria-hidden="true" className="flex min-h-12 items-center px-4">
        <SkeletonBar className="w-24" />
      </div>
      <SkeletonRows label={t('projects.ideas.loading')} />
    </div>
  );
};

const EMPTY_GLYPH = { awaiting: 'idea', decided: 'check', lifecycle: 'trend' } as const;

const IdeasEmpty = ({
  tab,
  filtered,
  onCapture,
  onClear,
}: {
  readonly tab: IdeaTab;
  readonly filtered: boolean;
  readonly onCapture: () => void;
  readonly onClear: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (filtered)
    return (
      <WorkState
        className="mt-4"
        glyph="filter"
        title={t('projects.ideas.empty.filtered')}
        body={t('projects.ideas.empty.filteredBody')}
        actions={<WorkButton onClick={onClear}>{t('projects.ideas.empty.clear')}</WorkButton>}
      />
    );
  return (
    <WorkState
      className="mt-4"
      glyph={EMPTY_GLYPH[tab]}
      title={t(`projects.ideas.empty.${tab}`)}
      body={t(`projects.ideas.empty.${tab}Body`)}
      {...(tab !== 'decided'
        ? {
            actions: (
              <WorkButton tier="primary" glyph="plus" press="grown" onClick={onCapture}>
                {t('projects.ideas.new')}
              </WorkButton>
            ),
          }
        : {})}
    />
  );
};
