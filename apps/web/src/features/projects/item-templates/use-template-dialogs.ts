/** Which of a project's template windows is open (D-516): an item being saved as one. */
import { useMemo, useState } from 'react';

export interface TemplateDialogs {
  /** The item being saved as a template. */
  readonly savingId: string | null;
  readonly save: (itemId: string) => void;
  readonly close: () => void;
}

/** The ways to open and close it are the same functions at every drawing. */
export const useTemplateDialogs = (): TemplateDialogs => {
  const [savingId, setSavingId] = useState<string | null>(null);
  const ways = useMemo(
    () => ({
      save: (itemId: string): void => {
        setSavingId(itemId);
      },
      close: (): void => {
        setSavingId(null);
      },
    }),
    [],
  );
  return { savingId, ...ways };
};
