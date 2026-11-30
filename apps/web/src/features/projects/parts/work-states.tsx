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

/** One bar of a skeleton: 10px tall, round ends, the shimmer across it. */
export const SkeletonBar = ({ className }: { readonly className?: string }): React.JSX.Element => (
  <span
    aria-hidden="true"
    className={cn('skeleton-shimmer block h-2-5 rounded-check', className)}
  />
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
  readonly className?: string;
}

/** The empty and error states' shape: a 56px drawing, a 15px title, a sentence, the actions. */
export const WorkState = ({
  glyph,
  title,
  body,
  actions,
  failed = false,
  className,
}: WorkStateProps): React.JSX.Element => (
  <div
    {...(failed ? { role: 'alert' } : {})}
    className={cn('flex max-w-toast-wide flex-col items-start gap-3 py-2', className)}
  >
    <span
      aria-hidden="true"
      className={cn(
        'grid size-14 place-items-center rounded-2xl border-hairline border-table-divider',
        failed ? 'text-pill-red-ink' : 'text-ink-tertiary',
      )}
    >
      <WorkGlyph name={glyph} size="xl" />
    </span>
    <h2 className="m-0 text-empty-title text-ink">{title}</h2>
    <div className="m-0 text-lede text-ink-secondary">{body}</div>
    {actions === undefined ? null : <div className="mt-1 flex items-center gap-2">{actions}</div>}
  </div>
);

/** A view that could not load: what failed, why, and Retry. (The client is given no request id to show beside it.) */
export const WorkError = ({
  title,
  body,
  retryLabel,
  onRetry,
  className,
}: {
  readonly title: string;
  readonly body: string;
  readonly retryLabel: string;
  readonly onRetry: () => void;
  readonly className?: string;
}): React.JSX.Element => (
  <WorkState
    failed
    glyph="alert"
    title={title}
    body={body}
    {...(className === undefined ? {} : { className })}
    actions={
      <WorkButton tier="primary" glyph="refresh" onClick={onRetry}>
        {retryLabel}
      </WorkButton>
    }
  />
);
