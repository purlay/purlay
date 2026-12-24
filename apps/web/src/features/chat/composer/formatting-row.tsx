/**
 * The composer's choices this browser remembers, and the formatting row that a phone draws only on request (D-500): `Aa` opens
 * it and closes it, in every composer on the page at once. A wider window always draws the row and never the button. The
 * formatting's keys work either way.
 */
import { useId, useSyncExternalStore } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { IconButton } from '../../../ui/icon-button';
import type { ComposerPorts } from './composer-ports';

export const readChoice = (storage: ComposerPorts['storage'], key: string): boolean => {
  try {
    return storage?.getItem(key) === 'true';
  } catch {
    return false;
  }
};

export const keepChoice = (storage: ComposerPorts['storage'], key: string, on: boolean): void => {
  try {
    storage?.setItem(key, String(on));
  } catch {
    /* Writing remains available when storage is blocked. */
  }
};

const FORMATTING_ROW_KEY = 'purlay.composerFormatting';

/** The composers on the page that draw the row, told when one of them changes the choice. */
const rowsDrawn = new Set<() => void>();
/** A choice the browser would not keep, held for as long as the page is. */
const unkept = new Map<ComposerPorts['storage'], boolean>();

const watchRow = (changed: () => void): (() => void) => {
  rowsDrawn.add(changed);
  return () => {
    rowsDrawn.delete(changed);
  };
};

const rowChoice = (storage: ComposerPorts['storage']): boolean =>
  unkept.get(storage) ?? readChoice(storage, FORMATTING_ROW_KEY);

const chooseRow = (storage: ComposerPorts['storage'], open: boolean): void => {
  keepChoice(storage, FORMATTING_ROW_KEY, open);
  if (readChoice(storage, FORMATTING_ROW_KEY) === open) unkept.delete(storage);
  else unkept.set(storage, open);
  for (const changed of rowsDrawn) changed();
};

export const useFormattingRow = (
  storage: ComposerPorts['storage'],
): {
  /** Spread on the row. */
  readonly row: { readonly id: string; readonly className: string | undefined };
  /** `Aa`, among the composer's buttons. */
  readonly button: React.JSX.Element;
} => {
  const { t } = useI18n();
  const open = useSyncExternalStore(watchRow, () => rowChoice(storage));
  const id = useId();
  return {
    row: { id, className: open ? undefined : 'max-phone:hidden' },
    button: (
      <IconButton
        label={t('composer.format')}
        glyph="formatting"
        aria-expanded={open}
        aria-controls={id}
        className="aria-expanded:bg-surface-200 aria-expanded:text-ink phone:hidden"
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={(event) => {
          // A row that is not drawn holds no focus: one of its keys hands it to this button, not to the page.
          if (open && document.getElementById(id)?.contains(document.activeElement) === true)
            event.currentTarget.focus();
          chooseRow(storage, !open);
        }}
      />
    ),
  };
};
