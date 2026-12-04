/**
 * A project's health as a pill (approved design, 2026-11-30): its shape, its word for a screen reader, and its reason in a few
 * words, in the health's hue. The Overview's rows and cards and a project's header draw the same one.
 */
import type { OverviewRow } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { HEALTH_WORD, type Health } from '../health';
import { healthWords, noWorkWord } from '../health-words';
import { healthShapeOf } from '../projects-sidebar';
import { HealthGlyph, Pill, type Hue } from './pill';
import { useWorkspaceDays } from '../workspace-days';

/** A health's hue (spec §1.5): late red, at risk amber, on track green, done grey. */
export const HEALTH_HUE: Readonly<Record<Health, Hue>> = {
  late: 'red',
  at_risk: 'amber',
  on_track: 'green',
  done: 'neutral',
};

/** The health's pill: its shape, its word for a screen reader, and the reason in a few words. */
export const HealthPill = ({
  row,
  small = false,
}: {
  readonly row: OverviewRow;
  readonly small?: boolean;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { dayOf } = useWorkspaceDays();
  const shape = healthShapeOf(row);
  return (
    <Pill hue={shape === 'empty' ? 'neutral' : HEALTH_HUE[row.health]} size={small ? 'sm' : 'md'}>
      <HealthGlyph health={shape} size="sm" />
      <VisuallyHidden>{`${t(noWorkWord(row) ?? HEALTH_WORD[row.health])}: `}</VisuallyHidden>
      {healthWords(t, locale, row, dayOf)}
    </Pill>
  );
};
