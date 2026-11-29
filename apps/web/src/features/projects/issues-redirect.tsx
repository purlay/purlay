/**
 * The address the issues screen had (D-254), kept for bookmarks: it opens the items with no project, every issue among them
 * (D-364), replacing the old address in the history so Back does not return to it.
 */
import { useEffect } from 'react';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';

export const IssuesRedirect = ({
  params,
}: {
  readonly params: Readonly<Record<'slug', string>>;
}): React.JSX.Element => {
  const { navigate } = useRoute();
  useEffect(() => {
    navigate(href('projectsNone', { slug: params.slug }), { replace: true });
  }, [navigate, params.slug]);
  return <></>;
};
