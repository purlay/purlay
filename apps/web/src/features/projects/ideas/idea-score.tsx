/**
 * An idea's evaluation in its panel (D-450 §4, approved design): Etki, Efor and Güven, three steps each, as three segmented
 * rows anyone may set; the score under them (Etki × Güven ÷ Efor, 0,3 to 9) with who scored. An idea not yet scored keeps the
 * steps chosen here until all three are, and is scored then; a scored one is scored again at each step. A score the server
 * comes to hold (saved here or by another person) moves the steps to it, the chosen key sliding there.
 */
import type { Idea, IdeaLevel } from '@purlay/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { segmentLook } from '../parts/density-switch';
import { SegmentTrack } from '../parts/segment-track';
import { scoreWords } from './idea-marks';
import {
  completeScore,
  draftOf,
  SCORE_AXES,
  SCORE_LEVELS,
  scoreValueOf,
  withStep,
  type ScoreAxis,
  type ScoreDraft,
} from './ideas-model';

/** A step as its words' key spells it. */
const LEVEL_WORD = { 1: '1', 2: '2', 3: '3' } as const satisfies Record<IdeaLevel, string>;

/** The score the server holds, spelt: when it changes (scored here or elsewhere), the steps are drawn from it again. */
const heldScore = (idea: Pick<Idea, 'score'>): string =>
  idea.score === null
    ? ''
    : `${String(idea.score.impact)}${String(idea.score.effort)}${String(idea.score.confidence)}`;

/**
 * Each axis wears a tone of the eight on its chosen step (owner, after the first live round): Etki green, Efor amber, Güven
 * violet. The tone only marks which step is chosen; the step's words and its glyph say what it is.
 */
const AXIS_TONE: Readonly<Record<ScoreAxis, { readonly key: string; readonly ink: string }>> = {
  impact: { key: 'bg-pill-green-bg inset-ring-pill-green-edge', ink: 'text-pill-green-ink' },
  effort: { key: 'bg-pill-amber-bg inset-ring-pill-amber-edge', ink: 'text-pill-amber-ink' },
  confidence: { key: 'bg-pill-violet-bg inset-ring-pill-violet-edge', ink: 'text-pill-violet-ink' },
};

/** A glyph's unfilled part, in the faint ink an idea's passed steps wear: there, and plainly not filled. */
const UNFILLED = 'fill-ink-faint stroke-none';
const FILLED = 'fill-current stroke-none';

/**
 * A step's glyph, which grows with the step (owner: icons that say the level): Etki a disc that grows in its ring, Efor a
 * clock face filled a quarter, half or whole, Güven one, two or three bars. Drawn on the 24 grid at the controls' 16.
 */
const LevelGlyph = ({
  axis,
  level,
}: {
  readonly axis: ScoreAxis;
  readonly level: IdeaLevel;
}): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
    className="size-icon-compact shrink-0"
    data-level={level}
  >
    {axis === 'confidence' ? (
      CONFIDENCE_BARS.map((bar, index) => (
        <path key={bar} d={bar} className={index < level ? FILLED : UNFILLED} />
      ))
    ) : (
      <>
        <path d={FACE} className={UNFILLED} />
        <path
          d={drawingOf(axis === 'impact' ? IMPACT_DISC : EFFORT_FILL, level)}
          className={FILLED}
        />
      </>
    )}
  </svg>
);

/** The whole face, a circle of 9 round the grid's centre. */
const FACE = 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0Z';
/** Etki's disc, by step from the first: small, middling, the whole face. */
const IMPACT_DISC = [
  'M8.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0Z',
  'M6 12a6 6 0 1 0 12 0a6 6 0 1 0 -12 0Z',
  FACE,
] as const;
/** Efor's face, by step from the first: filled a quarter, a half, whole, clockwise from twelve. */
const EFFORT_FILL = ['M12 12V3a9 9 0 0 1 9 9Z', 'M12 12V3a9 9 0 0 1 0 18Z', FACE] as const;

/** A step's drawing among its axis's three, the last (the whole face) past them. */
const drawingOf = (drawings: readonly string[], level: IdeaLevel): string =>
  drawings[level - 1] ?? FACE;
/** Güven's three bars, rising, their tops rounded. */
const CONFIDENCE_BARS = [
  'M3 15.5a1.5 1.5 0 0 1 3 0V21H3Z',
  'M10.5 10.5a1.5 1.5 0 0 1 3 0V21h-3Z',
  'M18 4.5a1.5 1.5 0 0 1 3 0V21h-3Z',
] as const;

