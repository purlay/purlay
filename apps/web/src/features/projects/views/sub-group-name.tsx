/**
 * A sub-group's name in its heading (D-542), as the approved screens draw it: its mark, its name and its count in plain words,
 * where its group above wears the pill.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { StatusGlyph } from '../../../ui/status-glyph';
import { Face } from '../parts/face';
import { LabelDot } from '../parts/label-chip';
import { DOT_TEXT, PriorityGlyph } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';
import type { GroupLine } from './group-lines';
import type { ProjectWork } from './project-views';
import { lookOf } from './row-parts';

interface NameParts {
  readonly line: GroupLine;
  readonly work: Pick<ProjectWork, 'project' | 'members'>;
}

/** What stands before the name: what an item's row draws of the same thing, a person's face among them. */
const NameMark = ({ line: { mark, hue }, work }: NameParts): React.JSX.Element | null => {
  switch (mark?.kind) {
    case 'person': {
      const person = work.members.find(({ user }) => user.id === mark.personId)?.user;
      return person === undefined ? (
        <WorkGlyph name="user" size="sm" className="text-ink-tertiary" />
      ) : (
        <Face name={person.displayName} username={person.username} size="sm" />
      );
    }
    case 'status':
      return <StatusGlyph shape={lookOf(work, mark.statusId).shape} className={DOT_TEXT[hue]} />;
    case 'flag':
      return <WorkGlyph name="flag" size="sm" className="text-ink-tertiary" />;
    case 'dot':
      return <LabelDot hue={hue} />;
    case 'priority':
      return mark.priority === 'none' ? null : (
        <PriorityGlyph priority={mark.priority} hue={hue} className={DOT_TEXT[hue]} />
      );
    case undefined:
      return null;
  }
};

export const SubGroupName = ({ line, work }: NameParts): React.JSX.Element => {
  const { format } = useI18n();
  return (
    <span
      data-group-name=""
      className="inline-flex min-w-0 items-center gap-1-75 text-control font-medium whitespace-nowrap text-ink"
    >
      <NameMark line={line} work={work} />
      <span className="truncate" title={line.title}>
        {line.title}
      </span>
      <span className="font-normal text-ink-tertiary tabular-nums">
        {format.number(line.count)}
      </span>
    </span>
  );
};
