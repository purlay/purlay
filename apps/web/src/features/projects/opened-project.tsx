/**
 * A project the find opened (`?project=`) that the overview does not hold: archived or deleted, so it has no row in the table.
 * Said as that, with where archived ones are, and focused, so the find's Enter lands on words and not on nothing. A project the
 * overview holds is its own row in the table, marked and focused there. A chunk of its own, loaded only for such an address.
 */
import { useEffect, useRef } from 'react';
import { Icon } from '../../components/icon';
import { focusOnArrival } from '../../ui/ask-for-focus';
import { useI18n } from '../../i18n/i18n-provider';

const OpenedProject = (): React.JSX.Element => {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.scrollIntoView({ block: 'nearest' });
    focusOnArrival(heading.current);
  }, []);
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
        <Icon name="archive" size="sm" />
        {t('projects.opened.project')}
      </h2>
      <p className="text-body text-ink-muted">{t('projects.opened.project.notInUse')}</p>
    </section>
  );
};

export default OpenedProject;
