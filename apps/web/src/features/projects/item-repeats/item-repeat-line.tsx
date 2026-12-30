/**
 * The item panel's line for an item that repeats (D-521): how often and when next, a button that opens the Repeat window. An item that
 * does not repeat has no line, nor does one in an archived project or one a guest reads, whom repeats are not shown.
 */
import type { ItemRead } from '../../../data/endpoints/projects-item-repeats';
import { useI18n } from '../../../i18n/i18n-provider';
import { ItemWindowLine } from '../item-window-line';
import { useToday } from '../today';
import { lineWords } from './repeat-words';

export const ItemRepeatLine = ({
  item,
  canEdit,
  onOpen,
}: {
  /** As it was read whole; undefined until then. */
  readonly item: ItemRead | undefined;
  readonly canEdit: boolean;
  /** Absent where there is no way in. */
  readonly onOpen: ((itemId: string) => void) | undefined;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  const today = useToday();
  return item?.repeat === undefined || !canEdit || onOpen === undefined ? null : (
    <ItemWindowLine
      glyph="repeat"
      label={t('projects.itemRepeats.label')}
      words={lineWords(t, locale, item.repeat, today)}
      onOpen={() => {
        onOpen(item.id);
      }}
    />
  );
};
