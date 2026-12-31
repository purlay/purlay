/**
 * Where an item goes in My work (D-386, design spec v1 §3): the Move to menu of a row (its quick button, or M), and on a phone the
 * row's sheet from the bottom, its Move to page of four 44px rows. Both open on the current section, checked; both say first
 * that only the person sees where their items sit, since the due date beside it is everybody's.
 */
import * as RadixDialog from '@radix-ui/react-dialog';
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { useState } from 'react';
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { Kbd } from '../../../ui/kbd';
import { MenuTrigger } from '../../../ui/menu-trigger';
import { StatusGlyph } from '../../../ui/status-glyph';
import { sheetAtFoot } from '../../../ui/window-foot';
import { workDialogOverlayClasses } from '../parts/work-dialog';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import {
  WorkMenuContent,
  WorkMenuLabel,
  WorkMenuNote,
  WorkMenuSeparator,
  workMenuItemClasses,
} from '../parts/work-menu';
import { quickDays } from '../parts/day-picker-model';
import { weekday } from '../dashboard/days';
import { SECTION_KEYS, type SectionKey } from './model';

const SECTION_GLYPH: Readonly<Record<Exclude<SectionKey, 'plan'>, WorkGlyphName>> = {
  today: 'sun',
  next_week: 'calendar',
  later: 'clock',
};

/** A section's mark: To plan's dashed ring (a thing not yet placed), the sun, a week's calendar, a later clock. */
export const SectionMark = ({
  section,
  className,
}: {
  readonly section: SectionKey;
  readonly className?: string;
}): React.JSX.Element =>
  section === 'plan' ? (
    <span className={cn('inline-flex', className)}>
      <StatusGlyph shape="dashed" />
    </span>
  ) : (
    <WorkGlyph name={SECTION_GLYPH[section]} {...(className === undefined ? {} : { className })} />
  );

/** The key hint the design draws: Alt (⌥ on a Mac) and the two arrows. */
export const StepKeys = (): React.JSX.Element => (
  <span className="inline-flex items-center gap-0-5" aria-hidden="true">
    <Kbd>Alt</Kbd>
    <Kbd>↑</Kbd>
    <Kbd>↓</Kbd>
  </span>
);

/** The menu's current entry takes the focus once the menu has placed itself (Radix focuses its content first). */
const focusOnOpen = (element: HTMLDivElement | null): void => {
  if (element !== null)
    requestAnimationFrame(() => {
      element.focus();
    });
};

interface MoveMenuProps {
  readonly current: SectionKey;
  readonly counts: Readonly<Record<SectionKey, number>>;
  readonly onMove: (to: SectionKey) => void;
  readonly trigger: React.ReactElement;
  readonly label: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Where the focus goes when the menu closes: the row, not the hidden quick button (spec §3). */
  readonly onClosed: (personGone: boolean) => void;
}

export const MoveMenu = ({
  current,
  counts,
  onMove,
  trigger,
  label,
  open,
  onOpenChange,
  onClosed,
}: MoveMenuProps): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <RadixMenu.Root open={open} onOpenChange={onOpenChange}>
      <MenuTrigger open={open} onOpenChange={onOpenChange}>
        {trigger}
      </MenuTrigger>
      <RadixMenu.Portal>
        <WorkMenuContent
          align="end"
          label={label}
          className="min-w-menu-move"
          onClose={() => {
            onOpenChange(false);
          }}
          onCloseAutoFocus={(event) => {
            const personGone = event.defaultPrevented;
            event.preventDefault();
            onClosed(personGone);
          }}
        >
          <WorkMenuLabel glyph="eye">{t('projects.mine.moveNote')}</WorkMenuLabel>
          <WorkMenuSeparator />
          <RadixMenu.RadioGroup value={current}>
            {SECTION_KEYS.map((section) => (
              <RadixMenu.RadioItem
                key={section}
                value={section}
                // Opened on the current section, so ↑↓ then Enter is the shortest way to the next.
                {...(section === current ? { ref: focusOnOpen } : {})}
                onSelect={() => {
                  onMove(section);
                }}
                className={cn(workMenuItemClasses, 'text-ink')}
              >
                <SectionMark section={section} className="text-ink-tertiary" />
                <span className="min-w-0 flex-1 truncate">
                  {t(`projects.mine.section.${section}`)}
                </span>
                {section === current ? (
                  <WorkGlyph name="check" className="ml-auto text-accent-text" />
                ) : (
                  <span className="ml-auto text-fine-loose text-ink-tertiary tabular-nums">
                    {format.number(counts[section])}
                  </span>
                )}
              </RadixMenu.RadioItem>
            ))}
          </RadixMenu.RadioGroup>
          {current === 'plan' ? null : (
            <>
              <WorkMenuSeparator />
              <WorkMenuNote>
                <StepKeys />
                {t('projects.mine.hint.step')}
              </WorkMenuNote>
            </>
          )}
        </WorkMenuContent>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
};

