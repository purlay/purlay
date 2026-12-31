/** What the New item window's "create and add another" button shows: its words and the keys that press it. */
import { useI18n } from '../../i18n/i18n-provider';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { usePhone } from '../shell/narrow';

/** The keys that press the button they stand on; a phone has none to press. */
export const KeyCaps = ({ caps }: { readonly caps: readonly string[] }): React.JSX.Element => (
  <span aria-hidden="true" className="ml-1 inline-flex items-center gap-0-5 max-phone:hidden">
    {caps.map((cap) => (
      <kbd
        key={cap}
        className="inline-grid h-kbd min-w-kbd place-items-center rounded-check bg-surface-well px-1 font-sans text-door text-ink-tertiary"
      >
        {cap}
      </kbd>
    ))}
  </span>
);

/**
 * A phone draws the end of the button's name alone, so the sheet's three buttons stand in one row (#3048). The name a reader
 * hears is whole, and holds the words drawn.
 */
export const AnotherWords = (): React.ReactNode => {
  const { t } = useI18n();
  const phone = usePhone();
  if (!phone) return t('projects.newItem.createAnother');
  return (
    <>
      <VisuallyHidden>{t('projects.newItem.createAnother')}</VisuallyHidden>
      <span aria-hidden="true">{t('projects.newItem.createAnotherShort')}</span>
    </>
  );
};
