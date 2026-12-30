import { useI18n } from '../../i18n/i18n-provider';
import type { PropertyOf } from './item-properties';
import { fieldSave } from './views/cell-saves';

/** Saves one of the item's own fields from the panel, measured from the item as it is when it is sent, and kept for the key's Undo. */
export const useSaveField = ({
  work,
  item,
  edits,
}: Pick<PropertyOf, 'work' | 'item' | 'edits'>): ((
  change: Parameters<typeof fieldSave>[3],
) => void) => {
  const { t, locale } = useI18n();
  return (change) => {
    edits.save(item, (now) => fieldSave(t, locale, now, change, work.labels));
  };
};
