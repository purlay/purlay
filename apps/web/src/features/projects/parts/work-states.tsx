/**
 * The Projects screens' states, as the approved design draws them (2026-11-30, "States and motion"):
 *
 * - **Loading**: a skeleton in the shape of the view — rows of a checkbox, a title, a status pill, a face and a date — so
 *   nothing moves when the rows arrive; a slow shimmer runs across it (none under reduced motion), and the place says
 *   "loading" to a screen reader.
 * - **Empty**: a sentence and the action that fills it, under a quiet drawing.
 * - **Error**: what failed and why, and Retry; the view's place keeps its frame.
 */
import { LoadingStatus } from '../../../ui/skeleton';
import { cn } from '../../../ui/cn';
import { WorkButton } from './work-button';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';
import { requestIdOf, shortRequestId, useWorkCopier } from './work-toast';
import { useI18n } from '../../../i18n/i18n-provider';

/** One bar of a skeleton: 12px tall, round ends, the shimmer across it. */
export const SkeletonBar = ({ className }: { readonly className?: string }): React.JSX.Element => (
  <span aria-hidden="true" className={cn('skeleton-shimmer block h-3 rounded-check', className)} />
);

const TITLES = ['w-72/100', 'w-54/100', 'w-64/100', 'w-46/100', 'w-60/100'] as const;

/** A List's (or a table's) rows while they load: the design's five-column skeleton, 44px a row. */
export const SkeletonRows = ({
  label,
  rows = 5,
  className,
}: {
  /** What is loading, in a sentence, for a screen reader. */
  readonly label: string;
  readonly rows?: number;
  readonly className?: string;
}): React.JSX.Element => (
  <LoadingStatus label={label} {...(className === undefined ? {} : { className })}>
    {Array.from({ length: rows }, (_, at) => (
      <span
        key={String(at)}
        aria-hidden="true"
        data-skeleton-row=""
        className="flex h-11 items-center gap-4 border-b-hairline border-table-divider"
      >
        <SkeletonBar className="size-4 rounded-sm" />
        <span className="min-w-0 flex-1">
          <SkeletonBar className={TITLES[at % TITLES.length] ?? 'w-1/2'} />
        </span>
        <span className="w-22">
          <SkeletonBar className="h-5 w-20 rounded-pill" />
        </span>
        <span className="w-20">
          <SkeletonBar className="size-5 rounded-pill" />
        </span>
        <span className="w-16">
          <SkeletonBar className="w-12" />
        </span>
      </span>
    ))}
  </LoadingStatus>
);

interface WorkStateProps {
  readonly glyph: WorkGlyphName;
  readonly title: string;
  readonly body: React.ReactNode;
  /** The action that fills it (empty) or tries again (error): a primary, and a secondary beside it if any. */
  readonly actions?: React.ReactNode;
  /** An error's drawing is red and the state is said at once. */
  readonly failed?: boolean;
  /** The title's level in the page's outline: `h3` inside a section that has its own `h2`. */
  readonly as?: 'h2' | 'h3';
  readonly className?: string;
}

/** The empty and error states' shape: a 56px drawing, a 15px title, a sentence, the actions. */
export const WorkState = ({
  glyph,
  title,
  body,
  actions,
  failed = false,
  as: Title = 'h2',
  className,
}: WorkStateProps): React.JSX.Element => (
  <div
    {...(failed ? { role: 'alert' } : {})}
    className={cn('flex max-w-toast-wide flex-col items-start gap-3 py-2', className)}
  >
    <span
      aria-hidden="true"
      className={cn(
        'grid size-14 place-items-center rounded-card border-hairline border-table-divider',
        failed ? 'text-pill-red-ink' : 'text-ink-tertiary',
      )}
    >
      <WorkGlyph name={glyph} size="xl" />
    </span>
    <Title className="m-0 text-empty-title text-ink">{title}</Title>
    <div className="m-0 text-lede text-ink-secondary">{body}</div>
    {actions === undefined ? null : <div className="mt-1 flex items-center gap-2">{actions}</div>}
  </div>
);

/**
 * The request a failure names (design §6.34; the approved design's error state): "Request ID" and the first nine characters of
 * the `x-request-id` the server answered with, quiet beside Retry; selecting it copies the whole id, for the person to quote, and a
 * copy mark shows on hover and focus.
 */
const RequestId = ({ id }: { readonly id: string }): React.JSX.Element => {
  const { t } = useI18n();
  const copy = useWorkCopier();
  return (
    <button
      type="button"
      aria-label={t('projects.requestId.copy', { id: shortRequestId(id) })}
      onClick={() => {
        copy(id, t('projects.requestId.copied'));
      }}
      className="group inline-flex min-h-control items-center gap-1 rounded-check text-fine text-ink-tertiary tabular-nums hover:text-ink-secondary hover:underline max-phone:min-h-touch"
    >
      {t('projects.requestId', { id: shortRequestId(id) })}
      {/* What a press does, shown on hover and keyboard focus (addendum Q12); its place is kept, so nothing moves. */}
      <span
        aria-hidden="true"
        data-copy-mark=""
        className="inline-flex opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        <WorkGlyph name="copy" size="xs" />
      </span>
    </button>
  );
};

/**
 * A view that could not load, the one way every Projects surface says it (UX §13, D-441): what failed, why in the words of
 * whose failure it was (ours, the connection's), Retry, and the request it names where the server answered with one. Retry is
 * the surface's primary, unless the surface already has one (the Overview's New project, My work's New item): one primary per
 * surface, and Retry is then the secondary.
 */
export const WorkError = ({
  title,
  body,
  retryLabel,
  onRetry,
  failure,
  retryTier = 'primary',
  retryPhone,
  as,
  className,
}: {
  readonly title: string;
  readonly body: string;
  readonly retryLabel: string;
  readonly onRetry: () => void;
  /** What failed: its request id is shown beside Retry. */
  readonly failure?: unknown;
  /** `secondary` where the surface already shows its primary. */
  readonly retryTier?: 'primary' | 'secondary';
  /** As `WorkButton`'s `phone`, where the screen's buttons are 44 on a phone. */
  readonly retryPhone?: 'touch';
  readonly as?: 'h2' | 'h3';
  readonly className?: string;
}): React.JSX.Element => {
  const id = requestIdOf(failure);
  return (
    <WorkState
      failed
      glyph="alert"
      title={title}
      body={body}
      {...(as === undefined ? {} : { as })}
      {...(className === undefined ? {} : { className })}
      actions={
        <>
          <WorkButton
            tier={retryTier}
            glyph="refresh"
            onClick={onRetry}
            {...(retryPhone === undefined ? {} : { phone: retryPhone })}
          >
            {retryLabel}
          </WorkButton>
          {id === null ? null : <RequestId id={id} />}
        </>
      }
    />
  );
};
