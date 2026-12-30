/**
 * A menu's items as a sheet along a phone's foot, under the thumb (D-539): the same list a menu draws, through `ui/menu-surface.ts`,
 * with rows 44px high, its glyphs and its words. What a submenu holds is a page of the sheet with Back. A row chosen closes the
 * sheet first and does its act after, so a dialog or a composer it opens takes the focus from a page with no sheet on it; one that
 * the browser allows only inside the tap is done at once (`withinPress`).
 *
 * The keys of a menu's items are not drawn: it is for a finger alone (`isTouchOnly`).
 */
import * as RadixDialog from '@radix-ui/react-dialog';
import { createContext, useContext, useId, useRef, useState } from 'react';
import { Icon } from '../components/icon';
import { useI18n } from '../i18n/i18n-provider';
import { cn } from './cn';
import type { MenuItemProps, MenuSubProps } from './menu';
import { MenuSurface, type MenuSurfaceParts } from './menu-surface';
import { sheetAtFoot } from './window-foot';

interface Page {
  readonly label: string;
  readonly children: React.ReactNode;
}

interface Sheet {
  readonly choose: (run: () => void) => void;
  readonly turnTo: (page: Page) => void;
}

const SheetContext = createContext<Sheet | null>(null);

/** What a part of an open sheet does with it: choose an act, or turn to a page. */
export const useSheet = (): Sheet => {
  const sheet = useContext(SheetContext);
  if (sheet === null) throw new Error('useSheet was called outside an ActionSheet');
  return sheet;
};

const nothing = (): void => undefined;

// A row is a finger high, or as high as its words and a reason under them need.
const ONE_LINE = 'h-touch';
const WITH_REASON = 'min-h-touch py-1';

const rowClasses =
  'flex w-full shrink-0 items-center gap-3 rounded-row px-2 text-left text-body active:bg-surface-200 disabled:text-ink-muted';

const Row = ({
  onSelect,
  glyph,
  tone = 'default',
  disabled = false,
  current = false,
  withinPress,
  reason,
  children,
}: MenuItemProps): React.JSX.Element => {
  const { choose } = useSheet();
  const reasonId = useId();
  return (
    <button
      type="button"
      disabled={disabled || reason !== undefined}
      {...(reason === undefined ? {} : { 'aria-describedby': reasonId })}
      aria-current={current ? 'true' : undefined}
      onClick={() => {
        if (withinPress === true) onSelect();
        choose(withinPress === true ? nothing : onSelect);
      }}
      className={cn(
        rowClasses,
        reason === undefined ? ONE_LINE : WITH_REASON,
        tone === 'danger' ? 'text-danger-text' : 'text-ink',
      )}
    >
      {glyph === undefined ? null : <Icon name={glyph} />}
      {reason === undefined ? (
        <span className="min-w-0 flex-1">{children}</span>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col">
          <span>{children}</span>
          {/* Out of the button's name, read after it. */}
          <span id={reasonId} aria-hidden="true" className="text-caption">
            {reason}
          </span>
        </span>
      )}
      {current && <Icon name="confirm" />}
    </button>
  );
};

const PageRow = ({ glyph, label, children }: MenuSubProps): React.JSX.Element => {
  const { turnTo } = useSheet();
  return (
    <button
      type="button"
      onClick={() => {
        turnTo({ label, children });
      }}
      className={cn(rowClasses, ONE_LINE, 'text-ink')}
    >
      {glyph === undefined ? null : <Icon name={glyph} />}
      <span className="min-w-0 flex-1">{label}</span>
      <span className="text-ink-subtle">
        <Icon name="next" />
      </span>
    </button>
  );
};

const Line = (): React.JSX.Element => (
  <div role="separator" className="my-1 shrink-0 border-t-hairline border-border-subtle" />
);

const PARTS: MenuSurfaceParts = { Item: Row, Sub: PageRow, Separator: Line };

interface ActionSheetProps {
  /** What the acts are for: the sheet's name, at its head. */
  readonly title: string;
  readonly open: boolean;
  readonly onClose: () => void;
  /** Once it has gone: where the focus goes, before what was chosen is done. */
  readonly onClosed: () => void;
  /** Over the rows, on the first page alone. */
  readonly head?: React.ReactNode;
  readonly children: React.ReactNode;
}

export const ActionSheet = ({
  title,
  open,
  onClose,
  onClosed,
  head,
  children,
}: ActionSheetProps): React.JSX.Element => {
  const { t } = useI18n();
  const [page, setPage] = useState<Page | null>(null);
  const chosen = useRef<(() => void) | null>(null);
  const [sheet] = useState<Sheet>(() => ({
    choose: (run): void => {
      chosen.current = run;
      onClose();
    },
    turnTo: setPage,
  }));
  return (
    <RadixDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-palette flex items-end justify-center bg-scrim data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out">
          <RadixDialog.Content
            ref={sheetAtFoot}
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              onClosed();
              chosen.current?.();
            }}
            className="relative flex max-h-23/25 w-full max-w-dialog flex-col overflow-y-auto overscroll-contain rounded-overlay rounded-b-none bg-surface-100 px-4 pt-2 pb-6 text-ink shadow-float outline-none data-[state=open]:animate-work-dialog-in"
          >
            <span
              aria-hidden="true"
              className="mx-auto mb-2 h-1 w-9 shrink-0 rounded-pill bg-edge-strong"
            />
            {page !== null && (
              <button
                type="button"
                onClick={() => {
                  setPage(null);
                }}
                className="flex h-touch shrink-0 items-center gap-1 self-start rounded-row px-2 text-label text-ink-muted"
              >
                <Icon name="previous" size="sm" />
                {t('sheet.back')}
              </button>
            )}
            <RadixDialog.Title className="m-0 shrink-0 truncate px-2 py-1 text-label font-semibold">
              {page?.label ?? title}
            </RadixDialog.Title>
            <SheetContext.Provider value={sheet}>
              {page === null && head}
              <MenuSurface.Provider value={PARTS}>
                {page?.children ?? children}
              </MenuSurface.Provider>
            </SheetContext.Provider>
          </RadixDialog.Content>
        </RadixDialog.Overlay>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};
