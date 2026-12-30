/**
 * The Projects product's dialog (approved design, 2026-11-30): up to 720px over a softer scrim that dims the work area only,
 * radius 16, settling from a hair smaller in 150ms; its title 18/26 in a head band with the close button on its line, a
 * line under it, the form, and a footer under a hairline with a note at its start and the buttons at its end. On a phone it
 * is a sheet from the bottom, 92% tall at most, its top corners rounded. Focus follows the shared dialog's rules
 * (`ui/dialog`): in to the first control, back to whatever opened it.
 */
import * as RadixDialog from '@radix-ui/react-dialog';
import { useLayoutEffect, useRef } from 'react';
import { cn } from '../../../ui/cn';
import { firstControl } from '../../../ui/dialog';
import { focusHome, rememberHome, type GoHome } from '../../../ui/focus-home';
import { roomOverFoot } from '../../../ui/room-over-foot';
import { SHEET_BUTTONS, sheetAtFoot } from '../../../ui/window-foot';
import { useI18n } from '../../../i18n/i18n-provider';
import { InWorkDialog, WorkButton, WorkIconButton } from './work-button';
import type { WorkGlyphName } from './work-glyph';

/** The scrim the Projects dialogs stand on: the work area dimmed, the sidebar left as it is; a sheet from the bottom on a phone. */
export const workDialogOverlayClasses =
  'work-type work-surface fixed inset-0 z-palette grid place-items-center overflow-hidden bg-work-scrim p-6 data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out narrow:left-84 max-phone:place-items-end max-phone:p-0';

interface WorkDialogPartsProps {
  readonly title: string;
  readonly description: string;
  readonly children: React.ReactNode;
  /** The buttons, the primary last. */
  readonly footer: React.ReactNode;
  /** A quiet line at the footer's start. */
  readonly note?: React.ReactNode;
  /** What stands on the title's line before the close button: a dialog of steps says them there. */
  readonly aside?: React.ReactNode;
  /** The title, for a dialog of steps to give it the focus as each step after the first is drawn. */
  readonly titleRef?: React.Ref<HTMLHeadingElement>;
  /**
   * The footer stays in reach at the window's foot in any window: a list or a form longer than it. On a phone it does
   * without being asked, as New item's: the sheet scrolls under it, whatever grew long, the title too (#2843).
   */
  readonly pinnedFooter?: 'always';
}

interface WorkDialogFrameProps {
  readonly onClose: () => void;
  readonly closeLabel: string;
  /** A question before an action, a sentence and two buttons, is narrower than a form. */
  readonly narrow?: boolean;
  /** Where focus goes when what opened the dialog has gone from the page, which is no longer there to go back to. */
  readonly returnFocus?: () => void;
}

/** What stands in the frame: the title's band, the form under it, and the buttons at its foot. */
export const WorkDialogParts = ({
  title,
  description,
  children,
  footer,
  note,
  aside,
  titleRef,
  pinnedFooter,
}: WorkDialogPartsProps): React.JSX.Element => (
  <>
    {/* One line high at the least, and as high as the title breaks: a long name on a phone is whole. */}
    <div
      className={cn(
        // The close button stands at the first line's end, a finger's size on a phone: the head stops short of it.
        'flex min-h-14 shrink-0 items-center pt-5 pr-16 pb-1 pl-6 max-phone:pr-20',
        aside !== undefined && 'gap-4',
      )}
    >
      <RadixDialog.Title
        ref={titleRef}
        {...(titleRef === undefined ? {} : { tabIndex: -1 })}
        className="m-0 min-w-0 text-dialog-title text-ink outline-none wrap-anywhere"
      >
        {title}
      </RadixDialog.Title>
      {aside}
    </div>
    <div className="shrink-0 px-6 py-2">
      {/* With nothing to say it stays in the page, unseen: the dialog names it as its description. */}
      <RadixDialog.Description
        hidden={description === ''}
        className="m-0 text-control font-normal text-ink-tertiary"
      >
        {description}
      </RadixDialog.Description>
      {children}
    </div>
    {/* Wraps where its buttons outgrow the width (a phone's sheet): the note keeps the first line, the buttons the next. */}
    <div
      {...SHEET_BUTTONS}
      ref={roomOverFoot}
      className={cn(
        'mt-4 flex shrink-0 flex-wrap items-center justify-end gap-2 border-t-hairline border-table-divider px-6 pt-4 pb-5',
        pinnedFooter === 'always'
          ? 'sticky bottom-0 bg-table-surface'
          : 'max-phone:sticky max-phone:bottom-0 max-phone:bg-table-surface',
      )}
    >
      <span className="mr-auto text-meta-loose text-ink-tertiary">{note}</span>
      {footer}
    </div>
  </>
);

