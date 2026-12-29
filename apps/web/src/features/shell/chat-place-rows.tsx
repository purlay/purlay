/**
 * Chat's pages that are not on the rail (owner, 2026-12-01: the rail holds the approved design's four places): Open questions,
 * Shared and Drafts, rows at the top of chat's sidebar, in the shape of All unreads beside them, so none is lost.
 *
 * Open questions keeps its neutral count — how many threads somebody asked about and nobody has finished — read from the
 * open-questions query itself, so resolving a thread anywhere changes it. Nothing is drawn while it loads or fails (a wrong
 * zero would be worse than none); the row is there either way.
 */
import { Icon, type GlyphName } from '../../components/icon';
import { useUnresolved } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { shownQuestionCount } from '../../lib/channel-lists';
import { Link, useRoute } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { useWorkspace } from './workspace';

const PlaceRow = ({
  route,
  glyph,
  label,
  count,
}: {
  readonly route: 'questions' | 'shared' | 'drafts';
  readonly glyph: GlyphName;
  readonly label: PlainKey;
  readonly count?: string | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const current = useRoute().match.name === route;
  return (
    <Link
      to={route}
      params={{ slug: workspace.slug }}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'flex h-row items-center gap-2 rounded-row px-2 text-meta transition-colors duration-hover ease-standard max-narrow:h-touch',
        // In a read channel's quiet tone at rest, in weight only where you are, as All unreads.
        current
          ? 'chosen-forced relative bg-nav-selected font-semibold text-nav-ink [&>svg]:text-accent-text'
          : 'text-nav-ink-muted hover:bg-nav-hover hover:text-nav-ink',
      )}
    >
      <Icon name={glyph} />
      <span className="min-w-0 flex-1 truncate">{t(label)}</span>
      {count === undefined ? null : <span className="text-nav-count tabular-nums">{count}</span>}
    </Link>
  );
};

const QuestionsRow = (): React.JSX.Element => {
  const { t, format } = useI18n();
  const { workspace } = useWorkspace();
  const unresolved = useUnresolved(workspace.id);
  const loaded = unresolved.data?.pages.reduce((sum, page) => sum + page.data.length, 0) ?? 0;
  const { count, over } = shownQuestionCount(loaded, unresolved.hasNextPage);
  return (
    <PlaceRow
      route="questions"
      glyph="open-question"
      label="sidebar.questions"
      count={
        unresolved.isSuccess && loaded > 0
          ? over
            ? t('sidebar.questions.many')
            : format.number(count)
          : undefined
      }
    />
  );
};

export const ChatPlaceRows = (): React.JSX.Element => (
  <>
    <QuestionsRow />
    <PlaceRow route="shared" glyph="file" label="shared.title" />
    <PlaceRow route="drafts" glyph="edit" label="drafts.title" />
  </>
);
