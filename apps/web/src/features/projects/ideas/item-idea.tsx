/**
 * The item panel's link back to the idea its item came from (#2192): a property's row, "Fikir", with the idea's key and title,
 * opening it in Fikirler. An item no idea became, an answer not yet come or a read that failed draw no row: the row says where
 * the item came from, and the item is whole without it. Its own chunk, so the ideas client stays out of the panel's.
 */
import { ideaKey } from '@purlay/types';
import { useQuery } from '@tanstack/react-query';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { IDEA_PARAM } from '../../../router/project-addresses';
import { Link } from '../../../router/router-provider';
import { useWorkspace } from '../../shell/workspace';
import { Prop } from '../item-fields';
import { useIdeasApi } from './ideas-api';

const ItemIdea = ({ itemId }: { readonly itemId: string }): React.ReactNode => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useIdeasApi();
  const { data: idea } = useQuery({
    queryKey: keys.ideaOfWorkItem(workspace.id, itemId),
    queryFn: ({ signal }) => api.ideaOfWorkItem(workspace.id, itemId, signal),
  });
  if (idea === undefined || idea === null) return null;
  return (
    <Prop glyph="idea" label={t('projects.panel.idea')}>
      <Link
        to="projectsIdeas"
        params={{ slug: workspace.slug }}
        search={`${IDEA_PARAM}=${encodeURIComponent(idea.id)}`}
        className="-ml-2 inline-flex min-h-control max-w-full min-w-0 items-center gap-2 rounded-segment px-2 text-control text-ink no-underline transition-colors duration-hover ease-standard hover:bg-table-hover"
      >
        <span className="shrink-0 font-mono text-caption font-medium text-ink-secondary">
          {ideaKey(idea.number)}
        </span>{' '}
        <span className="min-w-0 truncate">{idea.title}</span>
      </Link>
    </Prop>
  );
};

export default ItemIdea;
