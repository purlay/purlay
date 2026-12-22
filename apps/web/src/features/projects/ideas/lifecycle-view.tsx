/**
 * Fikirden ürüne, the road from idea to product (D-450 §8, approved design): one ratio bar with a segment per stage and its
 * counts, then the road's table, a row per idea under its group (Yayında by release, Yolda, Bekliyor, Durdu, Birleşti), each
 * row its title and key, the six steps it passed with the day each was reached, and its outcome (the release and in how many
 * days, the release it is headed for, its decision), and under the outcome the work it became, a link of its own drawn over the
 * row's. With the panel open beside it, or on a phone, a row says its stage in words instead of the six steps. A row opens the
 * idea's panel; a merged idea's row opens the idea it went into. Read off
 * `ideaStage` over each idea's work (`lifecycle-model.ts`); the stage is never stored.
 */
import { ideaKey, type Idea } from '@purlay/types';
import { useMemo, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { ItemReference } from '../../content/references/item-reference';
import { longDay, shortDay } from '../health-words';
import { pillLook, type Hue } from '../parts/pill';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { WorkButton } from '../parts/work-button';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { useWorkspaceDays } from '../workspace-days';
import { KindGlyph } from './idea-marks';
import {
  daysToShip,
  pathOf,
  stageCounts,
  type LifecycleGroup,
  type LifecycleGroupId,
} from './lifecycle-model';
import { decisionOf, ideasSearch, TRACE_STEPS, traceOf, type IdeasAddress } from './ideas-model';

const GROUP_GLYPH: Readonly<Record<LifecycleGroupId, WorkGlyphName>> = {
  shipped: 'tag',
  way: 'arrow-right',
  waiting: 'tray',
  stopped: 'ban',
  merged: 'layers',
};

const ROW = '[data-idea-row]';

/** The arrows among the rows, as Bekleyen's list moves them: the focus moves, the row Tab reaches with it. */
const moveFocus = (event: React.KeyboardEvent<HTMLElement>): void => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const from = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(ROW) : null;
  if (from === null) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ROW)];
  const at = rows.indexOf(from);
  const to =
    event.key === 'Home'
      ? rows[0]
      : event.key === 'End'
        ? rows.at(-1)
        : rows[at + (event.key === 'ArrowDown' ? 1 : -1)];
  event.preventDefault();
  to?.focus();
};

/** The columns at a desk, shared by the head and the rows so they line up. */
const COL = {
  idea: 'w-1/4 shrink-0',
  step: 'min-w-0 flex-1',
  result: 'flex w-col-progress shrink-0 items-center justify-end gap-2',
} as const;

interface LifecycleViewProps {
  readonly ideas: readonly Idea[];
  readonly groups: readonly LifecycleGroup[];
  readonly address: IdeasAddress;
  readonly slug: string;
  /** The panel is open beside the road: its rows say their stage in words. */
  readonly beside: boolean;
  /** Every page is here: the counts are whole. */
  readonly whole: boolean;
  readonly more: { readonly loading: boolean; readonly onMore: () => void } | null;
}

