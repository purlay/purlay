/**
 * The review session's head (D-450 §5, `review-session.tsx`): where the session is (a segment per idea, n / m), the shortcuts
 * and Finish (Esc).
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Kbd } from '../../../ui/kbd';
import { ariaKeyShortcuts } from '../../../ui/keys';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useShortcutsDoor } from '../../shell/overlay';
import { WorkButton } from '../parts/work-button';
import type { ReviewSession as Session } from './review-model';

/** Up to this many ideas the head draws a segment for each; past it, one bar filled as far as the session has come. */
const SEGMENTS_MAX = 30;

export const ReviewHead = ({
  titleId,
  session,
  over,
  onEnd,
}: {
  readonly titleId: string;
  readonly session: Session | null;
  readonly over: boolean;
  readonly onEnd: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const openShortcuts = useShortcutsDoor();
  const total = session?.queue.length ?? 0;
  const at = session === null ? 0 : Math.min(session.at + 1, total);
  return (
    <div className="flex h-header shrink-0 items-center gap-4 border-b-hairline border-edge-container px-8 max-phone:gap-3 max-phone:px-4">
      <p id={titleId} className="m-0 shrink-0 text-control font-semibold text-ink">
        {t('projects.ideas.review.title')}
      </p>
      {session === null || over || total === 0 ? null : (
        <>
          <ReviewProgress session={session} />
          <span className="shrink-0 text-meta text-ink-secondary tabular-nums">
            <span aria-hidden="true">
              {format.number(at)} / {format.number(total)}
            </span>
            <VisuallyHidden>
              {t('projects.ideas.review.position', {
                at: format.number(at),
                total: format.number(total),
              })}
            </VisuallyHidden>
          </span>
        </>
      )}
      <span className="flex-1" />
      {openShortcuts === null || over ? null : (
        <WorkButton
          tier="ghost"
          className="max-phone:hidden"
          aria-keyshortcuts={ariaKeyShortcuts('Mod+/')}
          onClick={openShortcuts}
        >
          {t('projects.ideas.review.shortcuts')}
          <Kbd inControl>Mod+/</Kbd>
        </WorkButton>
      )}
      <WorkButton tier="ghost" aria-keyshortcuts="Escape" onClick={onEnd}>
        {t(over ? 'projects.ideas.review.close' : 'projects.ideas.review.end')}
        <Kbd inControl>Esc</Kbd>
      </WorkButton>
    </div>
  );
};

/** Where the session is: a segment per idea (the one shown in ink, those passed in grey), or one bar past `SEGMENTS_MAX`. */
const ReviewProgress = ({ session }: { readonly session: Session }): React.JSX.Element => {
  const total = session.queue.length;
  if (total > SEGMENTS_MAX)
    return (
      <span aria-hidden="true" className="flex h-1 w-30 min-w-0 overflow-hidden rounded-pill">
        <span style={{ flexGrow: session.at + 1 }} className="block basis-0 bg-ink" />
        <span
          style={{ flexGrow: Math.max(0, total - session.at - 1) }}
          className="block basis-0 bg-progress-track"
        />
      </span>
    );
  return (
    <span aria-hidden="true" className="flex w-84 min-w-0 shrink gap-1 max-phone:hidden">
      {session.queue.map((id, index) => (
        <i
          key={id}
          className={cn(
            'block h-1 min-w-0 flex-1 rounded-pill trace-step-forced',
            index === session.at
              ? 'bg-ink'
              : session.marks[id] === undefined
                ? 'bg-progress-track'
                : 'bg-ink-faint',
          )}
        />
      ))}
    </span>
  );
};
