/**
 * The password of the sign-in card: the field with *Show password* inside it, and *Forgot your password?* at the end of its
 * label's row. The value stays the browser's own (no `value`), so what a password manager wrote before the page was listening
 * is kept and read when the form is sent.
 *
 * *Show password* keeps the focus and the caret in the field. Whether it is shown is the form's to say (`shown`), because the
 * form hides it again as the request leaves: a manager keeps what was sent from a password field as a password.
 */
import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';
import { TextField } from '../../ui/text-field';
import { PASSWORD_FIELD_MAX } from '../password/password-rules';

interface PasswordFieldProps {
  readonly field: React.RefObject<HTMLInputElement | null>;
  readonly defaultValue: string;
  readonly describedBy: string;
  readonly invalid: boolean;
  readonly shown: boolean;
  readonly onShow: (shown: boolean) => void;
  readonly onEdit: () => void;
  /** Whether Caps Lock is on, as the last key pressed in the field said; off once the field is left. */
  readonly onCapsLock: (on: boolean) => void;
  readonly labelEnd?: React.ReactNode;
}

export const PasswordField = ({
  field,
  defaultValue,
  describedBy,
  invalid,
  shown,
  onShow,
  onEdit,
  onCapsLock,
  labelEnd,
}: PasswordFieldProps): React.JSX.Element => {
  const { t } = useI18n();
  const toggle = useRef<HTMLButtonElement>(null);
  const readCapsLock = (event: React.KeyboardEvent): void => {
    onCapsLock(event.getModifierState('CapsLock'));
  };
  return (
    <TextField
      ref={field}
      label={t('signIn.password.label')}
      name="password"
      type={shown ? 'text' : 'password'}
      defaultValue={defaultValue}
      required
      maxLength={PASSWORD_FIELD_MAX}
      autoComplete="current-password"
      autoCapitalize="none"
      spellCheck={false}
      enterKeyHint="go"
      invalid={invalid}
      describedBy={describedBy}
      onChange={onEdit}
      onKeyDown={readCapsLock}
      onKeyUp={readCapsLock}
      onBlur={() => {
        onCapsLock(false);
      }}
      labelEnd={labelEnd}
      trailing={
        <button
          ref={toggle}
          type="button"
          aria-label={t('signIn.password.show')}
          aria-pressed={shown}
          data-door="reveal"
          className="inline-flex size-8 items-center justify-center rounded-sm text-ink-subtle transition-colors duration-hover ease-standard hover:bg-surface-200 hover:text-ink aria-pressed:text-accent-text"
          onMouseDown={(event) => {
            // The press would take the focus, and the caret with it.
            event.preventDefault();
          }}
          onClick={() => {
            const input = field.current;
            const caret = input === null ? null : [input.selectionStart, input.selectionEnd];
            // Drawn now: a changed type drops the caret, which is put back after it.
            flushSync(() => {
              onShow(!shown);
            });
            if (input === null || caret === null || document.activeElement === toggle.current)
              return;
            input.focus();
            input.setSelectionRange(caret[0] ?? null, caret[1] ?? null);
          }}
        >
          <Icon name={shown ? 'preview-struck' : 'preview'} />
        </button>
      }
    />
  );
};