/** A 44px row of the sheet: its glyph, its words, what it leads to or holds at its end. */
const sheetRowClasses =
  'flex h-touch w-full items-center gap-3 rounded-md px-2 text-left text-row text-ink transition-colors duration-hover ease-standard hover:bg-table-hover active:bg-table-selected';

/** One of the sheet's actions; one that opens a page of its own says where it stands now, and has a mark at its end. */
const SheetRow = ({
  glyph,
  leadsTo,
  onPress,
  children,
}: {
  readonly glyph: WorkGlyphName;
  readonly leadsTo?: string;
  readonly onPress: () => void;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <button type="button" onClick={onPress} className={sheetRowClasses}>
    <WorkGlyph name={glyph} className="text-ink-tertiary" />
    <span className="flex-1">{children}</span>
    {leadsTo === undefined ? null : (
      <>
        {leadsTo === '' ? null : <span className="text-control text-ink-tertiary">{leadsTo}</span>}
        <WorkGlyph name="chevron-right" size="sm" className="text-ink-tertiary" />
      </>
    )}
  </button>
);

type SheetPage = 'root' | 'move' | 'due';

interface RowSheetProps {
  readonly item: WorkItem;
  readonly name: string;
  /** The person's own section it is in; none in a list without them (D-532), whose sheet has no Move to. */
  readonly current: SectionKey | null;
  readonly counts: Readonly<Record<SectionKey, number>>;
  readonly today: string;
  /** Whether the person changes the item (a member): a guest's sheet has Move to and Open only. */
  readonly canEdit: boolean;
  readonly dueNote: string;
  readonly onClose: () => void;
  /** Left out with no `current`: there is no section to move it to. */
  readonly onMove?: (to: SectionKey) => void;
  readonly onDone: () => void;
  readonly onDue: (day: string | null) => void;
  readonly onOpen: () => void;
  /** None for an item that is done. */
  readonly onRemind?: () => void;
  /** Chooses the row for the bar, as a box does at a desk (G1.5b); none where no row is chosen. */
  readonly onSelect?: () => void;
}

/** The sheet's Move to page: My work's sections, the item's own ticked, the others with how many they hold. */
const MovePage = ({
  back,
  current,
  counts,
  onChoose,
}: Pick<RowSheetProps, 'counts'> & {
  readonly current: SectionKey;
  readonly back: React.ReactNode;
  readonly onChoose: (to: SectionKey) => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <>
      {back}
      <RadixDialog.Title className="m-0 mt-2 px-2 text-row font-semibold">
        {t('projects.mine.moveTo')}
      </RadixDialog.Title>
      <p className="m-0 mb-2 px-2 pt-1 text-control text-ink-tertiary">
        {t('projects.mine.moveNote')}
      </p>
      {SECTION_KEYS.map((section) => (
        <button
          key={section}
          type="button"
          aria-current={section === current ? 'true' : undefined}
          onClick={() => {
            onChoose(section);
          }}
          className={sheetRowClasses}
        >
          <SectionMark section={section} className="text-ink-tertiary" />
          <span className="flex-1">{t(`projects.mine.section.${section}`)}</span>
          {section === current ? (
            <WorkGlyph name="check" className="text-accent-text" />
          ) : (
            <span className="text-control text-ink-tertiary tabular-nums">
              {format.number(counts[section])}
            </span>
          )}
        </button>
      ))}
    </>
  );
};

/** The sheet's Due date page: the days a due date is most often set to, and none. */
const DuePage = ({
  back,
  item,
  today,
  note,
  onDue,
}: Pick<RowSheetProps, 'item' | 'today' | 'onDue'> & {
  readonly back: React.ReactNode;
  readonly note: string;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const days = quickDays(today);
  return (
    <>
      {back}
      <RadixDialog.Title className="m-0 mt-2 px-2 text-row font-semibold">
        {t('projects.mine.dueDate')}
      </RadixDialog.Title>
      <p className="m-0 mb-2 px-2 pt-1 text-control text-ink-tertiary">{note}</p>
      {(
        [
          ['calendar', t('date.today'), days.today],
          ['arrow-right', t('projects.day.tomorrow'), days.tomorrow],
          ['timeline', t('projects.day.nextWeek'), days.nextWeek],
        ] as const
      ).map(([glyph, words, day]) => (
        <button
          key={day}
          type="button"
          aria-current={item.dueOn === day ? 'true' : undefined}
          onClick={() => {
            onDue(day);
          }}
          className={sheetRowClasses}
        >
          <WorkGlyph name={glyph} className="text-ink-tertiary" />
          <span className="flex-1">{words}</span>
          <span className="text-control text-ink-tertiary">{weekday(locale, day)}</span>
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          onDue(null);
        }}
        className={sheetRowClasses}
      >
        <WorkGlyph name="close" className="text-ink-tertiary" />
        {t('projects.day.none')}
      </button>
    </>
  );
};

/**
 * A row's actions on a phone (spec §3): a sheet from the bottom over the softer scrim, a grabber, then Mark done, Due date ›,
 * Move to ›, Remind me, Open item; Due date and Move to open a page of their own in the sheet with Back. There is no drag on a phone.
 */
export const RowSheet = ({
  item,
  name,
  current,
  counts,
  today,
  canEdit,
  dueNote,
  onClose,
  onMove,
  onDone,
  onDue,
  onOpen,
  onRemind,
  onSelect,
}: RowSheetProps): React.JSX.Element => {
  const { t } = useI18n();
  const [page, setPage] = useState<SheetPage>('root');
  const back = (
    <button
      type="button"
      onClick={() => {
        setPage('root');
      }}
      className="-ml-2 flex h-touch items-center gap-1 rounded-md px-2 text-control text-ink-secondary hover:bg-table-hover"
    >
      <WorkGlyph name="chevron-left" size="sm" />
      {t('projects.mine.back')}
    </button>
  );
  const close = (then: () => void) => (): void => {
    onClose();
    then();
  };
  const chooseDue = (day: string | null): void => {
    onClose();
    onDue(day);
  };
  return (
    <RadixDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={workDialogOverlayClasses}>
          <RadixDialog.Content
            ref={sheetAtFoot}
            aria-describedby={undefined}
            className="relative flex max-h-23/25 w-full flex-col overflow-y-auto rounded-overlay card-edge-forced rounded-b-none bg-table-surface px-4 pt-2 pb-6 text-ink shadow-float-edge outline-none animate-work-dialog-in"
          >
            <span
              aria-hidden="true"
              className="mx-auto mb-3 h-1 w-9 shrink-0 rounded-pill bg-edge-strong"
            />
            {page === 'root' ? (
              <>
                <RadixDialog.Title className="m-0 mb-2 truncate px-2 text-row font-semibold">
                  {name}
                </RadixDialog.Title>
                {canEdit ? (
                  <SheetRow glyph="check" onPress={close(onDone)}>
                    {t('projects.mine.markDone')}
                  </SheetRow>
                ) : null}
                {canEdit ? (
                  <SheetRow
                    glyph="calendar"
                    leadsTo=""
                    onPress={() => {
                      setPage('due');
                    }}
                  >
                    {t('projects.mine.dueDate')}
                  </SheetRow>
                ) : null}
                {current === null ? null : (
                  <SheetRow
                    glyph="move"
                    leadsTo={t(`projects.mine.section.${current}`)}
                    onPress={() => {
                      setPage('move');
                    }}
                  >
                    {t('projects.mine.moveTo')}
                  </SheetRow>
                )}
                {onRemind === undefined ? null : (
                  <SheetRow glyph="reminder" onPress={close(onRemind)}>
                    {t('projects.itemReminders.open')}
                  </SheetRow>
                )}
                <SheetRow glyph="arrow-right" onPress={close(onOpen)}>
                  {t('projects.mine.openItem')}
                </SheetRow>
                {onSelect === undefined ? null : (
                  <SheetRow glyph="task" onPress={close(onSelect)}>
                    {t('projects.mine.select')}
                  </SheetRow>
                )}
              </>
            ) : page === 'move' && current !== null ? (
              <MovePage
                back={back}
                current={current}
                counts={counts}
                onChoose={(section) => {
                  onClose();
                  onMove?.(section);
                }}
              />
            ) : (
              <DuePage back={back} item={item} today={today} note={dueNote} onDue={chooseDue} />
            )}
          </RadixDialog.Content>
        </RadixDialog.Overlay>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};
