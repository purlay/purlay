/** A phone's sheet for an item made or followed (D-532): what its row does at a desk, without a section to move to. */
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { NO_SECTIONS } from './model';
import { RowSheet } from './move-menu';
import type { RowProject } from './my-work-data';
import type { RowActions } from './my-work-row';

export const ListSheet = ({
  item,
  name,
  project,
  today,
  canEdit,
  actions,
  onClose,
}: {
  readonly item: WorkItem;
  readonly name: string;
  readonly project: RowProject | undefined;
  readonly today: string;
  /** Whether the item is changed from here: open, and a member's. */
  readonly canEdit: boolean;
  readonly actions: RowActions;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <RowSheet
      item={item}
      name={name}
      current={null}
      counts={NO_SECTIONS}
      today={today}
      canEdit={canEdit}
      dueNote={
        project === undefined
          ? t('projects.mine.dueNoteNoProject')
          : t('projects.mine.dueNote', { project: project.detail.name })
      }
      onClose={onClose}
      onDone={() => {
        actions.markDone(item);
      }}
      onDue={(day) => {
        actions.setDue(item, day);
      }}
      onOpen={() => {
        actions.open(item);
      }}
      {...(item.state === 'open'
        ? {
            onRemind: (): void => {
              actions.remind(item);
            },
          }
        : {})}
      {...(canEdit
        ? {
            onSelect: (): void => {
              actions.choose(item.id);
            },
          }
        : {})}
    />
  );
};
