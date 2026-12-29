/** A menu's words over its choices: a heading of their own, or the name of the radio group they stand in (#1873). */
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { useId } from 'react';

const labelClasses = 'px-2 py-1 text-label text-ink-muted';

export const MenuLabel = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => <RadixMenu.Label className={labelClasses}>{children}</RadixMenu.Label>;

interface MenuRadioGroupProps {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  /** What the choices are about, drawn over them and said as their group's name (#1873). */
  readonly label?: string;
  readonly children: React.ReactNode;
}

export const MenuRadioGroup = ({
  value,
  onValueChange,
  label,
  children,
}: MenuRadioGroupProps): React.JSX.Element => {
  const labelId = useId();
  return (
    <RadixMenu.RadioGroup
      value={value}
      onValueChange={onValueChange}
      {...(label === undefined ? {} : { 'aria-labelledby': labelId })}
    >
      {label === undefined ? null : (
        <RadixMenu.Label id={labelId} className={labelClasses}>
          {label}
        </RadixMenu.Label>
      )}
      {children}
    </RadixMenu.RadioGroup>
  );
};
