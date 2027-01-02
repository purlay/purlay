/**
 * What the creation form and its stand-in share (#3200): the form's column, its heading and sentence, and the row of
 * its buttons. Drawn from one place, the stand-in is as tall as the form by construction. In the first chunk, so it
 * takes nothing from the form.
 */
import { useI18n } from '../../i18n/i18n-provider';
import { cn } from '../../ui/cn';

/** `framed` is the page's form, ruled off from what is above; a dialog's is bare. */
export const formClasses = (framed: boolean): string =>
  cn('flex flex-col gap-4', framed && 'border-t-hairline border-border-subtle pt-6');

/** A dialog's footer is at the right; the page's button stands alone. */
export const footerClasses = (hasCancel: boolean): string =>
  cn(hasCancel && 'flex justify-end gap-2');

export const CreateWorkspaceHeading = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <h2 className="text-title text-ink">{t('workspace.create.title')}</h2>
      <p className="text-body text-ink-muted">{t('workspace.create.body')}</p>
    </>
  );
};
