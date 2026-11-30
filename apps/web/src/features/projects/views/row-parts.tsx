/**
 * What a project's views draw alike (D-366): a type's glyph, the status pill whose menu moves an item between statuses, the
 * assignee's face, and a row's height read from its token, since a window's arithmetic needs it in pixels.
 */
import { useMemo } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { Icon, type GlyphName } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { Avatar } from '../../../ui/avatar';
import { cn } from '../../../ui/cn';
import { Menu, MenuRadioGroup, MenuRadioItem } from '../../../ui/menu';
import { useNarrow } from '../../shell/narrow';
import type { ProjectWork } from './project-views';

/** A pixel length from a token on the root (`--size-row`): the windows are arithmetic on it, so it is read, not written. */
const tokenPixels = (name: string): number =>
  Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 32;

export const useRowHeight = (wide: string, narrowToken: string): number => {
  const narrow = useNarrow();
  return useMemo(() => tokenPixels(narrow ? narrowToken : wide), [narrow, wide, narrowToken]);
};

/** The glyph a type is drawn with. */
export const glyphOf = (work: ProjectWork, item: SnapshotItem): GlyphName => {
  const glyph = work.project.types.find((type) => type.id === item.typeId)?.glyph ?? 'item';
  return `item-${glyph}` as const;
};

/** The status pill of a row, its menu the keyboard's and the pointer's way to move the item between statuses. */
export const StatusMenu = ({
  work,
  item,
  tabIndex,
  onBeforeChange,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly tabIndex: 0 | -1;
  /** Told before the change is shown, so a view can measure what will move. */
  readonly onBeforeChange?: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const status = work.project.statuses.find((each) => each.id === item.statusId);
  const done = item.state === 'done';
  return (
    <Menu
      align="end"
      trigger={
        <button
          type="button"
          tabIndex={tabIndex}
          aria-label={t('projects.work.statusOf', {
            title: item.title,
            status: status?.name ?? '',
          })}
          onClick={(event) => {
            event.stopPropagation();
          }}
          className={cn(
            'inline-flex h-badge max-w-full items-center gap-1 rounded-pill px-2 text-caption font-medium transition-colors duration-feedback ease-standard hover:brightness-110',
            done ? 'bg-success-subtle text-success-text' : 'bg-table-head text-ink-muted',
          )}
        >
          <Icon name={done ? 'task-done' : 'task-open'} size="sm" />
          <span className="truncate">{status?.name}</span>
        </button>
      }
    >
      <MenuRadioGroup
        value={item.statusId}
        onValueChange={(statusId) => {
          const chosen = work.project.statuses.find((each) => each.id === statusId);
          if (chosen === undefined || chosen.id === item.statusId) return;
          onBeforeChange?.();
          work.change(item, { statusId, state: chosen.category }, { status: statusId });
        }}
      >
        {work.project.statuses.map((each) => (
          <MenuRadioItem
            key={each.id}
            value={each.id}
            glyph={each.category === 'done' ? 'task-done' : 'task-open'}
          >
            {each.name}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </Menu>
  );
};

/** The assignee's face, and their name where the row has room. */
export const Assignee = ({
  work,
  item,
  named,
}: {
  readonly work: ProjectWork;
  readonly item: SnapshotItem;
  readonly named: boolean;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (item.assigneeId === null) return null;
  const person = work.members.find((member) => member.user.id === item.assigneeId)?.user;
  if (person === undefined)
    return <span className="truncate text-ink-muted">{t('projects.work.former')}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2" title={person.displayName}>
      <Avatar size="sm" name={person.displayName} username={person.username} />
      {named && <span className="truncate">{person.displayName}</span>}
    </span>
  );
};
