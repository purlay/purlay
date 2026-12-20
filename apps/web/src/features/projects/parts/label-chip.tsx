/**
 * A label as the views draw it (D-439, spec §3.2, §14): a quiet chip — a dot in the label's tone, its name in the secondary ink,
 * a hairline round it — never a filled pill, which a status and a priority speak in, so a row holds one colour field per fact.
 * The dot is drawn alone where a label heads a group, inside the group's pill of its tone.
 */
import type { ProjectLabel } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { DOT_TEXT, hueOfTone, type Hue } from './pill';

/** A label's tone as a dot: the hue's dot colour, a mark beside words, never read on its own. */
export const LabelDot = ({
  hue,
  className,
}: {
  readonly hue: Hue;
  readonly className?: string;
}): React.JSX.Element => (
  <span
    aria-hidden="true"
    className={cn('size-1-5 shrink-0 rounded-pill bg-current', DOT_TEXT[hue], className)}
  />
);

/**
 * A label as the List's row says it, in its cell and on the phone's line (D-457): its dot and its name, no hairline, so the
 * row's only capsule is its status. The editors and the filters keep the chip.
 */
export const LabelMark = ({
  label,
}: {
  readonly label: Pick<ProjectLabel, 'name' | 'tone'>;
}): React.JSX.Element => (
  <span className="inline-flex min-w-0 items-center gap-1-5 whitespace-nowrap text-ink-secondary">
    <LabelDot hue={hueOfTone(label.tone)} />
    <span className="min-w-0 truncate">{label.name}</span>
  </span>
);

export const LabelChip = ({
  label,
  className,
}: {
  readonly label: Pick<ProjectLabel, 'name' | 'tone'>;
  readonly className?: string;
}): React.JSX.Element => (
  <span
    className={cn(
      'inline-flex h-5 min-w-0 items-center gap-1-25 rounded-chip border-hairline border-table-divider pr-1-75 pl-1-5 text-fine whitespace-nowrap text-ink-secondary',
      className,
    )}
  >
    <LabelDot hue={hueOfTone(label.tone)} />
    <span className="min-w-0 truncate">{label.name}</span>
  </span>
);