/** The frame alone, for a window whose content gives way to another in the same place: nothing of it moves, nor its way back. */
export const WorkDialogFrame = ({
  onClose,
  closeLabel,
  narrow = false,
  returnFocus,
  children,
}: WorkDialogFrameProps & { readonly children: React.ReactNode }): React.JSX.Element => {
  const goHome = useRef<GoHome | null>(null);
  // Before Radix moves the focus in, as in the shared dialog.
  useLayoutEffect(() => {
    goHome.current = focusHome(document.activeElement);
  }, []);
  return (
    <RadixDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <RadixDialog.Portal>
        <InWorkDialog.Provider value>
          <RadixDialog.Overlay className={workDialogOverlayClasses}>
            <RadixDialog.Content
              ref={sheetAtFoot}
              className={cn(
                'relative flex max-h-full w-full flex-col overflow-y-auto rounded-overlay card-edge-forced bg-table-surface text-ink shadow-float-edge outline-none animate-work-dialog-in max-phone:max-h-23/25 max-phone:rounded-b-none',
                narrow ? 'max-w-dialog' : 'max-w-dialog-wide',
              )}
              onOpenAutoFocus={(event) => {
                const content = event.currentTarget;
                if (!(content instanceof HTMLElement)) return;
                if (goHome.current !== null) rememberHome(content, goHome.current);
                // The field the dialog says it opens on (`data-first-focus`), where the first control is not one to type in.
                const named = content.querySelector('[data-first-focus]');
                const first = named ?? firstControl(content);
                if (
                  (first instanceof HTMLInputElement || first instanceof HTMLTextAreaElement) &&
                  first.value !== '' &&
                  first.selectionStart !== null
                ) {
                  // The caret goes to the end of what is there, never selecting it for the first key to replace.
                  event.preventDefault();
                  first.focus();
                  first.setSelectionRange(first.value.length, first.value.length);
                } else if (
                  first instanceof HTMLElement &&
                  (named !== null || content.querySelector('[data-begun-notice]') !== null)
                ) {
                  // Radix would take the first control, or the line's Clear where it stands first.
                  event.preventDefault();
                  first.focus({ preventScroll: true });
                }
              }}
              // A tip open over the dialog (its Close's, or one the keyboard left) is the newest layer, so Radix gives it the
              // Escape and the dialog stayed open; one Escape closes both.
              onKeyDownCapture={(event) => {
                // Only a key pressed in the dialog itself: a menu or a list it opened (portaled, yet its React child)
                // takes its own Escape first.
                if (
                  event.key === 'Escape' &&
                  event.target instanceof Node &&
                  event.currentTarget.contains(event.target) &&
                  document.querySelector('[role="menu"], [role="listbox"]') === null &&
                  document.querySelector('[role="tooltip"]') !== null
                )
                  onClose();
              }}
              onCloseAutoFocus={(event) => {
                if (goHome.current?.({ otherwise: returnFocus }) === true) event.preventDefault();
              }}
            >
              {children}
              {/* Last in the tree, first in the corner: the form takes the first focus, not the close button. */}
              <RadixDialog.Close asChild>
                <WorkIconButton
                  glyph="close"
                  label={closeLabel}
                  className="absolute top-5 right-6"
                />
              </RadixDialog.Close>
            </RadixDialog.Content>
          </RadixDialog.Overlay>
        </InWorkDialog.Provider>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
};

export const WorkDialog = ({
  onClose,
  closeLabel,
  narrow = false,
  returnFocus,
  ...parts
}: WorkDialogFrameProps & WorkDialogPartsProps): React.JSX.Element => (
  <WorkDialogFrame
    onClose={onClose}
    closeLabel={closeLabel}
    narrow={narrow}
    {...(returnFocus === undefined ? {} : { returnFocus })}
  >
    <WorkDialogParts {...parts} />
  </WorkDialogFrame>
);

/**
 * A question before an action that cannot be undone, or that the person should mean, in the Projects dialog (G0a audit B2): a
 * title, one sentence, a 36px Cancel with its edge and the action at 36 beside it (a finger's 44 on a phone), red for a delete. Its own, so a confirmation
 * in Projects is never the chat dialog at the top of the window.
 */
export const WorkConfirmDialog = ({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  confirmGlyph,
  tone = 'danger',
  onConfirm,
  returnFocus,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description: string;
  /** What the action is called: the verb, as the button says it. */
  readonly confirmLabel: string;
  /** What going back is called, where Cancel would not say what is given up. */
  readonly cancelLabel?: string;
  readonly confirmGlyph?: WorkGlyphName;
  /** Red for what cannot be undone; the primary for an action that can be taken back (closing a stage). */
  readonly tone?: 'danger' | 'primary';
  /** Runs after the dialog has closed. */
  readonly onConfirm: () => void;
  /** Where focus goes when what opened the dialog has gone from the page (see `WorkDialogProps`). */
  readonly returnFocus?: () => void;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  if (!open) return null;
  const close = (): void => {
    onOpenChange(false);
  };
  return (
    <WorkDialog
      narrow
      onClose={close}
      title={title}
      description={description}
      closeLabel={t('common.close')}
      {...(returnFocus === undefined ? {} : { returnFocus })}
      footer={
        <>
          <WorkButton height="primary" phone="touch" onClick={close}>
            {cancelLabel ?? t('common.cancel')}
          </WorkButton>
          <WorkButton
            tier={tone}
            height="primary"
            phone="touch"
            {...(confirmGlyph === undefined ? {} : { glyph: confirmGlyph })}
            onClick={() => {
              close();
              onConfirm();
            }}
          >
            {confirmLabel}
          </WorkButton>
        </>
      }
    >
      {null}
    </WorkDialog>
  );
};
