/**
 * The entries of an item's menu, each written once (design §6.34): the List's row, the Board's card and the panel each put the
 * ones they offer in their own menu, so an entry reads, looks and acts the same wherever it is. G1.2 makes the three menus one.
 */
import { projectItemHref } from '../../../router/project-addresses';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { WorkMenuItem } from './work-menu';
import { useWorkCopier } from './work-toast';

/** Copies an item's address, as Projects opens it, and says so in the Projects toast. */
export const useCopyItemLink = (projectId: string): ((itemId: string) => void) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const copy = useWorkCopier();
  return (itemId) => {
    copy(
      new URL(projectItemHref(workspace.slug, projectId, itemId), window.location.origin).href,
      t('projects.head.linkCopied'),
    );
  };
};

/** Open: the item in the panel. */
export const OpenEntry = ({ onSelect }: { readonly onSelect: () => void }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenuItem glyph="arrow-right" shortcut="↵" onSelect={onSelect}>
      {t('projects.list.open')}
    </WorkMenuItem>
  );
};

/** Assign to me: off where it is the viewer's already. */
export const AssignToMeEntry = ({
  disabled,
  onSelect,
}: {
  readonly disabled: boolean;
  readonly onSelect: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenuItem glyph="user" disabled={disabled} onSelect={onSelect}>
      {t('projects.list.assignMe')}
    </WorkMenuItem>
  );
};

/** Copy link (`useCopyItemLink`). */
export const CopyLinkEntry = ({
  onSelect,
}: {
  readonly onSelect: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenuItem glyph="link" onSelect={onSelect}>
      {t('projects.list.copyLink')}
    </WorkMenuItem>
  );
};

/** Delete, in red: the place that offers it asks first. */
export const DeleteEntry = ({ onSelect }: { readonly onSelect: () => void }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenuItem glyph="trash" danger onSelect={onSelect}>
      {t('projects.list.delete')}
    </WorkMenuItem>
  );
};
