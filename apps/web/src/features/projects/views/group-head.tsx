/**
 * A group's heading in the List (D-445): the product's group pill with its count, then what its work comes to — how many are
 * late, its estimate, the share done — on its white row (D-458). The same heading is drawn in its row and, held under the column heads
 * while its rows scroll, in the List's held copy (`sticky-group.tsx`).
 */
import { memo } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { StatusGlyph } from '../../../ui/status-glyph';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { timeWords } from '../estimate';
import { LabelDot } from '../parts/label-chip';
import { PriorityGlyph, pillLook, priorityGroupLook } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';
import { lookOf } from './row-parts';
import { useHeadCalcs, type HeadCalc } from './group-calcs';
import type { ProjectWork } from './project-views';
import { SPANNING } from './row-look';
import { inTwoLevels, type GroupLine } from './group-lines';
import { SubGroupName } from './sub-group-name';

/**
 * The row every group and stage heading is at a desk (D-458, was a grey shelf): white as the rows, parted from
 * them by the same hairline, its pill and its quiet numbers saying it is a heading. Opaque, as the copy held under the column
 * heads (`sticky-group.tsx`) is drawn over the rows scrolling beneath it.
 */
export const HEAD_BAND = 'border-b-hairline border-table-divider bg-table-surface';
/** A heading's numbers at a desk stand 16 apart (D-458); a phone's keep their 12 (plan PR 10). */
export const HEAD_META_GAP = 'gap-4 max-phone:gap-3';

/**
 * A share done as the product's small bar in tables and cards (spec §6, `board-card.tsx`): grey while partly done, green once
 * all is done. 48 px beside a group's pill, 64 beside a stage's.
 */
export const DoneBar = ({
  share,
  wide = false,
  accent = false,
}: {
  readonly share: number;
  readonly wide?: boolean;
  /** A phone's stage heading keeps its accent bar, as it was before the desk's band (D-445). */
  readonly accent?: boolean;
}): React.JSX.Element => (
  <span
    aria-hidden="true"
    className={cn(
      'h-1 shrink-0 overflow-hidden rounded-pill bg-progress-track',
      wide ? 'w-progress-sm' : 'w-12',
    )}
  >
    <span
      data-meter=""
      className={cn(
        'block h-full rounded-pill',
        accent
          ? share === 100
            ? 'bg-pill-green-dot'
            : 'bg-accent'
          : share === 100
            ? 'bg-pill-green-ink'
            : 'bg-ink-tertiary',
      )}
      style={{ width: `${String(share)}%` }}
    />
  </span>
);

/**
 * A group heading as a screen reader reads its row: "To do, 20 items, 2 late, 29h estimated, 17% done", then the view's
 * calculations (D-542).
 */
export const groupSpoken = (
  line: GroupLine,
  t: Translate,
  percent: (share: number) => string,
  calcs: readonly HeadCalc[] = [],
): string =>
  [
    line.title,
    t('projects.work.items', { count: line.count }),
    ...(line.summary === undefined
      ? []
      : [
          line.summary.overdue === 0
            ? null
            : t('projects.list.groupLate', { count: line.summary.overdue }),
          line.summary.estimateMinutes === 0
            ? null
            : t('projects.list.groupEstimate', {
                time: timeWords(t, line.summary.estimateMinutes),
              }),
          line.summary.doneShare === null
            ? null
            : t('projects.list.groupDone', { share: percent(line.summary.doneShare) }),
        ]),
    ...calcs.map((calc) => calc.spoken),
  ]
    .filter((part) => part !== null)
    .join(', ');

/** What a group's pill draws before its words. */
const Mark = ({
  line,
  work,
}: {
  readonly line: GroupLine;
  readonly work: Pick<ProjectWork, 'project'>;
}): React.JSX.Element | null => {
  const { mark } = line;
  if (mark === null) return null;
  if (mark.kind === 'status') return <StatusGlyph shape={lookOf(work, mark.statusId).shape} />;
  if (mark.kind === 'person') return <WorkGlyph name="user" size="xs" />;
  if (mark.kind === 'flag') return <WorkGlyph name="flag" size="xs" />;
  if (mark.kind === 'dot') return <LabelDot hue={line.hue} />;
  if (mark.priority === 'urgent') return <span aria-hidden="true">!</span>;
  return mark.priority === 'none' ? null : (
    <PriorityGlyph priority={mark.priority} hue={line.hue} />
  );
};

/** The pill's look: the group's hue, an urgent priority's solid red. */
const pillOf = (line: GroupLine): string =>
  line.mark?.kind === 'priority' && line.mark.priority !== 'none'
    ? priorityGroupLook(line.mark.priority)
    : pillLook(line.hue, 'group');

