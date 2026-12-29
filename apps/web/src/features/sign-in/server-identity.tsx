/**
 * Which server this is, said where the password is typed: the name its administrator gave it, where they gave one, and its
 * host, always. The card draws it twice, in its brand side and in its compact head, and the stylesheet shows one.
 */
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { VisuallyHidden } from '../../ui/visually-hidden';

/** The product's own name is what a server nobody named answers with; it says nothing here. */
export const UNNAMED_SERVER = 'Purlay';

export const ServerIdentity = ({
  displayName,
}: {
  readonly displayName: string | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <p className="sign-in-server text-caption">
      <span aria-hidden="true" data-door="glyph" className="inline-flex">
        <Icon name="server" size="lg" />
      </span>
      {displayName !== undefined && displayName !== UNNAMED_SERVER && (
        <b className="break-words text-label">{displayName}</b>
      )}
      <span data-door="host">
        <VisuallyHidden>{t('signIn.server')} </VisuallyHidden>
        <code className="break-words font-mono">{window.location.host}</code>
      </span>
    </p>
  );
};

/**
 * The product's mark and name, as the card's brand side and its compact head draw them. The mark stands on the theme's own
 * ground, so it is drawn in the colours made for it: the style shows the one of the two that fits (D-485).
 */
export const Wordmark = (): React.JSX.Element => (
  <div aria-hidden="true" className="sign-in-wordmark flex items-center gap-2-5">
    <img src="/purlay-mark.svg" alt="" data-ground="light" className="size-7" />
    <img src="/purlay-mark-dark.svg" alt="" data-ground="dark" className="size-7" />
    Purlay
  </div>
);
