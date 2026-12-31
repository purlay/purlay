/** The phone's sheet of a row of the assigned work, with the moves to a section. */
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useToday } from '../today';
import type { RowProject } from './my-work-data';
import type { MyWorkRead } from './my-work-read';
import type { RowActions } from './my-work-row';
import { RowSheet } from './move-menu';
import { sectionOf, type SectionKey } from './model';

export const AssignedSheet = ({
  item,
  name,
  project,
  data,
  counts,
  canEdit,
  actions,
  onClose,
  onRemind,
  onSelect,
}: {
  readonly item: WorkItem;
  readonly name: string;
  readonly project: RowProject | undefined;
  readonly data: MyWorkRead;
  readonly counts: Readonly<Record<SectionKey, number>>;
  readonly canEdit: boolean;
  readonly actions: RowActions;
  readonly onClose: () => void;
  readonly onRemind: (item: WorkItem) => void;
  readonly onSelect: (itemId: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const today = useToday();
  return (
    <RowSheet
      item={item}
      name={name}
      current={sectionOf(data, item.id)}
      counts={counts}
      today={today}
      canEdit={canEdit}
      dueNote={
        project === undefined
          ? t('projects.mine.dueNoteNoProject')
          : t('projects.mine.dueNote', { project: project.detail.name })
      }
      onClose={onClose}
      onMove={(to) => {
        actions.move?.(item, to);
      }}
      onDone={() => {
        actions.markDone(item);
      }}
      onDue={(day) => {
        actions.setDue(item, day);
      }}
      onOpen={() => {
        actions.open(item);
      }}
      onRemind={() => {
        onRemind(item);
      }}
      onSelect={() => {
        onSelect(item.id);
      }}
    />
  );
};
