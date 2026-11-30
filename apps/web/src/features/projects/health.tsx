/**
 * How a project's health is drawn (design §6.5): a word and a glyph, coloured with the danger, warning and success families
 * and the muted ink, so the colour never carries the meaning alone. The health itself is the server's, from `project-overview`.
 */
import type { ProjectOverview } from '@purlay/types';
import { Icon, type GlyphName } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';

export type Health = ProjectOverview['rows'][number]['health'];

/** The order the overview groups by: what needs the meeting first. */
export const HEALTHS: readonly Health[] = ['late', 'at_risk', 'on_track', 'done'];

const GLYPH: Readonly<Record<Health, GlyphName>> = {
  late: 'warning',
  at_risk: 'sending',
  on_track: 'item-item',
  done: 'resolved',
};

export const HEALTH_TONE: Readonly<Record<Health, string>> = {
  late: 'text-danger-text',
  at_risk: 'text-warning-text',
  on_track: 'text-ink-muted',
  done: 'text-success-text',
};

/** The same tones on a table's grounds, which are lighter than the page in the dark themes: their own tokens hold AA there. */
export const HEALTH_TABLE_TONE: Readonly<Record<Health, string>> = {
  late: 'text-table-danger-text',
  at_risk: 'text-table-warning-text',
  on_track: 'text-ink-muted',
  done: 'text-table-success-text',
};

export const HEALTH_WORD = {
  late: 'projects.health.late',
  at_risk: 'projects.health.atRisk',
  on_track: 'projects.health.onTrack',
  done: 'projects.health.done',
} as const satisfies Readonly<Record<Health, string>>;

/** The health's glyph in its tone, with its word for a screen reader when no word is drawn beside it. */
export const HealthMark = ({
  health,
  className,
  onTable = false,
}: {
  readonly health: Health;
  readonly className?: string;
  /** Drawn on a table's ground, in the table's tones. */
  readonly onTable?: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        'inline-flex shrink-0',
        (onTable ? HEALTH_TABLE_TONE : HEALTH_TONE)[health],
        className,
      )}
    >
      <Icon name={GLYPH[health]} size="sm" label={t(HEALTH_WORD[health])} />
    </span>
  );
};
