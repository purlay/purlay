/**
 * The menu and the copies of rows that are of any project (My work, the list over every project): one drawing of the menu for
 * the row or the rows asked, and one rule for what is copied of them.
 */
import { NO_PROJECT_ID } from '../../../router/project-addresses';
import { useI18n } from '../../../i18n/i18n-provider';
import type { ItemActionRuns } from '../item-actions';
import { useCopyBranchName, useCopyItemMarkdown } from '../use-copy-item-words';
import {
  ContextAnchor,
  contextTrigger,
  type ContextTarget,
  type ItemContextMenu,
} from './item-context-menu';
import { ItemActionMenu, useCopyItemAddresses, useCopyItemIds } from './item-menu';
import { WorkMenuLabel } from './work-menu';

export interface CopiedRow {
  readonly itemId: string;
  /** Null for an item in no project. */
  readonly projectId: string | null;
  /** Null where it has none, or where its project is not read: nothing is copied or named by it then. */
  readonly key: string | null;
  readonly title: string;
  /** Its project's key, empty where it is not known. */
  readonly projectKey: string;
}

/** The copies offered of these rows: the key of each only where every one has one, a branch and the words of one alone. */
export const useCopyRuns = (): ((rows: readonly CopiedRow[]) => ItemActionRuns) => {
  const copyIds = useCopyItemIds();
  const copyLinks = useCopyItemAddresses();
  const copyBranch = useCopyBranchName();
  const copyMarkdown = useCopyItemMarkdown();
  return (rows) => {
    const [only] = rows.length === 1 ? rows : [];
    const keys = rows.flatMap((row) => row.key ?? []);
    const onlyKey = only?.key ?? null;
    return {
      ...(keys.length === rows.length
        ? {
            'copy-id': (): void => {
              copyIds(keys);
            },
          }
        : {}),
      'copy-link': (): void => {
        copyLinks(
          rows.map(({ itemId, projectId }) => ({ itemId, projectId: projectId ?? NO_PROJECT_ID })),
        );
      },
      ...(only === undefined
        ? {}
        : {
            'copy-markdown': (): void => {
              copyMarkdown(only.itemId, only.projectKey);
            },
          }),
      ...(only === undefined || onlyKey === null
        ? {}
        : {
            'copy-branch': (): void => {
              copyBranch(onlyKey, only.title);
            },
          }),
    };
  };
};

/** The menu opened from a row, or from one of the rows chosen, which gives the focus back to that row. */
export const RowsContextMenu = <S,>({
  menu,
  target,
  label,
  count,
  onFocusBack,
  children,
}: {
  readonly menu: ItemContextMenu<S>;
  readonly target: ContextTarget<S>;
  /** The menu's name. */
  readonly label: string;
  /** How many rows it is for: several are said at its head. */
  readonly count: number;
  readonly onFocusBack: () => void;
  /** Its entries, worked out only while it is open. */
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <ContextAnchor box={target.box}>
      <ItemActionMenu
        key={target.n}
        align="start"
        label={label}
        trigger={contextTrigger(label)}
        open={target.open}
        onOpenChange={(open) => {
          if (!open) menu.close(target.n);
        }}
        onClosed={() => {
          menu.closed(target.n, onFocusBack);
        }}
      >
        {count > 1 ? <WorkMenuLabel>{t('projects.list.selected', { count })}</WorkMenuLabel> : null}
        {children}
      </ItemActionMenu>
    </ContextAnchor>
  );
};
