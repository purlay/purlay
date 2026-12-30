/**
 * What a message's row opens on itself, with the one list of its acts (`message-acts.tsx`): under the row a menu, by Shift+F10; on a
 * touch screen a sheet at the foot, by More (D-536, D-539).
 */
import { useRef } from 'react';
import { ActionSheet } from '../../../ui/action-sheet';
import { AnchoredMenu } from '../../../ui/menu';
import { focusRow } from './active-row';
import type { RowMenuAt } from './row-menu-at';

export const RowMenu = ({
  at,
  onAt,
  touch,
  subject,
  head,
  acts,
  toComposer,
}: {
  readonly at: RowMenuAt;
  readonly onAt: (at: RowMenuAt | null) => void;
  readonly touch: boolean;
  /** Whose message it is: its name. */
  readonly subject: string;
  /** Over the sheet's rows: the reactions, which a desk's bar has beside its More. */
  readonly head: React.ReactNode;
  readonly acts: (onQuoted: () => void) => React.ReactNode;
  /** A quote's words are in the composer: the focus goes there, not back to the row (D-213). */
  readonly toComposer: () => void;
}): React.JSX.Element => {
  const quoted = useRef(false);
  const close = (): void => {
    onAt({ ...at, anchor: null });
  };
  const closed = (): void => {
    onAt(null);
    if (quoted.current) toComposer();
    // The editor opened in the message keeps the focus it has taken.
    else if (!at.row.contains(document.activeElement)) focusRow(at.row);
  };
  // The sheet does what was chosen once it has closed, so a quote's focus is the last thing it moves.
  return touch ? (
    <ActionSheet
      title={subject}
      open={at.anchor !== null}
      onClose={close}
      onClosed={closed}
      head={head}
    >
      {acts(toComposer)}
    </ActionSheet>
  ) : (
    <AnchoredMenu anchor={at.anchor} label={subject} onClose={close} onClosed={closed}>
      {acts(() => {
        quoted.current = true;
      })}
    </AnchoredMenu>
  );
};
