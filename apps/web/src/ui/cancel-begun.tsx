/**
 * Cancel in a form that keeps what was begun (D-520): nothing of it comes back, and the form closes (D-549). The one Cancel of
 * every such form of Chat and Settings; Projects' is `features/projects/parts/work-cancel.tsx`, the same act on its own button.
 */
import { useI18n } from '../i18n/i18n-provider';
import { Button, type ButtonProps } from './button';

/** What a form keeps for its next opening, let go for good (`useBegunDraft`, `useBegunForm`). */
export interface BegunWords {
  readonly done: () => void;
}

export const cancelBegun = (begun: BegunWords, onClose: () => void): void => {
  begun.done();
  onClose();
};

export const CancelBegun = ({
  begun,
  onClose,
  children,
  ...look
}: Pick<ButtonProps, 'variant' | 'disabled'> & {
  readonly begun: BegunWords;
  readonly onClose: () => void;
  /** Its word, where nothing is left to cancel; `Cancel` by default. */
  readonly children?: string | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <Button
      {...look}
      onClick={() => {
        cancelBegun(begun, onClose);
      }}
    >
      {children ?? t('common.cancel')}
    </Button>
  );
};
