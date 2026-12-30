/**
 * A form in a dialog that stays on the page while it is closed: each opening is a form of its own, so it starts from what was
 * begun (D-520), and the answer to a press of an earlier opening does not close the one the person is writing in now.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** Another number at each opening; the same through the closing, so that the dialog leaves as it was. */
const useOpening = (open: boolean): number => {
  const [seen, setSeen] = useState({ open, count: 0 });
  if (seen.open !== open) setSeen({ open, count: open ? seen.count + 1 : seen.count });
  return seen.count;
};

export const perOpening = <Props extends { readonly open: boolean }>(
  Form: (props: Props) => React.JSX.Element | null,
): ((props: Props) => React.JSX.Element) => {
  const PerOpening = (props: Props): React.JSX.Element => (
    <Form key={useOpening(props.open)} {...props} />
  );
  return PerOpening;
};

/** Whether the form that asks is still the one on the page: false once it is gone, or opened again since. */
export const useStillHere = (): (() => boolean) => {
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return (): void => {
      here.current = false;
    };
  }, []);
  return useCallback(() => here.current, []);
};
