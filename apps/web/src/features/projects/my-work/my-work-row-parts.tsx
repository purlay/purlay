/**
 * The parts of My work's row (`my-work-row.tsx`) with a look or a state of their own: the box that chooses it, its status, and
 * the two that only some lists draw — Move to (the assigned work), and who has the item (those made and followed, D-532).
 */
import { useState } from 'react';
import type { User, WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { movementClass } from '../../../ui/motion';
import { StatusGlyph } from '../../../ui/status-glyph';
import { Face } from '../parts/face';
import { hueOfTone, pillLook } from '../parts/pill';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { chooseBoxClasses } from '../views/row-look';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import type { SectionKey } from './model';
import { MoveMenu } from './move-menu';
import type { RowProject } from './my-work-data';

export const ChooseBox = ({
  item,
  chosen,
  reduced,
  choose,
}: {
  readonly item: WorkItem;
  readonly chosen: boolean;
  readonly reduced: boolean;
  readonly choose: (itemId: string, range?: boolean) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <button
      type="button"
      role="checkbox"
      tabIndex={-1}
      aria-checked={chosen}
      aria-label={t('projects.list.select', { title: item.title })}
      onClick={(event) => {
        event.stopPropagation();
        choose(item.id, event.shiftKey);
      }}
      className={chooseBoxClasses(chosen)}
    >
      {chosen ? (
        <WorkGlyph name="check" size="xs" className={movementClass('mark-settle', reduced)} />
      ) : null}
    </button>
  );
};

/** The item's status as its project names it; one in no project is open or done. */
export const RowStatus = ({
  item,
  project,
}: {
  readonly item: WorkItem;
  readonly project: RowProject | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  const status = project?.detail.statuses.find((each) => each.id === item.statusId);
  if (status !== undefined)
    return (
      <span className={pillLook(hueOfTone(status.tone), 'md')}>
        <StatusGlyph shape={status.glyph} />
        {status.name}
      </span>
    );
  const done = item.state === 'done';
  return (
    <span className={pillLook(done ? 'green' : 'neutral', 'md')}>
      <StatusGlyph shape={done ? 'check' : 'dashed'} />
      {t(done ? 'projects.none.status.done' : 'projects.none.status.open')}
    </span>
  );
};

/** The row's Move to and its menu of sections, opened by its button, M or the menu key. */
export const RowMove = ({
  item,
  name,
  section,
  counts,
  moveAsked,
  onMove,
  focusRow,
}: {
  readonly item: WorkItem;
  readonly name: string;
  readonly section: SectionKey;
  readonly counts: Readonly<Record<SectionKey, number>>;
  /** M was pressed on the row: its menu opens (a number that changes each press). */
  readonly moveAsked: number;
  readonly onMove: ((item: WorkItem, to: SectionKey) => void) | null;
  readonly focusRow: (itemId: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { shown } = useSingleKeys();
  const [open, setOpen] = useState(false);
  // Opened from the keyboard (M, the menu key), the focus follows the item to where it went; opened by the pointer, the list
  // stays where the person is working.
  const [byKey, setByKey] = useState(false);
  const [askedSeen, setAskedSeen] = useState(moveAsked);
  if (askedSeen !== moveAsked) {
    setAskedSeen(moveAsked);
    if (moveAsked > 0) {
      setByKey(true);
      setOpen(true);
    }
  }
  return (
    <MoveMenu
      current={section}
      counts={counts}
      open={open}
      onOpenChange={setOpen}
      label={t('projects.mine.moveToFor', { key: name })}
      onMove={(to) => {
        onMove?.(item, to);
      }}
      onClosed={(personGone) => {
        if (byKey && !personGone) focusRow(item.id);
        setByKey(false);
      }}
      trigger={
        <WorkIconButton
          glyph="move"
          tabIndex={-1}
          label={t('projects.mine.moveTo')}
          shortcut={shown('M')}
          onClick={(event) => {
            event.stopPropagation();
          }}
          className="[&_svg]:transition-transform [&_svg]:duration-hover [&_svg]:ease-standard hover:[&_svg]:translate-x-0-5"
        />
      }
    />
  );
};

/** Who has an item: a person, nobody, somebody who left, or not known until the people are read. */
export type RowAssignee = User | 'nobody' | 'left' | 'unread';

/** On a phone the face alone, its name said: the second line has the project and the date to hold too. */
export const PhonePerson = ({ who }: { readonly who: RowAssignee }): React.JSX.Element | null =>
  typeof who === 'string' ? null : (
    <Face name={who.displayName} username={who.username} size="xs" label={who.displayName} />
  );

export const RowPerson = ({ who }: { readonly who: RowAssignee }): React.JSX.Element | null => {
  const { t } = useI18n();
  if (who === 'unread') return null;
  if (who === 'nobody') return <span className="text-ink-tertiary">—</span>;
  if (who === 'left')
    return (
      <WorkGlyph name="user" label={t('projects.work.former')} className="text-ink-tertiary" />
    );
  // The face alone, its name said and its tip: these rows hold a project beside the title, which keeps the room.
  return <Face name={who.displayName} username={who.username} size="sm" label={who.displayName} />;
};
