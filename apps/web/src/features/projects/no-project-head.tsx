/**
 * The head of the items in no project (G0 M7): a project's head in its lines — the way back to Projects, the name, a line of
 * facts under it — with only what such items have: how many there are and how many are open. No lead, health, dates or menu:
 * nobody leads them and nothing about them can be edited as a project's.
 */
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { WorkGlyph } from './parts/work-glyph';
import { pageTitleClasses } from './parts/work-page';

export const NoProjectHead = ({
  items,
}: {
  readonly items: readonly SnapshotItem[];
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const open = items.filter((item) => item.state === 'open').length;
  return (
    <>
      {/* Named as the panel's trail is, not "Projects": the left menu's list of projects already has that name. */}
      <nav
        aria-label={t('projects.panel.breadcrumb')}
        className="mb-1-5 flex items-center gap-1-5 text-control font-normal text-ink-tertiary"
      >
        <Link
          to="projectsOverview"
          params={{ slug: workspace.slug }}
          className="rounded-sm transition-colors duration-hover ease-standard hover:text-ink"
        >
          {t('projects.title')}
        </Link>
        <WorkGlyph name="chevron-right" size="xs" />
        <span>{t('projects.none.title')}</span>
      </nav>
      <h1 tabIndex={-1} className={pageTitleClasses}>
        {t('projects.none.title')}
      </h1>
      <p className="mt-3 flex flex-wrap items-center gap-5 text-control font-normal text-ink-secondary">
        <span className="tabular-nums">{t('projects.none.items', { count: items.length })}</span>
        <span className="tabular-nums">{t('projects.none.open', { count: open })}</span>
        <span className="text-ink-tertiary max-phone:hidden">{t('projects.none.about')}</span>
      </p>
    </>
  );
};