interface IdeaScoreProps {
  readonly idea: Idea;
  /** Who scored it last, by name. */
  readonly scoredBy: string | null;
  /** A step asked for by a digit, on the row before the panel opened or in the panel: chosen as a click would. */
  readonly asked: { readonly axis: ScoreAxis; readonly level: IdeaLevel } | null;
  /** The asked step was chosen. */
  readonly onAskedDone: () => void;
  /** Whether the server kept it. */
  readonly onScore: (score: NonNullable<ReturnType<typeof completeScore>>) => Promise<boolean>;
}

export const IdeaScore = ({
  idea,
  scoredBy,
  asked,
  onAskedDone,
  onScore,
}: IdeaScoreProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState<ScoreDraft>(() => draftOf(idea));
  // Read by a digit's step as well as a click, so two digits in a row build on each other.
  const latest = useRef(draft);
  const sendScore = useRef(onScore);
  sendScore.current = onScore;
  const shown = useRef(idea);
  shown.current = idea;
  const choose = useCallback((axis: ScoreAxis, level: IdeaLevel): void => {
    const next = withStep(latest.current, axis, level);
    latest.current = next;
    setDraft(next);
    const complete = completeScore(next);
    if (complete === null) return;
    void sendScore.current(complete).then((kept) => {
      // Refused (the toast says so): the steps go back to the score the server holds, never left chosen unsaved.
      if (kept || latest.current !== next) return;
      const held = draftOf(shown.current);
      latest.current = held;
      setDraft(held);
    });
  }, []);
  useEffect(() => {
    if (asked === null) return;
    choose(asked.axis, asked.level);
    onAskedDone();
  }, [asked, choose, onAskedDone]);
  // The score the server holds changed (this one saved, or another person's): the steps are its, and the keys slide there
  // from where they stand, never drawn afresh.
  const held = heldScore(idea);
  const [drawnFrom, setDrawnFrom] = useState(held);
  if (drawnFrom !== held) {
    setDrawnFrom(held);
    const fresh = draftOf(idea);
    latest.current = fresh;
    setDraft(fresh);
  }
  const value = scoreValueOf(idea);
  return (
    <section aria-labelledby={`score-${idea.id}`} className="mt-7">
      <h3
        id={`score-${idea.id}`}
        className="m-0 flex items-baseline gap-2 text-control font-semibold text-ink"
      >
        {t('projects.ideas.score.title')}
        {scoredBy === null ? null : (
          <span className="text-meta font-normal text-ink-tertiary">
            {t('projects.ideas.score.by', { name: scoredBy })}
          </span>
        )}
      </h3>
      <div className="mt-3 flex flex-col gap-2 max-phone:gap-3">
        {SCORE_AXES.map((axis) => (
          // On a phone the axis's name stands over its steps, so each step keeps its glyph and its whole word.
          <div
            key={axis}
            className="flex items-center gap-4 max-phone:flex-col max-phone:items-stretch max-phone:gap-1"
          >
            <span
              aria-hidden="true"
              className="w-20 shrink-0 text-control text-ink-secondary max-phone:w-auto"
            >
              {t(`projects.ideas.axis.${axis}`)}
            </span>
            <SegmentTrack
              chosen={String(draft[axis] ?? '')}
              role="group"
              aria-label={t(`projects.ideas.axis.${axis}`)}
              className="flex min-w-0 flex-1"
              keyLook={AXIS_TONE[axis].key}
            >
              {SCORE_LEVELS.map((level) => {
                const chosen = draft[axis] === level;
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={chosen}
                    onClick={() => {
                      choose(axis, level);
                    }}
                    className={cn(
                      segmentLook(chosen, 'control', 'touch'),
                      'min-w-0 flex-1 justify-center gap-1-5 transition-colors duration-hover ease-standard calendar-pressed-forced',
                      chosen && cn(AXIS_TONE[axis].ink, 'font-medium'),
                    )}
                  >
                    <LevelGlyph axis={axis} level={level} />
                    <span className="truncate">
                      {t(`projects.ideas.level.${axis}.${LEVEL_WORD[level]}`)}
                    </span>
                  </button>
                );
              })}
            </SegmentTrack>
          </div>
        ))}
      </div>
      <p className="m-0 mt-3 flex flex-wrap items-baseline gap-x-2 text-meta text-ink-tertiary">
        <span>{t('projects.ideas.score.label')}</span>
        <b className="text-summary-figure font-semibold text-ink tabular-nums">
          {value === null ? '—' : scoreWords(value, locale)}
        </b>
        <span>
          {value === null && Object.keys(draft).length > 0
            ? t('projects.ideas.score.partial')
            : t('projects.ideas.score.formula')}
        </span>
      </p>
    </section>
  );
};
