/** The line over My work's list: its search, a phone's way to the person's reminders, and a desk's hints of the keys. */
import { Kbd } from '../../../ui/kbd';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { usePhone } from '../../shell/narrow';
import { WorkIconButton } from '../parts/work-button';
import { toolbarSearchClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { StepKeys } from './move-menu';

export const MyWorkTools = ({
  search,
  onSearch,
  onReminders,
}: {
  readonly search: string;
  readonly onSearch: (search: string) => void;
  readonly onReminders: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  // M on a row is a single key (D-453): its hint is not drawn while they are off.
  const keys = useSingleKeys();
  const phone = usePhone();
  return (
    // Under the head with no tab row between (D-389): a group's step (24) away from the lede, not a line's.
    <div className="mt-6 flex flex-wrap items-center gap-2">
      <label className="relative flex items-center max-phone:flex-1">
        <VisuallyHidden>{t('projects.mine.search')}</VisuallyHidden>
        <WorkGlyph
          name="search"
          className="pointer-events-none absolute left-3 text-ink-tertiary"
        />
        <input
          type="search"
          value={search}
          autoComplete="off"
          placeholder={t('projects.mine.search')}
          onChange={(event) => {
            onSearch(event.target.value);
          }}
          className={toolbarSearchClasses}
        />
      </label>
      {phone ? (
        <WorkIconButton
          glyph="reminder"
          label={t('projects.itemReminders.mine.open')}
          className="border-hairline border-button-edge bg-table-surface shadow-control"
          onClick={onReminders}
        />
      ) : null}
      <p
        aria-label={t('projects.mine.hints')}
        className="m-0 ml-auto flex items-center gap-4 text-control font-normal text-ink-tertiary max-phone:hidden"
      >
        {keys.on && (
          <span className="inline-flex items-center gap-1">
            <Kbd>M</Kbd>
            {t('projects.mine.hint.move')}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <StepKeys />
          {t('projects.mine.hint.step')}
        </span>
      </p>
    </div>
  );
};
