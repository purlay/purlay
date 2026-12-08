/**
 * A link put into an item's description (`description-editor.tsx`), in the Projects dialog: its address, checked as the
 * renderer checks it (`SafeHref`: http, https or mailto, nothing else), and the words that show. Cancelling changes nothing.
 */
import { useId, useState } from 'react';
import { SafeHref } from '@purlay/markdown';
import { useI18n } from '../../i18n/i18n-provider';
import { WorkButton } from './parts/work-button';
import { WorkDialog } from './parts/work-dialog';
import { FieldError, fieldLabelClasses, WorkInput } from './parts/work-field';

export const DescriptionLink = ({
  selection,
  existing,
  onInsert,
  onRemove,
  onClose,
}: {
  /** The words selected when the link was asked for: its address when they are one, else its words. */
  readonly selection: string;
  /** The link the caret is in, to change or take away. */
  readonly existing: { readonly label: string; readonly address: string } | null;
  readonly onInsert: (label: string, address: string) => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const formId = useId();
  const problemId = useId();
  const selectedAddress = SafeHref.of(selection.trim());
  const [address, setAddress] = useState(existing?.address ?? selectedAddress?.href ?? '');
  const [label, setLabel] = useState(
    existing?.label ?? (selectedAddress === null ? selection : ''),
  );
  const [invalid, setInvalid] = useState(false);
  return (
    // Its keys and its submit are its own: portaled, the dialog is still a React child of what holds the description (the New
    // item dialog's form, the item panel), which must neither create nor close on them. Radix hears Escape on the document.
    <div
      className="contents"
      onKeyDown={(event) => {
        event.stopPropagation();
      }}
      onSubmit={(event) => {
        event.stopPropagation();
      }}
    >
      <WorkDialog
        narrow
        onClose={onClose}
        title={t(existing === null ? 'composer.link.title' : 'composer.link.editTitle')}
        description={t('composer.link.description')}
        closeLabel={t('common.close')}
        footer={
          <>
            {existing !== null && (
              <WorkButton tier="ghost" className="mr-auto" onClick={onRemove}>
                {t('composer.link.remove')}
              </WorkButton>
            )}
            <WorkButton tier="secondary" onClick={onClose}>
              {t('common.cancel')}
            </WorkButton>
            <WorkButton tier="primary" type="submit" form={formId}>
              {t(existing === null ? 'composer.link.insert' : 'composer.link.save')}
            </WorkButton>
          </>
        }
      >
        <form
          id={formId}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (SafeHref.of(address.trim()) === null) {
              setInvalid(true);
              return;
            }
            onInsert(label, address.trim());
          }}
        >
          <label className="block">
            <span className={fieldLabelClasses}>{t('composer.link.address')}</span>
            <WorkInput
              type="url"
              value={address}
              placeholder="https://"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              invalid={invalid}
              {...(invalid ? { 'aria-describedby': problemId } : {})}
              onChange={(event) => {
                setAddress(event.target.value);
                setInvalid(false);
              }}
            />
          </label>
          {invalid && <FieldError id={problemId}>{t('composer.link.invalid')}</FieldError>}
          <label className="block">
            <span className={fieldLabelClasses}>{t('composer.link.text')}</span>
            <WorkInput
              value={label}
              onChange={(event) => {
                setLabel(event.target.value);
              }}
            />
          </label>
        </form>
      </WorkDialog>
    </div>
  );
};
