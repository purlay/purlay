/**
 * What the palette offers from the projects module's own data (Task 3.17): each project the person sees, by its name, under
 * Projects, opening its screen; and on Projects' screens, New item, which opens the add row (`?new=item`) of the project's screen
 * or of No project (G1.4). Loaded with the
 * palette, from the module's chunk, so the shell carries none of it; the rows are handed up as they change.
 */
import { useEffect, useMemo } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import type { PaletteItem } from '../palette/rank';
import { href, isModuleMatch, moduleOf } from '../../router/routes';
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
  // A project's screen and No project open their own add line; elsewhere in Projects, No project's (G1.4).
  const addsHere = match.name === 'project' || match.name === 'projectsNone';
  // New item is offered on Projects' screens alone: in chat it would be a stranger.
  const inProjects = isModuleMatch(match) && moduleOf(match.name) === 'projects';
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
    if (!canEdit || !inProjects) return projects;
    return [
      {
        id: 'projects:new-item',
        group: 'views',
        label: t('projects.toolbar.newItem'),
        glyph: 'add',
        recency: '',
        run: (): void => {
          navigate(
            addsHere
              ? withNewItem(pathname, search)
              : withNewItem(href('projectsNone', { slug: workspace.slug }), ''),
          );
        },
      },
      ...projects,
    ];
  }, [rows, canEdit, inProjects, addsHere, pathname, search, navigate, t, workspace.slug]);
  useEffect(() => {
    onItems(items);
  }, [items, onItems]);
  return null;
};

export default ProjectsPaletteSource;
