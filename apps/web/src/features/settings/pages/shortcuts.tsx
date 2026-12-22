/**
 * Keyboard shortcuts (D-146): the same reference `Cmd/Ctrl+/` opens, as a page — each group a card, so
 * it reads like the rest of the settings and can be linked to. Above it, the one choice about them: whether
 * a letter or a digit pressed on its own is a shortcut (D-453), the same switch the reference has at its top.
 */
import { useId, useMemo } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { Checkbox } from '../../../ui/checkbox';
import { useModules } from '../../session/session';
import { isMacPlatform, keyLabels } from '../../shortcuts/platform';
import { ShortcutList } from '../../shortcuts/shortcuts-dialog';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { SettingsCard, SettingsPage, SettingsRow } from '../page';

export const ShortcutsPage = (): React.JSX.Element => {
  const { t } = useI18n();
  const modules = useModules();
  const mac = useMemo(() => isMacPlatform(navigator), []);
  const { on, change } = useSingleKeys();
  const id = useId();
  return (
    <SettingsPage title={t('shortcuts.title')} description={t('shortcuts.description')}>
      <SettingsCard>
        <SettingsRow
          label={t('shortcuts.singleKeys')}
          description={t('shortcuts.singleKeysHint', { mod: keyLabels(mac).mod })}
          htmlFor={id}
          descriptionId={`${id}-hint`}
          toggle
        >
          <Checkbox
            id={id}
            checked={on}
            aria-describedby={`${id}-hint`}
            onChange={(event) => {
              change(event.target.checked);
            }}
          />
        </SettingsRow>
      </SettingsCard>
      <SettingsCard>
        {/* Static words, in a page that scrolls: a keyboard reaches them by a stop of their own, or cannot scroll them. */}
        <div
          role="region"
          aria-label={t('shortcuts.title')}
          tabIndex={0}
          className="flex flex-col gap-6 px-6 py-5 max-narrow:px-4"
        >
          <ShortcutList mac={mac} modules={modules} level={2} />
        </div>
      </SettingsCard>
    </SettingsPage>
  );
};
