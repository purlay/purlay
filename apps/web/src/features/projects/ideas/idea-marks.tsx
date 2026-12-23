/**
 * The marks an idea is drawn with, in its row and in its panel (D-451, approved design): its kind (a bulb or a bug, a bug in
 * red), a bug's severity as rising bars with its word, its source as a glyph with its word, and its trace, six short steps
 * from Yeni to Yayında with the one it stands on filled in its decision's colour. Colour is never the only cue: the kind has
 * its own shape, the severity its word, the trace its spoken stage.
 */
import { IDEA_SEVERITIES, type IdeaKind, type IdeaSeverity, type IdeaSource } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { TRACE_STEPS, type Trace } from './ideas-model';

export const KindGlyph = ({
  kind,
  size = 'md',
}: {
  readonly kind: IdeaKind;
  readonly size?: 'sm' | 'md';
}): React.JSX.Element => (
  <WorkGlyph
    name={kind === 'bug' ? 'bug' : 'idea'}
    size={size}
    className={kind === 'bug' ? 'text-pill-red-ink' : 'text-ink-tertiary'}
  />
);

/** How many of the four bars a severity fills. */
const FILLED: Readonly<Record<IdeaSeverity, number>> = { low: 1, medium: 2, high: 3, critical: 4 };
const BAR_HEIGHT = ['h-1', 'h-1-5', 'h-2', 'h-2-5'] as const;

/** A bug's severity: high and critical in red, as the design draws them; one not set is four empty bars and its word. */
export const SeverityMark = ({
  severity,
}: {
  readonly severity: IdeaSeverity | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  const filled = severity === null ? 0 : FILLED[severity];
  const urgent = severity === 'high' || severity === 'critical';
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 text-meta whitespace-nowrap',
        urgent
          ? 'text-pill-red-ink'
          : severity === null
            ? 'text-ink-tertiary'
            : 'text-ink-secondary',
      )}
    >
      <span aria-hidden="true" className="inline-flex h-2-5 items-end gap-hair">
        {BAR_HEIGHT.map((height, index) => (
          <i
            key={height}
            className={cn(
              'w-0-75 rounded-pill',
              height,
              index < filled ? 'bg-current' : 'bg-progress-track',
            )}
          />
        ))}
      </span>
      {t(
        severity === null ? 'projects.ideas.severity.none' : `projects.ideas.severity.${severity}`,
      )}
    </span>
  );
};

const SCORE_FORMATS = new Map<string, Intl.NumberFormat>();

/** A score as the design writes it, one decimal in the language's own way: "9,0", "0,3". */
export const scoreWords = (value: number, locale: string): string => {
  let shape = SCORE_FORMATS.get(locale);
  if (shape === undefined) {
    shape = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    SCORE_FORMATS.set(locale, shape);
  }
  return shape.format(value);
};

/** The severities a capture offers, the unset first. */
export const SEVERITY_CHOICES: readonly (IdeaSeverity | null)[] = [null, ...IDEA_SEVERITIES];

const SOURCE_GLYPH: Readonly<Record<IdeaSource, WorkGlyphName>> = {
  web: 'monitor',
  phone: 'phone',
  chat: 'comment',
  share: 'link',
  cli: 'terminal',
  agent: 'terminal',
};

export const SourceMark = ({ source }: { readonly source: IdeaSource }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span className="inline-flex min-w-0 items-center gap-1-5 text-meta text-ink-secondary">
      <WorkGlyph name={SOURCE_GLYPH[source]} size="sm" className="text-ink-tertiary" />
      <span className="truncate">{t(`projects.ideas.source.${source}`)}</span>
    </span>
  );
};

const CURRENT_FILL: Readonly<Record<Trace['tone'], string>> = {
  plain: 'bg-ink',
  later: 'bg-pill-amber-dot',
  no: 'bg-pill-red-dot',
  shipped: 'bg-pill-green-dot',
};

/**
 * The six steps as short bars, the passed ones grey, the current one filled, the ones ahead an outline. Said as its stage
 * ("Stage: Evaluating"); `labelled` draws each step's name under it, as the panel does.
 */
export const TraceBar = ({
  trace,
  labelled = false,
  className,
}: {
  readonly trace: Trace;
  readonly labelled?: boolean;
  readonly className?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  // A Sonra has not stopped, it waits for its day: its step says Sonra; a Hayır stays Durdu.
  const stageWord =
    trace.tone === 'later'
      ? t('projects.ideas.decision.later')
      : t(`projects.ideas.stage.${trace.stage}`);
  const spoken = t('projects.ideas.trace', { stage: stageWord });
  if (labelled) {
    return (
      <ol aria-label={spoken} className={cn('m-0 flex list-none gap-1 p-0', className)}>
        {TRACE_STEPS.map((step, index) => {
          const mark = trace.marks[index] ?? 'future';
          const name = mark === 'current' ? stageWord : t(`projects.ideas.stage.${step}`);
          return (
            <li
              key={step}
              {...(mark === 'current' ? { 'aria-current': 'step' as const } : {})}
              // A sixth of the width each, and no step narrower than its name: a long one takes room from the short ones.
              // On a phone, where the current step alone is named, the name overflows into the next steps' room instead,
              // so the six bars stay level.
              className="min-w-max flex-1 max-phone:min-w-0"
            >
              <span
                data-mark={mark}
                className={cn(
                  'block h-1 rounded-pill trace-step-forced',
                  mark === 'current'
                    ? CURRENT_FILL[trace.tone]
                    : mark === 'passed'
                      ? 'bg-ink-faint'
                      : 'bg-progress-track',
                )}
              />
              <span
                title={name}
                className={cn(
                  // Room after every name, so a long one never reads as one with the next (#2245).
                  'mt-1-5 block pr-2 text-fine',
                  // On a phone a sixth of the width holds no name: the current step's alone, over the next ones' room.
                  mark === 'current'
                    ? 'whitespace-nowrap font-medium text-ink max-phone:overflow-visible'
                    : 'truncate text-ink-tertiary max-phone:invisible',
                )}
              >
                {/* The current step says the idea's own stage (Durdu, Birleştirildi), the others their place's name. */}
                {name}
              </span>
            </li>
          );
        })}
      </ol>
    );
  }
  return (
    <span
      role="img"
      aria-label={spoken}
      className={cn('inline-flex items-center gap-0-5', className)}
    >
      {trace.marks.map((mark, index) => (
        <i
          key={TRACE_STEPS[index]}
          data-mark={mark}
          className={cn(
            'block h-1 w-3 rounded-pill trace-step-forced',
            mark === 'current'
              ? CURRENT_FILL[trace.tone]
              : mark === 'passed'
                ? 'bg-ink-faint'
                : 'inset-ring inset-ring-edge-strong',
          )}
        />
      ))}
    </span>
  );
};
