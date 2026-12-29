/** Which of a project's template windows is open (D-516): the list, or an item being saved as one. */
import { useMemo, useState } from 'react';

export interface TemplateDialogs {
  readonly listed: boolean;
  /** The item being saved as a template. */
  readonly savingId: string | null;
  readonly list: () => void;
  readonly save: (itemId: string) => void;
  readonly close: () => void;
}

type Open = { readonly kind: 'list' } | { readonly kind: 'save'; readonly itemId: string };

/** The ways to open and close them are the same functions at every drawing. */
export const useTemplateDialogs = (): TemplateDialogs => {
  const [open, setOpen] = useState<Open | null>(null);
  const ways = useMemo(
    () => ({
      list: (): void => {
        setOpen({ kind: 'list' });
      },
      save: (itemId: string): void => {
        setOpen({ kind: 'save', itemId });
      },
      close: (): void => {
        setOpen(null);
      },
    }),
    [],
  );
  return {
    listed: open?.kind === 'list',
    savingId: open?.kind === 'save' ? open.itemId : null,
    ...ways,
  };
};
