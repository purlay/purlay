/** "Manage labels…" in a menu of the project's screen (D-528): there for whoever may manage them, where the menu is a label's. */
import { useI18n } from '../../../i18n/i18n-provider';
import { WorkMenuItem } from '../parts/work-menu';
import { useManageLabels } from './label-management';

export const ManageLabelsItem = ({
  offered,
  onSelect,
}: {
  /** Whether what the menu is of has to do with labels. */
  readonly offered: boolean;
  /** Chosen: given what opens the dialog, to call once the menu has gone and the focus is back where the menu was opened from. */
  readonly onSelect: (openLabels: () => void) => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const openLabels = useManageLabels();
  if (!offered || openLabels === null) return null;
  return (
    <WorkMenuItem
      glyph="edit"
      onSelect={() => {
        onSelect(openLabels);
      }}
    >
      {t('projects.labels.manage')}
    </WorkMenuItem>
  );
};
