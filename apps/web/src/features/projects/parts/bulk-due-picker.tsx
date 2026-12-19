/**
 * The Due date of the bar for chosen rows (`selection-bar.tsx`), the List's and My work's: the product's menu card holding the
 * date field the panel uses, Set and No due date (built from drawn parts; the design draws the button, not what it opens —
 * owner question Q3). A note may say first whom the change reaches (My work: everyone on the items' projects).
 */
import * as Popover from '@radix-ui/react-popover';
import { useRef, useState } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { BAR_ACTION, OPEN_PRESSED } from './selection-bar';
import { WorkButton } from './work-button';
import { workMenuContentClasses } from './work-menu';

export const BulkDuePicker = ({
  onDue,
  note,
  waiting = false,
  className,
}: {
  readonly onDue: (day: string | null) => void;
  /** While a change of the chosen rows runs: it says so and does not open, keeping the focus. */
  readonly waiting?: boolean;
  readonly note?: string;
  readonly className?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // Read when it is taken: a browser's date field says its value as it pleases while it is typed in.
  const field = useRef<HTMLInputElement>(null);
  const take = (chosen: string | null): void => {
    if (chosen === '') return;
    onDue(chosen);
    setOpen(false);
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next && !waiting);
      }}
    >
      <Popover.Trigger asChild>
        <WorkButton
          tier="ghost"
          glyph="calendar"
          phone="touch"
          aria-disabled={waiting}
          className={cn(OPEN_PRESSED, BAR_ACTION, className)}
        >
          {t('projects.bulk.due')}
        </WorkButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t('projects.bulk.due')}
          className={cn(workMenuContentClasses, 'flex flex-col gap-1 p-2')}
        >
          {note === undefined ? null : (
            <p className="m-0 max-w-menu px-1 pb-1 text-control font-normal whitespace-normal text-ink-tertiary">
              {note}
            </p>
          )}
          <label className="flex flex-col gap-1">
            <VisuallyHidden>{t('projects.bulk.due')}</VisuallyHidden>
            <input
              ref={field}
              type="date"
              // The field is what the button asked for: it takes focus when it opens.
              autoFocus
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                take(event.currentTarget.value);
              }}
              className="h-small rounded-md border-hairline border-table-border bg-table-surface px-2 text-control font-normal text-ink outline-none focus:border-accent focus:shadow-input-focus max-phone:h-touch"
            />
          </label>
          <div className="flex items-center justify-end gap-1">
            <WorkButton
              tier="ghost"
              height="small"
              press="grown"
              phone="touch"
              onClick={() => {
                take(null);
              }}
            >
              {t('projects.bulk.noDue')}
            </WorkButton>
            <WorkButton
              tier="primary"
              height="small"
              press="grown"
              phone="touch"
              onClick={() => {
                take(field.current?.value ?? '');
              }}
            >
              {t('projects.bulk.setDue')}
            </WorkButton>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
