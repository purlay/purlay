/**
 * The rows' density as a two-way segmented control (approved design, 2026-11-30): its track the well, the chosen half a raised
 * key with a crisp contact shadow and an edge (polish v5.2); each half a glyph whose name is its tip.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Tooltip } from '../../../ui/tooltip';
import { setDensity, useDensity, type Density } from './density';
import { SegmentTrack } from './segment-track';
import { WorkGlyph } from './work-glyph';

const CHOICES = [
  { value: 'comfortable', glyph: 'density', label: 'projects.density.comfortable' },
  { value: 'compact', glyph: 'list', label: 'projects.density.compact' },
] as const;

/** A segment of a `SegmentTrack`: its raised key is the track's, sliding under the chosen one, so a segment is only its words. */
export const segmentLook = (chosen: boolean, words: 'pill' | 'control' | 'icon' = 'pill'): string =>
  cn(
    'press-icon inline-flex items-center gap-1 rounded-segment',
    // A glyph alone that is a control by itself (a sort's direction) is the 32px square every target holds to.
    words === 'icon' ? 'size-control justify-center' : 'h-small',
    words === 'pill' ? 'px-2 text-pill' : words === 'control' ? 'px-3 text-control' : null,
    chosen ? 'text-ink' : 'text-ink-secondary hover:text-ink',
  );

export const DensitySwitch = ({
  className,
  target = 'pill',
}: {
  readonly className?: string;
  /** `control`: each key the 32px square a control holds to (in Fields, spec §11); the toolbar's are a pill's height. */
  readonly target?: 'pill' | 'control';
}): React.JSX.Element => {
  const { t } = useI18n();
  const density = useDensity();
  return (
    <SegmentTrack
      chosen={density}
      role="group"
      aria-label={t('projects.density.label')}
      {...(className === undefined ? {} : { className })}
    >
      {CHOICES.map((choice) => (
        <Tooltip key={choice.value} look="slip" side="bottom" content={t(choice.label)}>
          <button
            type="button"
            aria-pressed={density === choice.value}
            aria-label={t(choice.label)}
            onClick={() => {
              setDensity(choice.value satisfies Density);
            }}
            className={segmentLook(
              density === choice.value,
              target === 'control' ? 'icon' : 'pill',
            )}
          >
            <WorkGlyph name={choice.glyph} size="sm" />
          </button>
        </Tooltip>
      ))}
    </SegmentTrack>
  );
};
