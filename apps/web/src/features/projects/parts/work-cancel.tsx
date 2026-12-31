/** Cancel in a form of Projects that keeps what was begun: nothing of it comes back, and the form closes (D-549). */
import { useI18n } from '../../../i18n/i18n-provider';
import { cancelBegun, type BegunWords } from '../../../ui/cancel-begun';
import { WorkButton, type WorkButtonProps } from './work-button';

export const WorkCancel = ({
  begun,
  onClose,
  ...look
}: Pick<WorkButtonProps, 'tier' | 'height' | 'phone' | 'className'> & {
  readonly begun: BegunWords;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkButton
      height="primary"
      {...look}
      onClick={() => {
        cancelBegun(begun, onClose);
      }}
    >
      {t('common.cancel')}
    </WorkButton>
  );
};