/** Its own chunk, loaded when the tab opens (`ideas-screen.tsx`). */
const LifecycleView = ({
  ideas,
  groups,
  address,
  slug,
  beside,
  whole,
  more,
}: LifecycleViewProps): React.JSX.Element => {
  const { t } = useI18n();
  const keys = useMemo(() => new Map(ideas.map((idea) => [idea.id, idea.number])), [ideas]);
  const [focused, setFocused] = useState<string | null>(null);
  const drawn = (id: string | null): boolean =>
    id !== null && groups.some((group) => group.ideas.some((idea) => idea.id === id));
  const reachable = drawn(focused)
    ? focused
    : drawn(address.ideaId)
      ? address.ideaId
      : (groups[0]?.ideas[0]?.id ?? null);
  return (
    <>
      <StageRatio ideas={ideas} whole={whole} />
      <div
        className={cn(
          TABLE_FRAME,
          'mt-4 max-phone:-mx-4 max-phone:rounded-none max-phone:border-x-transparent',
        )}
      >
        <div
          aria-hidden="true"
          className={cn(
            'flex h-9 items-center gap-3 px-4 text-fine-loose font-medium whitespace-nowrap text-ink-secondary max-phone:hidden',
            TABLE_HEAD,
          )}
        >
          <span className={beside ? 'min-w-0 flex-1' : COL.idea}>
            {t('projects.ideas.column.idea')}
          </span>
          {beside ? null : (
            <span className="flex min-w-0 flex-6">
              {TRACE_STEPS.map((step) => (
                // A long step's name (Değerlendiriliyor) stands whole over its node, reaching a little past its column
                // into the short names beside it, never cut short or broken mid-word.
                <span
                  key={step}
                  className={cn(COL.step, 'flex justify-center overflow-visible whitespace-nowrap')}
                >
                  {t(`projects.ideas.stage.${step}`)}
                </span>
              ))}
            </span>
          )}
          <span className={cn(COL.result, 'justify-start')}>
            {t('projects.ideas.lifecycle.column.result')}
          </span>
        </div>
        <div
          onKeyDown={moveFocus}
          onFocus={(event) => {
            const row =
              event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(ROW) : null;
            const id = row?.dataset['ideaRow'];
            if (id !== undefined) setFocused(id);
          }}
        >
          {groups.map((group, index) => {
            const headingId = `lifecycle-group-${String(index)}`;
            return (
              <section
                // By the milestone, not its title: two projects may each have a v1.0.
                key={`${group.id}-${group.release?.itemId ?? ''}`}
                aria-labelledby={headingId}
                className="not-first:border-t-hairline border-table-divider"
              >
                <GroupHead group={group} headingId={headingId} whole={whole} />
                <ul
                  aria-labelledby={headingId}
                  className="m-0 list-none border-t-hairline border-table-divider p-0"
                >
                  {group.ideas.map((idea) => (
                    <LifecycleRow
                      key={idea.id}
                      idea={idea}
                      slug={slug}
                      address={address}
                      beside={beside}
                      intoKey={
                        idea.state.status === 'merged'
                          ? (keys.get(idea.state.mergedIntoId) ?? null)
                          : null
                      }
                      reachable={idea.id === reachable}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
        {more === null ? null : (
          <div className="flex justify-center border-t-hairline border-table-divider px-4 py-3">
            <WorkButton tier="ghost" disabled={more.loading} onClick={more.onMore}>
              {t(more.loading ? 'projects.ideas.loadingMore' : 'projects.ideas.more')}
            </WorkButton>
          </div>
        )}
      </div>
    </>
  );
};

export default LifecycleView;

/** One bar, a segment per step as wide as its count (a sliver for none), Yayında in green; the counts named under it. */
const StageRatio = ({
  ideas,
  whole,
}: {
  readonly ideas: readonly Idea[];
  readonly whole: boolean;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const counts = stageCounts(ideas);
  const counted = TRACE_STEPS.reduce((sum, step) => sum + counts[step], 0);
  return (
    <div className="mt-5">
      <div aria-hidden="true" className="flex h-1-5 gap-0-5">
        {TRACE_STEPS.map((step) => (
          <span
            key={step}
            // A step with none keeps a sliver, so the six are always there to read.
            style={{ flexGrow: Math.max(counts[step], counted === 0 ? 1 : counted / 40) }}
            className={cn(
              'block min-w-1 basis-0 rounded-pill trace-step-forced',
              step === 'shipped' ? 'bg-pill-green-dot' : 'bg-ink-faint',
            )}
          />
        ))}
      </div>
      <ol
        aria-label={t('projects.ideas.lifecycle.stages')}
        className="m-0 mt-2 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-meta text-ink-secondary"
      >
        {TRACE_STEPS.map((step) => (
          <li key={step}>
            <b
              className={cn(
                'font-semibold tabular-nums',
                step === 'shipped' ? 'text-pill-green-ink' : 'text-ink',
              )}
            >
              {format.number(counts[step])}
            </b>{' '}
            {t(`projects.ideas.stage.${step}`)}
          </li>
        ))}
      </ol>
      {whole ? null : (
        <p className="m-0 mt-1 text-meta text-ink-tertiary">
          {t('projects.ideas.lifecycle.partial', { count: ideas.length })}
        </p>
      )}
    </div>
  );
};

const GroupHead = ({
  group,
  headingId,
  whole,
}: {
  readonly group: LifecycleGroup;
  readonly headingId: string;
  readonly whole: boolean;
}): React.JSX.Element => {
  const { t, format, locale } = useI18n();
  const { dayOf } = useWorkspaceDays();
  const release = group.release;
  let note: string;
  if (group.id !== 'shipped') note = t(`projects.ideas.lifecycle.note.${group.id}`);
  else if (release?.finishedAt == null) note = t('projects.ideas.lifecycle.note.shipped');
  else
    note = t('projects.ideas.lifecycle.note.release', {
      day: longDay(locale, dayOf(release.finishedAt)),
    });
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2 max-phone:flex-wrap max-phone:gap-x-3 max-phone:gap-y-1">
      <h2 id={headingId} className={cn(pillLook('neutral', 'group'), 'm-0 font-medium')}>
        <WorkGlyph name={GROUP_GLYPH[group.id]} size="sm" />
        {release === null
          ? t(`projects.ideas.lifecycle.group.${group.id}`)
          : t('projects.ideas.lifecycle.group.release', { release: release.title })}
        {whole ? (
          <span className="ml-0-5 font-normal text-ink-tertiary tabular-nums">
            {format.number(group.ideas.length)}
          </span>
        ) : null}
      </h2>
      <span className="text-meta text-ink-tertiary">{note}</span>
    </div>
  );
};

const DECISION_HUE = { do: 'green', later: 'amber', no: 'red' } as const satisfies Record<
  string,
  Hue
>;
const DECISION_GLYPH = { do: 'check', later: 'clock', no: 'ban' } as const satisfies Record<
  string,
  WorkGlyphName
>;

/** A row's outcome: its release and in how many days, the release it is headed for, its decision, or where it went. */
const useOutcome = (
  idea: Idea,
  intoKey: number | null,
): { readonly node: React.ReactNode; readonly said: string } => {
  const { t, locale } = useI18n();
  const { zone } = useWorkspaceDays();
  const trace = traceOf(idea);
  const decision = decisionOf(idea);
  if (trace.stage === 'merged') {
    const said =
      intoKey === null
        ? t('projects.ideas.lifecycle.mergedElsewhere')
        : t('projects.ideas.lifecycle.mergedInto', { key: ideaKey(intoKey) });
    return {
      node: (
        <span className="inline-flex min-w-0 items-center gap-1 text-meta text-ink-secondary">
          <WorkGlyph name="arrow-right" size="xs" />
          <span className="truncate tabular-nums">
            {intoKey === null ? said : ideaKey(intoKey)}
          </span>
        </span>
      ),
      said,
    };
  }
  if (trace.stage === 'shipped') {
    const days = daysToShip(idea, zone);
    const dayWords =
      days === null
        ? ''
        : days === 0
          ? t('projects.ideas.lifecycle.sameDay')
          : t('projects.ideas.lifecycle.days', { count: days });
    const release = idea.release?.title ?? null;
    return {
      node: (
        <>
          {release === null ? null : (
            <span className={cn(pillLook('green', 'sm'), 'min-w-0')}>
              <WorkGlyph name="tag" size="xs" />
              <span className="truncate">{release}</span>
            </span>
          )}
          {dayWords === '' ? null : (
            <span className="text-meta whitespace-nowrap text-ink-secondary">{dayWords}</span>
          )}
        </>
      ),
      said: [release, dayWords].filter((each) => each !== null && each !== '').join(', '),
    };
  }
  if ((trace.stage === 'planned' || trace.stage === 'progress') && idea.release !== null)
    return {
      node: (
        <span className={cn(pillLook('neutral', 'sm'), 'min-w-0')}>
          <span className="truncate">{idea.release.title}</span>
        </span>
      ),
      said: idea.release.title,
    };
  if (decision !== null) {
    const words = t(`projects.ideas.decision.${decision.value}`);
    const later =
      decision.value === 'later'
        ? `, ${t('projects.ideas.decision.returnsOn', { day: shortDay(locale, decision.revisitOn) })}`
        : '';
    return {
      node: (
        <span className={pillLook(DECISION_HUE[decision.value], 'sm')}>
          <WorkGlyph name={DECISION_GLYPH[decision.value]} size="xs" />
          {words}
        </span>
      ),
      said: `${words}${later}`,
    };
  }
  return { node: null, said: '' };
};

const LifecycleRow = ({
  idea,
  slug,
  address,
  beside,
  intoKey,
  reachable,
}: {
  readonly idea: Idea;
  readonly slug: string;
  readonly address: IdeasAddress;
  readonly beside: boolean;
  readonly intoKey: number | null;
  readonly reachable: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const trace = traceOf(idea);
  // A merged idea's row opens the idea it went into, where its votes and followers are now.
  const opens = idea.state.status === 'merged' ? idea.state.mergedIntoId : idea.id;
  const stageWords =
    trace.tone === 'later'
      ? t('projects.ideas.decision.later')
      : t(`projects.ideas.stage.${trace.stage}`);
  const outcome = useOutcome(idea, intoKey);
  const [work] = idea.works;
  return (
    // The row's state is the line's, its work's link included, which is drawn over the row's and is never in it.
    <li
      className={cn(
        'relative not-first:border-t-hairline border-table-divider transition-colors duration-hover ease-standard',
        address.ideaId === opens
          ? 'bg-table-selected shadow-open-row hover:bg-table-selected-hover'
          : 'hover:bg-table-hover',
      )}
    >
      <Link
        to="projectsIdeas"
        params={{ slug }}
        search={ideasSearch({ ...address, ideaId: opens, capture: false }).slice(1)}
        data-idea-row={idea.id}
        tabIndex={reachable ? 0 : -1}
        aria-current={address.ideaId === opens ? 'true' : undefined}
        className={cn(
          'flex min-h-14 items-center gap-3 px-4 py-2 text-row text-ink no-underline focus-visible:-outline-offset-focus max-phone:flex-wrap max-phone:gap-y-1 max-phone:py-3',
          // Room at the row's foot for its work's link, under the outcome.
          work !== undefined && 'pb-9 max-phone:pb-10',
        )}
      >
        <span
          className={cn(
            beside ? 'min-w-0 flex-1' : COL.idea,
            'flex flex-col gap-0-5 max-phone:w-full max-phone:flex-none',
          )}
        >
          <span className="font-medium wrap-anywhere">{idea.title}</span>
          <span className="flex items-center gap-1-5 text-meta text-ink-tertiary">
            <KindGlyph kind={idea.detail.kind} size="sm" />
            <span className="tabular-nums">{ideaKey(idea.number)}</span>
            <VisuallyHidden>{t(`projects.ideas.kind.${idea.detail.kind}`)}, </VisuallyHidden>
            {/* The stage in words, where the six steps are not drawn: beside the panel, on a phone. */}
            <span
              className={cn(
                'ml-auto pl-2 text-ink-secondary',
                beside ? 'inline' : 'hidden max-phone:inline',
              )}
              aria-hidden="true"
            >
              {stageWords}
            </span>
          </span>
        </span>
        <VisuallyHidden>
          {outcome.said === ''
            ? stageWords
            : // The stage by its own name: a Sonra's outcome already says Sonra.
              t('projects.ideas.lifecycle.said', {
                stage: t(`projects.ideas.stage.${trace.stage}`),
                outcome: outcome.said,
              })}
        </VisuallyHidden>
        {beside ? null : <RoadTrack idea={idea} />}
        <span
          aria-hidden="true"
          className={cn(COL.result, 'max-phone:w-full max-phone:justify-start')}
        >
          {outcome.node}
        </span>
      </Link>
      {/* The work it became, a link of its own: under the outcome at a desk, at the row's start on a phone, where the outcome is. */}
      {work === undefined ? null : (
        <span className="absolute right-4 bottom-2 flex max-w-col-progress justify-end max-phone:right-auto max-phone:left-4 max-phone:bottom-3 max-phone:justify-start">
          <ItemReference
            id={work.itemId}
            label={t('projects.ideas.panel.work')}
            tabIndex={reachable ? 0 : -1}
          />
        </span>
      )}
    </li>
  );
};

const NODE_LOOK = {
  passed: 'bg-table-surface inset-ring-2 inset-ring-ink-faint',
  current: 'bg-ink',
  shipped: 'bg-pill-green-dot',
  later: 'bg-pill-amber-dot',
  no: 'bg-pill-red-dot',
} as const;

/** The six steps of one idea: a node on each step it reached, with the day when it is known, joined by a line. */
const RoadTrack = ({ idea }: { readonly idea: Idea }): React.JSX.Element => {
  const { locale } = useI18n();
  const { dayOf } = useWorkspaceDays();
  const trace = traceOf(idea);
  const path = pathOf(idea);
  const shipped = trace.stage === 'shipped';
  if (trace.stage === 'merged') return <span aria-hidden="true" className="min-w-0 flex-6" />;
  return (
    <span aria-hidden="true" className="flex min-w-0 flex-6 items-start max-phone:hidden">
      {TRACE_STEPS.map((step, index) => {
        const mark = trace.marks[index] ?? 'future';
        const reached = mark !== 'future';
        const day = path[step];
        const current = mark === 'current';
        return (
          <span key={step} className={cn(COL.step, 'relative flex flex-col items-center')}>
            {/* The line from the first step to the one it stands on: in a step between, its whole width; at the ends, half. */}
            {reached && trace.at > 0 ? (
              <i
                className={cn(
                  'absolute top-1 block h-0-5 rounded-pill',
                  shipped ? 'bg-pill-green-dot' : 'bg-ink-faint',
                  index === 0 ? 'right-0 left-1/2' : current ? 'right-1/2 left-0' : 'inset-x-0',
                )}
              />
            ) : null}
            {reached ? (
              <i
                data-mark={mark}
                className={cn(
                  'relative block size-2-5 rounded-pill trace-step-forced',
                  current
                    ? NODE_LOOK[trace.tone === 'plain' ? 'current' : trace.tone]
                    : shipped
                      ? 'bg-table-surface inset-ring-2 inset-ring-pill-green-dot'
                      : NODE_LOOK.passed,
                )}
              />
            ) : null}
            {day === null ? null : (
              <span className="mt-1 text-fine whitespace-nowrap text-ink-tertiary tabular-nums">
                {shortDay(locale, dayOf(day))}
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
};
