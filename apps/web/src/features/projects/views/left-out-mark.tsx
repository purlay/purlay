/**
 * The mark of an item a change of many left out, beside its title in the List (`list-title-cell.tsx`): the run's toast has said
 * why, so the title keeps its room. Its reason is its tip, under the pointer or, a Tab from the row, the keyboard's focus;
 * pressed, it is the row's own click. A finger has no tip to rest on, so with nothing but touch the mark is pressed for its
 * reason, over a finger's 44, and the item is not opened (#2772).
 */
import * as Popover from '@radix-ui/react-popover';
import { lengthPx } from '@purlay/tokens';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { PRESS_AREA } from '../../../ui/press-area';
import { slipClasses, Tooltip } from '../../../ui/tooltip';
import { isTouchOnly } from '../../../ui/touch-only';
import { VisuallyHidden } from '../../../ui/visually-hidden';

const GAP_PX = lengthPx['space-1-5'];
const EDGE_PX = lengthPx['space-2'];
const MARK = '-mx-1 shrink-0 cursor-default rounded-check px-1 text-fine-loose text-pill-red-ink';

export const LeftOutMark = ({
  words,
  tabIndex,
}: {
  /** Why it was left out. */
  readonly words: string;
  readonly tabIndex: number;
}): React.JSX.Element => {
  const { t } = useI18n();
  const said = (
    <>
      <span aria-hidden="true">{t('projects.bulk.notChanged')}</span>
      <VisuallyHidden>{words}</VisuallyHidden>
    </>
  );
  if (!isTouchOnly())
    return (
      <Tooltip look="slip" side="bottom" content={words}>
        <button type="button" tabIndex={tabIndex} className={MARK}>
          {said}
        </button>
      </Tooltip>
    );
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        tabIndex={tabIndex}
        // On a phone the mark stands near its row's top, past which nothing is pressed: its 44 reach down from there.
        className={cn(
          MARK,
          PRESS_AREA,
          'max-phone:coarse:after:-top-1 max-phone:coarse:after:translate-y-0',
        )}
        // The row's click opens the item.
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        {said}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          sideOffset={GAP_PX}
          collisionPadding={EDGE_PX}
          aria-label={t('projects.bulk.notChanged')}
          className={cn(slipClasses, 'outline-none')}
          // Drawn elsewhere on the page, its clicks still reach the row through React.
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          {words}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
