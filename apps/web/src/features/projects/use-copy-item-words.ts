/**
 * Copies what an item is called elsewhere (D-524): the name of a git branch for it, and the item as Markdown, each said in the Projects
 * toast as every copy is. The screens hold no description, so the item is read when it is asked for, as it is then: its
 * title and its words are of one moment. Nothing is copied where the read fails, and the reason is said.
 */
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type WorkItem } from '@purlay/types';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useContentPorts } from '../content/content-ports';
import { useWorkspace } from '../shell/workspace';
import { branchNameOf, itemMarkdown } from './item-words';
import { useWorkCopier, useWorkToast } from './parts/work-toast';
import { useProjectsApi } from './projects-api';

export const useCopyBranchName = (): ((key: string, title: string) => void) => {
  const { t } = useI18n();
  const copy = useWorkCopier();
  return (key, title) => {
    const name = branchNameOf(key, title);
    copy(name, t('projects.menu.idCopied', { key: name }));
  };
};

/** A description as Markdown: one kept plain with its own marks escaped, or as typed where Markdown cannot say it exactly. */
const bodyOf = async ({ body, bodyFormat }: WorkItem): Promise<string> => {
  if (bodyFormat === 'markdown' || body === '') return body;
  const { plainAsMarkdown } = await import('../content/editing/plain-text');
  return plainAsMarkdown(body) ?? body;
};

/** Copies an item of the project with this key (empty: no project) as Markdown. */
export const useCopyItemMarkdown = (): ((itemId: string, projectKey: string) => void) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { copyWhenRead } = useContentPorts();
  const { show } = useWorkToast();
  const client = useQueryClient();
  const api = useProjectsApi();
  const describe = useDescribeFailure();
  const addressOf = (itemId: string): string =>
    new URL(href('workItem', { slug: workspace.slug, itemId }), window.location.origin).href;
  return (itemId, projectKey) => {
    let unread: { readonly failure: unknown } | null = null;
    let named = '';
    const read = async (): Promise<string> => {
      try {
        const item = await client.query({
          queryKey: keys.workItem(workspace.id, itemId),
          queryFn: ({ signal }) => api.workItem(workspace.id, itemId, signal),
          staleTime: 0,
        });
        const key = item.number === null ? '' : itemKeyOf(projectKey, item.number);
        named = key === '' ? item.title : key;
        return itemMarkdown({ key, title: item.title, body: await bodyOf(item) }, addressOf);
      } catch (failure) {
        unread = { failure };
        throw failure;
      }
    };
    copyWhenRead(read()).then(
      () => {
        show({ message: t('projects.menu.markdownCopied', { item: named }), glyph: 'copy' });
      },
      () => {
        show({
          message: unread === null ? t('failure.copy') : describe(unread.failure),
          tone: 'error',
        });
      },
    );
  };
};