/**
 * What a group's work comes to, beside its count (notion-gap #3), in a stage heading's order: share done, late, estimate.
 * With nothing to say it stands empty, as far from the pill as the words would.
 */
const HeadWords = ({
  summary,
  band,
}: {
  readonly summary: GroupLine['summary'];
  readonly band: boolean;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <span
      className={cn(
        'flex min-w-0 items-center text-fine-loose whitespace-nowrap text-ink-tertiary tabular-nums',
        HEAD_META_GAP,
        !band && 'mb-1',
      )}
    >
      {summary === undefined || summary.doneShare === null ? null : (
        <span className="flex items-center gap-1-5 max-phone:hidden">
          <DoneBar share={summary.doneShare} />
          {t('projects.list.groupDone', { share: format.percent(summary.doneShare) })}
        </span>
      )}
      {summary === undefined || summary.overdue === 0 ? null : (
        <span className="font-medium text-pill-red-ink">
          {t('projects.list.groupLate', { count: summary.overdue })}
        </span>
      )}
      {summary === undefined || summary.estimateMinutes === 0 ? null : (
        <span className="max-phone:hidden">
          {t('projects.list.groupEstimate', { time: timeWords(t, summary.estimateMinutes) })}
        </span>
      )}
    </span>
  );
};

/** A calculation's name and amount: the name as wide as its words where there is room, down to nothing, the amount always whole. */
const NAME_GIVES_WAY: React.CSSProperties = {
  gridTemplateColumns: 'minmax(0, max-content) max-content',
};

/** One calculation: its column's name, 128 at most, then what it says. */
const Calc = ({
  calc,
  className,
}: {
  readonly calc: HeadCalc;
  readonly className: string;
}): React.JSX.Element => (
  <span data-head-calc={calc.key} className={cn('grid', className)} style={NAME_GIVES_WAY}>
    <span className="max-w-list-status truncate">{calc.name}</span>
    <span className="whitespace-pre"> {calc.said}</span>
  </span>
);

/** One line whose items wrap out of sight whole where they do not fit; the empty first item lets the first one wrap too. */
const ONE_LINE = 'flex h-lh flex-wrap overflow-hidden';
const WrapsFirst = (): React.JSX.Element => <span aria-hidden="true" className="h-lh w-0" />;

/**
 * The view's calculations (D-542), in what the name and today's words leave: one line, and a calculation that does not fit
 * wraps out of sight whole, the last first, so no amount is read cut. The first one stays for as long as its amount fits, its
 * column's name giving way as far as it must; the others share what it leaves. The margin takes back the gap before the box, so
 * it asks nothing of the others; the end keeps clear of the fade that says there are more columns (`list-edge-cues.tsx`, 32), which
 * would take an amount's last figures. The row's name says them all.
 */
const HeadCalcsLine = ({
  calcs: [first, ...others],
  summary,
  band,
  fades,
}: {
  readonly calcs: readonly HeadCalc[];
  readonly summary: GroupLine['summary'];
  readonly band: boolean;
  readonly fades: boolean;
}): React.JSX.Element | null => {
  if (first === undefined) return null;
  const worded =
    summary !== undefined &&
    (summary.doneShare !== null || summary.overdue !== 0 || summary.estimateMinutes !== 0);
  return (
    <span
      data-head-calcs=""
      className={cn(
        '-ml-3 min-w-0 flex-1 text-fine-loose whitespace-nowrap text-ink-tertiary tabular-nums',
        ONE_LINE,
        fades && 'pr-8',
        !band && 'mb-1',
      )}
    >
      <WrapsFirst />
      {/* It asks for its least before it wraps, which is the first one's amount alone. */}
      <span className="flex flex-1">
        {/* After today's words as far as they stand apart (16); after the pill alone as they would (12). */}
        <Calc calc={first} className={worded ? 'pl-4' : ''} />
        {others.length === 0 ? null : (
          <span className={cn('w-0 grow', ONE_LINE)}>
            <WrapsFirst />
            {others.map((calc) => (
              <Calc key={calc.key} calc={calc} className="shrink-0 pl-4" />
            ))}
          </span>
        )}
      </span>
    </span>
  );
};

/**
 * What a group's heading says, wherever it is drawn: its chevron and pill in the button that folds it, then its numbers. The
 * List's cell and a Board's band (`board-band.tsx`) stand round it, and say what the button is to the keys.
 */
