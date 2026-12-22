/**
 * What the palette offers from the projects module's own data (Task 3.17): each project the person sees, by its name, under
 * Projects, opening its screen; on Projects' screens, New item, which opens where the sidebar's New item does (`new-item.ts`);
 * and first, the actions of the item in focus, of the items chosen or of an item typed by its key, as the place drawn publishes
 * them (`palette-actions.tsx`, D-420). Loaded with the palette, from the module's chunk, so the shell carries none of it; the rows
 * are handed up as they change.
 */
import { useEffect, useMemo } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import type { PaletteItem } from '../palette/rank';
import { href, isModuleMatch, moduleOf } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { useProjectOverview } from './overview-query';
import { useCanEditProjects } from './projects-api';
import { newItemAddress } from './new-item';
import { useSingleKeys } from '../shortcuts/single-keys-context';
import { groupRows, paletteGroups, usePublishedPlaces } from './palette-actions';

const ProjectsPaletteSource = ({
  onItems,
  from,
  query,
}: {
  readonly onItems: (items: readonly PaletteItem[]) => void;
  readonly from: Element | null;
  readonly query: string;
}): null => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { match, pathname, search, navigate } = useRoute();
  const rows = useProjectOverview().data?.rows;
  // A guest only reads projects (design §6.7): New item is not offered to them.
  const canEdit = useCanEditProjects();
  // New item is offered on Projects' screens alone: in chat it would be a stranger.
  const inProjects = isModuleMatch(match) && moduleOf(match.name) === 'projects';
  // Asked again whenever a place starts or stops publishing, and as the focus and the words change.
  const places = usePublishedPlaces();
  const { shown } = useSingleKeys();
  const actions = useMemo(
    (): readonly PaletteItem[] =>
      paletteGroups(places, { from, query }).flatMap((group) => groupRows(group, shown)),
    [places, from, query, shown],
  );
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
    if (!canEdit || !inProjects) return [...actions, ...projects];
    return [
      ...actions,
      {
        id: 'projects:new-item',
        group: 'views',
        label: t('projects.toolbar.newItem'),
        glyph: 'add',
        recency: '',
        run: (): void => {
          // Where New item opens is one rule, the sidebar's and C's (`new-item.ts`).
          navigate(newItemAddress({ name: match.name, pathname, search }, workspace.slug));
        },
      },
      ...projects,
    ];
  }, [
    rows,
    canEdit,
    inProjects,
    match.name,
    pathname,
    search,
    navigate,
    t,
    workspace.slug,
    actions,
  ]);
  useEffect(() => {
    onItems(items);
  }, [items, onItems]);
  return null;
};

export default ProjectsPaletteSource;
