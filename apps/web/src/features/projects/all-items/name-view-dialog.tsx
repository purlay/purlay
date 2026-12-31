/**
 * A workspace view's name, asked for as it is made (with who sees it) or renamed: the server's refusals (a name taken, the
 * limit) are said by the write, and the dialog stays open with the words.
 */
import { useId, useState } from 'react';
import { SAVED_VIEW_NAME_MAX, savedViewName, type SavedViewVisibility } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { Checkbox } from '../../../ui/checkbox';
import { WorkButton } from '../parts/work-button';
import { WorkDialog } from '../parts/work-dialog';
import { WorkInput } from '../parts/work-field';

export const NameViewDialog = ({
  title,
  initial,
  asksWho,
  onSubmit,
  onClose,
}: {
  readonly title: string;
  readonly initial: string;
  /** Whether who sees it is asked: a new view's alone. */
  readonly asksWho: boolean;
  /** Whether it was taken. */
  readonly onSubmit: (name: string, visibility: SavedViewVisibility) => Promise<boolean>;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const id = useId();
  const [name, setName] = useState(initial);
  const [shared, setShared] = useState(false);
  const [sending, setSending] = useState(false);
  const send = async (): Promise<void> => {
    if (sending || savedViewName(name) === '') return;
    setSending(true);
    const taken = await onSubmit(savedViewName(name), shared ? 'shared' : 'personal');
    setSending(false);
    if (taken) onClose();
  };
  return (
    <WorkDialog
      narrow
      onClose={onClose}
      title={title}
      description={t(asksWho ? 'projects.allItems.view.who' : 'projects.allItems.view.name')}
      closeLabel={t('common.close')}
      footer={
        <>
          <WorkButton height="primary" phone="touch" onClick={onClose}>
            {t('common.cancel')}
          </WorkButton>
          <WorkButton
            tier="primary"
            height="primary"
            phone="touch"
            disabled={savedViewName(name) === '' || sending}
            onClick={() => {
              void send();
            }}
          >
            {t('projects.allItems.view.submit')}
          </WorkButton>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label htmlFor={id} className="text-pill-small font-medium text-ink">
          {t('projects.allItems.view.name')}
        </label>
        <WorkInput
          id={id}
          value={name}
          maxLength={SAVED_VIEW_NAME_MAX}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        {asksWho ? (
          <label className="flex items-start gap-2 text-control text-ink">
            <Checkbox
              checked={shared}
              onChange={(event) => {
                setShared(event.target.checked);
              }}
            />
            <span>
              <span className="block">{t('projects.allItems.view.share')}</span>
              <span className="block text-pill-small text-ink-tertiary">
                {t(
                  shared
                    ? 'projects.allItems.view.everyoneSub'
                    : 'projects.allItems.view.onlyMeSub',
                )}
              </span>
            </span>
          </label>
        ) : null}
      </form>
    </WorkDialog>
  );
};
