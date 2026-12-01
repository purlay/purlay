/**
 * What the palette offers from the projects module's own data (Task 3.17): each project the person sees, by its name, under
 * Projects, opening its screen; and on a project's screen, New item, which opens its add row (`?new=item`). Loaded with the
 * palette, from the module's chunk, so the shell carries none of it; the rows are handed up as they change.
 */
import { useEffect, useMemo } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import type { PaletteItem } from '../palette/rank';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { useProjectOverview } from './overview-query';
import { useCanEditProjects } from './projects-api';

/** The address of a project's screen with its add row opened, keeping the view it was in. */
const withNewItem = (pathname: string, search: string): string => {
  const params = new URLSearchParams(search);
  params.set('new', 'item');
  return `${pathname}?${params.toString()}`;
};

const ProjectsPaletteSource = ({
  onItems,
}: {
  readonly onItems: (items: readonly PaletteItem[]) => void;
}): null => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match, pathname, search, navigate } = useRoute();
  const rows = useProjectOverview().data?.rows;
  // A guest only reads projects (design §6.7): New item is not offered to them.
  const canEdit = useCanEditProjects();
  const onProject = match.name === 'project' && canEdit;
  const items = useMemo((): readonly PaletteItem[] => {
    const section = { id: 'projects', label: t('projects.title') };
    const projects = (rows ?? []).map((row): PaletteItem => ({
      id: `project:${row.projectId}`,
      group: 'places',
      section,
      label: row.name,
      glyph: 'projects',
      recency: '',
      run: (): void => {
        navigate(href('project', { slug: workspace.slug, projectId: row.projectId }));
      },
    }));
    if (!onProject) return projects;
    return [
      {
        id: 'projects:new-item',
        group: 'views',
        label: t('projects.toolbar.newItem'),
        glyph: 'add',
        recency: '',
        run: (): void => {
          navigate(withNewItem(pathname, search));
        },
      },
      ...projects,
    ];
  }, [rows, onProject, pathname, search, navigate, t, workspace.slug]);
  useEffect(() => {
    onItems(items);
  }, [items, onItems]);
  return null;
};

export default ProjectsPaletteSource;
