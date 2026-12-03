/** The List's bar for the chosen items (`tree-view.tsx`). */
import { useState } from 'react';
import type { ProjectStatus } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { Face } from '../parts/face';
import { DOT_TEXT, StatusGlyph, hueOfTone } from '../parts/pill';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkMenu, WorkMenuChoice, WorkMenuLabel } from '../parts/work-menu';
import type { ItemChange, ProjectWork } from './project-views';

/** The bar the chosen items share: how many, their status, their assignee, deleting them, letting them go. */
export const BulkBar = ({
  work,
  change,
  selected,
  onClear,
  onDelete,
}: {
  readonly work: ProjectWork;
  readonly change: ItemChange;
  readonly selected: ReadonlySet<string>;
  readonly onClear: () => void;
  readonly onDelete: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const items = work.items.filter((item) => selected.has(item.id));
  const [statusOpen, setStatusOpen] = useState(false);
  const setStatus = (status: ProjectStatus): void => {
    for (const item of items) {
      if (item.statusId !== status.id) {
        change(item, { statusId: status.id, state: status.category }, { status: status.id });
      }
    }
  };
  return (
    <div
      role="toolbar"
      aria-label={t('projects.list.bulk')}
      className="absolute bottom-6 left-1/2 z-popover flex -translate-x-1/2 animate-rise-in items-center gap-1 rounded-xl bg-table-surface py-1-5 pr-1-5 pl-3-5 whitespace-nowrap shadow-float-edge max-phone:inset-x-0 max-phone:translate-x-0"
    >
      <span className="mr-2 text-control font-semibold tabular-nums">
        {t('projects.list.selected', { count: selected.size })}
      </span>
      <WorkMenu
        side="top"
        open={statusOpen}
        onOpenChange={setStatusOpen}
        label={t('projects.work.status')}
        onKeyDown={(event) => {
          // A status's number chooses it, as the menu shows beside each and as a row's menu does (`row-parts.tsx`).
          const status = /^[1-9]$/.test(event.key)
            ? work.project.statuses[Number(event.key) - 1]
            : undefined;
          if (status === undefined) return;
          event.preventDefault();
          setStatus(status);
          setStatusOpen(false);
        }}
        trigger={
          <WorkButton tier="ghost" glyph="task">
            {t('projects.list.column.status')}
          </WorkButton>
        }
      >
        <WorkMenuLabel>{t('projects.work.status')}</WorkMenuLabel>
        {work.project.statuses.map((status, at) => (
          <WorkMenuChoice
            key={status.id}
            checked={items.every((item) => item.statusId === status.id)}
            shortcut={String(at + 1)}
            mark={
              <span className={DOT_TEXT[hueOfTone(status.tone)]}>
                <StatusGlyph shape={status.glyph} size="sm" />
              </span>
            }
            onSelect={() => {
              setStatus(status);
            }}
          >
            {status.name}
          </WorkMenuChoice>
        ))}
      </WorkMenu>
      <WorkMenu
        side="top"
        label={t('projects.list.column.assignee')}
        trigger={
          <WorkButton tier="ghost" glyph="user">
            {t('projects.list.column.assignee')}
          </WorkButton>
        }
      >
        {work.members.map((member) => (
          <WorkMenuChoice
            key={member.user.id}
            checked={items.every((item) => item.assigneeId === member.user.id)}
            mark={<Face name={member.user.displayName} username={member.user.username} size="xs" />}
            onSelect={() => {
              for (const item of items) {
                if (item.assigneeId !== member.user.id) {
                  change(item, { assigneeId: member.user.id }, { assigneeId: member.user.id });
                }
              }
            }}
          >
            {member.user.displayName}
          </WorkMenuChoice>
        ))}
      </WorkMenu>
      <WorkButton tier="quiet" glyph="trash" onClick={onDelete} className="max-phone:hidden">
        {t('projects.list.delete')}
      </WorkButton>
      <span aria-hidden="true" className="mx-1 h-5 w-hair bg-table-divider" />
      <WorkIconButton glyph="close" label={t('projects.list.clearSelection')} onClick={onClear} />
      <VisuallyHidden>
        <span role="status">{t('projects.list.selected', { count: selected.size })}</span>
      </VisuallyHidden>
    </div>
  );
};
