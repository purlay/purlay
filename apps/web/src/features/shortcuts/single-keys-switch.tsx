/**
 * The switch for single-key shortcuts at the top of the shortcut list (D-453 §1, design §5): a check box with its name and what
 * it turns off, where a person reading the keys learns they can be turned off. The settings page draws the same choice as one of
 * its rows (`settings/pages/shortcuts.tsx`).
 */
import { useId } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { Checkbox } from '../../ui/checkbox';
import { keyLabels } from './platform';
import { useSingleKeys } from './single-keys-context';

export const SingleKeysSwitch = ({ mac }: { readonly mac: boolean }): React.JSX.Element => {
  const { t } = useI18n();
  const { on, change } = useSingleKeys();
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-6 border-b-hairline border-border-subtle pb-4">
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={id} className="text-label text-ink">
          {t('shortcuts.singleKeys')}
        </label>
        <p id={`${id}-hint`} className="text-label font-normal text-ink-muted">
          {t('shortcuts.singleKeysHint', { mod: keyLabels(mac).mod })}
        </p>
      </div>
      <Checkbox
        id={id}
        checked={on}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          change(event.target.checked);
        }}
      />
    </div>
  );
};
