/**
 * The project the find opened (`?project=`), first on the Overview until a project has a screen of its own. A chunk of its
 * own, loaded only for such an address.
 */
import { useEffect, useRef } from 'react';
import type { ProjectOverview } from '@purlay/types';
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { HEALTH_TONE, HEALTH_WORD, HealthMark } from './health';

/**
 * The project the find opened (`?project=`), first on the Overview until a project has a screen of its own: its name, how it
 * is going and its counts, from the overview's answer, with focus on it. One the answer does not hold is not in use.
 */
const OpenedProject = ({
  projectId,
  rows,
}: {
  readonly projectId: string;
  readonly rows: ProjectOverview['rows'];
}): React.JSX.Element => {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  const project = rows.find((row) => row.projectId === projectId);
  useEffect(() => {
    heading.current?.scrollIntoView({ block: 'nearest' });
    heading.current?.focus();
  }, [projectId]);
  return (
    <section
      aria-labelledby="projects-opened-project"
      className="flex flex-col gap-2 rounded-xl border-l-marker border-accent bg-accent-subtle p-3"
    >
      <h2
        ref={heading}
        id="projects-opened-project"
        tabIndex={-1}
        className="flex min-w-0 items-center gap-2 text-label text-ink"
      >
        {project === undefined ? (
          <Icon name="archive" size="sm" />
        ) : (
          <HealthMark health={project.health} />
        )}
        <span className="min-w-0 break-words wrap-anywhere">
          {project === undefined ? t('projects.opened.project') : project.name}
        </span>
      </h2>
      {project === undefined ? (
        <p className="text-body text-ink-muted">{t('projects.opened.project.notInUse')}</p>
      ) : (
        <p className="flex flex-wrap gap-x-3 text-body text-ink-muted">
          <span className={HEALTH_TONE[project.health]}>{t(HEALTH_WORD[project.health])}</span>
          <span>{t('projects.opened.project.open', { count: project.openItems })}</span>
          {project.overdueItems > 0 && (
            <span>{t('projects.opened.project.overdue', { count: project.overdueItems })}</span>
          )}
        </p>
      )}
    </section>
  );
};

export default OpenedProject;
