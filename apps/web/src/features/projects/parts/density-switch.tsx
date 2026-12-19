/**
 * The rows' density as a segmented control (approved design, 2026-11-30): its track the well, the chosen part a raised key with a
 * crisp contact shadow and an edge (polish v5.2); each part a glyph whose name is its tip. The Overview's is two-way and this
 * device's; a project's List's is three-way and the view's (D-394 as amended, plan PR 5c).
 */
import type { SavedViewDensity } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Tooltip } from '../../../ui/tooltip';
import { setDensity, useDensity, type Density } from './density';
import { SegmentTrack } from './segment-track';
import type { PhoneHeight } from './work-button';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';

interface Choice<Value extends string> {
  readonly value: Value;
  readonly glyph: WorkGlyphName;
  readonly label:
    'projects.density.comfortable' | 'projects.density.compact' | 'projects.density.spacious';
}

const DEVICE_CHOICES: readonly Choice<Density>[] = [
  { value: 'comfortable', glyph: 'density', label: 'projects.density.comfortable' },
  { value: 'compact', glyph: 'list', label: 'projects.density.compact' },
];

/** The List's, as the design draws them: the fewer the lines, the more air between rows. */
const LIST_CHOICES: readonly Choice<SavedViewDensity>[] = [
  { value: 'compact', glyph: 'density', label: 'projects.density.compact' },
  { value: 'comfortable', glyph: 'density-medium', label: 'projects.density.comfortable' },
  { value: 'spacious', glyph: 'density-spacious', label: 'projects.density.spacious' },
];

/** A segment of a `SegmentTrack`: its raised key is the track's, sliding under the chosen one, so a segment is only its words. */
export const segmentLook = (
  chosen: boolean,
  words: 'pill' | 'control' | 'icon' = 'pill',
  phone?: PhoneHeight,
): string =>
  cn(
    'press-icon inline-flex items-center gap-1 rounded-segment',
    // A glyph alone that is a control by itself (a sort's direction) is the 32px square every target holds to. A 28 segment is
    // pressed over its track's whole 32: its press area reaches into the track's 2px above and below it, never sideways onto
    // its neighbour (UX §13, WCAG 2.5.8). One drawn at the touch 44 on a phone is pressed over just that.
    words === 'icon'
      ? 'size-control justify-center'
      : 'relative h-small after:absolute after:inset-x-0 after:-inset-y-0-5',
    phone === 'touch' && 'max-phone:h-touch max-phone:after:hidden',
    words === 'pill' ? 'px-2 text-pill' : words === 'control' ? 'px-3 text-control' : null,
    chosen ? 'text-ink' : 'text-ink-secondary hover:text-ink',
  );

interface KeysProps<Value extends string> {
  readonly choices: readonly Choice<Value>[];
  readonly chosen: Value;
  readonly onChoose: (value: Value) => void;
  readonly className?: string;
  /** `control`: each key the 32px square a control holds to (in Fields, spec §11); the toolbar's are a pill's height. */
  readonly target?: 'pill' | 'control';
}

const Keys = <Value extends string>({
  choices,
  chosen,
  onChoose,
  className,
  target = 'pill',
}: KeysProps<Value>): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <SegmentTrack
      chosen={chosen}
      role="group"
      aria-label={t('projects.density.label')}
      {...(className === undefined ? {} : { className })}
    >
      {choices.map((choice) => (
        <Tooltip key={choice.value} look="slip" side="bottom" content={t(choice.label)}>
          <button
            type="button"
            aria-pressed={chosen === choice.value}
            aria-label={t(choice.label)}
            onClick={() => {
              onChoose(choice.value);
            }}
            className={segmentLook(chosen === choice.value, target === 'control' ? 'icon' : 'pill')}
          >
            <WorkGlyph name={choice.glyph} size="sm" />
          </button>
        </Tooltip>
      ))}
    </SegmentTrack>
  );
};

type KeysLook = Pick<KeysProps<string>, 'className' | 'target'>;

/** The Overview's: this device's density. */
export const DensitySwitch = (look: KeysLook): React.JSX.Element => (
  <Keys choices={DEVICE_CHOICES} chosen={useDensity()} onChoose={setDensity} {...look} />
);

/** A project's List's: the view's density, which `onChoose` writes to the view. */
export const ListDensitySwitch = ({
  density,
  onChoose,
  ...look
}: KeysLook & {
  readonly density: SavedViewDensity;
  readonly onChoose: (density: SavedViewDensity) => void;
}): React.JSX.Element => (
  <Keys choices={LIST_CHOICES} chosen={density} onChoose={onChoose} {...look} />
);
