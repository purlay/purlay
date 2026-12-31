/** The assigned work's list, once there is something to draw: its tools, the sections and their rows. */
import { useRef } from 'react';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { WorkError } from '../parts/work-states';
import { AssignedSheet } from './my-work-assigned-sheet';
import { AssignedTable } from './my-work-assigned-table';
import { MyWorkBar } from './my-work-bar';
import { chooseAllOf } from './my-work-columns';
import { MyWorkContextMenu } from './my-work-context-menu';
import { LiftedRow } from './my-work-drag-marks';
import { ListNotices } from './my-work-list-notices';
import { foldByKey } from './my-work-lines';
import type { MyWorkRead } from './my-work-read';
import type { MyReminders } from './my-work-reminders';
import { rowKeyOf } from './my-work-row';
import { MyWorkTools } from './my-work-tools';
import { MineWaiting } from './my-work-waiting';
import { useAssignedList, type AssignedList } from './use-assigned-list';

const AssignedRows = ({ list }: { readonly list: AssignedList }): React.JSX.Element => {
  const { items, view, choice, menu, lines } = list;
  const { canEdit, chosen, actions, projectOf } = view;
  return (
    <AssignedTable
      lines={lines}
      view={view}
      heights={list.heights}
      handle={list.handle}
      listBox={list.listBox}
      chooseAll={chooseAllOf(chosen, choice.order, choice)}
      probe={items.keyColumn.probe}
      moveFrom={foldByKey(lines, list.folds)}
      bar={
        chosen.size > 0 ? (
          <MyWorkBar
            items={choice.chosenItems}
            canEdit={canEdit}
            bulk={list.bulk}
            onSettled={choice.settled}
            onClear={choice.clearFromBar}
          />
        ) : null
      }
      menu={
        menu.target === null ? null : (
          <MyWorkContextMenu
            menu={menu}
            target={menu.target}
            itemOf={(itemId) => items.byId.get(itemId)}
            canEdit={canEdit}
            projectOf={projectOf}
            keyOf={items.keyOf}
            nameOf={items.nameOf}
            actions={actions}
            bulk={list.bulk}
            letGo={choice.letGo}
            askMove={(item) => {
              list.askMove(item.id);
            }}
          />
        )
      }
    />
  );
};

/** The copy of the carried row under the pointer. */
const Carried = ({ list }: { readonly list: AssignedList }): React.JSX.Element | null => {
  const { drag, items } = list;
  const item = drag.state === null ? undefined : items.byId.get(drag.state.itemId);
  if (drag.state === null || item === undefined) return null;
  return (
    <LiftedRow
      lifted={drag.lifted}
      drag={drag.state}
      item={item}
      itemKey={rowKeyOf(item, items.projectOf(item))}
      keyWidth={items.keyColumn.width}
    />
  );
};

export const MyWorkList = ({
  data,
  reminders,
}: {
  readonly data: MyWorkRead;
  readonly reminders: MyReminders;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const list = useAssignedList(data, reminders);
  const { items, view, sheetItem } = list;
  const { projects } = items;
  // Whether the rows were drawn once: only the first draw waits for the projects they name.
  const drawnOnce = useRef(false);

  // A row draws its project's key, statuses and done status: the list waits until every project it names is read the first time
  // it draws, and a project that could not be read is said with Retry, never drawn as an item in no project. Later, a row of a
  // project not read yet (an item just made in it) is drawn without them for the moment it takes.
  const unread = data.items.some(
    (each) => each.projectId !== null && !projects.byId.has(each.projectId),
  );
  if (unread && projects.pending && !drawnOnce.current) return <MineWaiting />;
  drawnOnce.current = true;
  if (unread && !projects.pending)
    return (
      <WorkError
        className="mt-4"
        title={t('projects.mine.error.title')}
        body={describe(projects.failure)}
        retryLabel={t('common.retry')}
        failure={projects.failure}
        // New item stands in the head beside it for whoever may add one: Retry is then the secondary (D-441).
        retryTier={view.canEdit ? 'secondary' : 'primary'}
        onRetry={projects.retry}
      />
    );

  return (
    <>
      <MyWorkTools search={list.search} onSearch={list.setSearch} onReminders={reminders.list} />
      <ListNotices canEdit={view.canEdit} capped={data.capped} count={data.items.length} />
      <AssignedRows list={list} />
      <Carried list={list} />
      <VisuallyHidden>
        <span aria-live="polite">{list.said}</span>
      </VisuallyHidden>
      {sheetItem === undefined ? null : (
        <AssignedSheet
          item={sheetItem}
          name={items.nameOf(sheetItem)}
          project={items.projectOf(sheetItem)}
          data={data}
          counts={items.counts}
          canEdit={view.canEdit}
          actions={view.actions}
          onClose={list.closeSheet}
          onRemind={reminders.remind}
          onSelect={list.choice.choose}
        />
      )}
    </>
  );
};