export const GroupHeadParts = ({
  line,
  work,
  band,
  button,
  said,
}: {
  readonly line: GroupLine;
  readonly work: Pick<ProjectWork, 'project' | 'members'>;
  readonly band: boolean;
  readonly button: React.ComponentPropsWithRef<'button'>;
  /**
   * What the button says after its title, in place of the bare count: where no row round it says so (a Board's band), nor any fade at
   * the row's end asks the numbers to keep clear of it.
   */
  readonly said?: string;
}): React.JSX.Element => {
  const { format } = useI18n();
  const { summary } = line;
  const calcs = useHeadCalcs(line.fold);
  return (
    <>
      <button
        type="button"
        {...button}
        className={cn(
          'group/fold inline-flex min-w-0 cursor-pointer items-center gap-2 rounded-pill',
          button.className,
        )}
      >
        {/* An item row's chevron ground under the pointer (`list-title-cell.tsx`), on the band or the chevron and pill; its margin
            keeps the glyph where it stood. */}
        <span
          aria-hidden="true"
          className="-mx-0-5 inline-grid size-5 shrink-0 place-items-center rounded-check text-ink-tertiary transition-colors duration-hover ease-standard group-hover/band:bg-tint-hover group-hover/band:text-ink group-hover/fold:bg-tint-hover group-hover/fold:text-ink"
        >
          <WorkGlyph
            name="chevron"
            size="sm"
            turned={!line.expanded}
            className="transition-transform duration-opening ease-standard"
          />
        </span>
        {line.level === 2 ? (
          <SubGroupName line={line} work={work} />
        ) : (
          <span data-group-pill="" className={cn(pillOf(line), 'min-w-0 gap-1-75')}>
            <Mark line={line} work={work} />
            <span className="truncate">{line.title}</span>
            <span className="tabular-nums" aria-hidden={said === undefined ? undefined : true}>
              {format.number(line.count)}
            </span>
          </span>
        )}
        {said === undefined ? null : <VisuallyHidden>{said}</VisuallyHidden>}
      </button>
      {summary === undefined && calcs.length === 0 ? null : (
        <HeadWords summary={summary} band={band} />
      )}
      <HeadCalcsLine calcs={calcs} summary={summary} band={band} fades={said === undefined} />
    </>
  );
};

/**
 * A group's heading cell (memoised): its chevron and pill, which fold the group, then its numbers; a sub-group's (D-542) is one
 * step in and says its name in plain words, so the pills alone are the first level's. `held` draws the copy held
 * under the column heads: no cell of the grid, the chevron for the pointer alone.
 */
export const GroupCell = memo(function GroupCell({
  line,
  work,
  span,
  band,
  first,
  airy,
  held = false,
  onToggle,
  boxRef,
}: {
  readonly line: GroupLine;
  readonly work: Pick<ProjectWork, 'project' | 'members'>;
  /** How many of the List's columns its one cell spans; none on a phone, whose List has no columns. */
  readonly span?: number | undefined;
  /** At a desk, on the group band (spec §6); a phone keeps its headings on the page, as before (plan PR 10). */
  readonly band: boolean;
  /** The List's first line: on a phone, closer to the top than a heading after rows. */
  readonly first: boolean;
  /** On a phone, 32 above a heading and 28 when the view's rows are compact, as the window reads the heights. */
  readonly airy: boolean;
  readonly held?: boolean;
  readonly onToggle: (line: GroupLine, open: boolean) => void;
  /** The List's inner boxes, for its FLIP: a heading moves with the rows as they part or settle. */
  readonly boxRef?: ((element: HTMLElement | null) => void) | undefined;
}): React.JSX.Element {
  return (
    <div
      ref={boxRef}
      role={held ? undefined : 'gridcell'}
      aria-colspan={held ? undefined : span}
      data-head-band={band && !held ? '' : undefined}
      style={span === undefined ? undefined : SPANNING}
      className={cn(
        'flex h-full gap-3',
        line.level === 1 ? 'pl-2' : 'pl-8',
        // As tall as the window reads them (`use-line-heights.ts`) in a phone's short List too, whose rows take their words' height.
        inTwoLevels(line) && (line.level === 1 ? 'min-h-12' : 'min-h-9'),
        // A press anywhere on a heading's row folds it, so the pointer says so over all of it (#1965); the held copy folds
        // from its chevron and pill alone.
        !held && 'group/band cursor-pointer',
        band
          ? cn('items-center', HEAD_BAND)
          : cn(
              'items-end border-b-hairline border-table-divider pb-2',
              first ? 'pt-3' : airy ? 'pt-8' : 'pt-7',
            ),
      )}
    >
      <GroupHeadParts
        line={line}
        work={work}
        band={band}
        button={{
          tabIndex: -1,
          // The pointer's target, not a stop of its own: a press leaves the focus where it was (the row says it is folded, and
          // the keys fold it), so the held copy's chevron never takes it into what a screen reader is not shown.
          onMouseDown: (event) => {
            event.preventDefault();
          },
          onClick: (event) => {
            // The row folds on a click of its own; the button is its pointer's target, not a second toggle.
            event.stopPropagation();
            onToggle(line, !line.expanded);
          },
        }}
      />
    </div>
  );
});
